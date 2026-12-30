use parking_lot::Mutex;
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::{Read, Write};
use std::thread::JoinHandle;
use tauri::{AppHandle, Emitter};

use crate::claude_code;
use crate::error::TasukiError;

/// 何回かに分けて届く出力を、文字の途中で切らずに文字列にする。
///
/// 日本語は 1 文字が 3 バイトなので、読み取りの切れ目が文字の途中に来ることがある。
/// 届いた分だけで文字列にすると、その文字が `�` に化ける。
/// 途中の文字は取っておき、次に届いた分とつなげる。
#[derive(Default)]
struct Utf8Decoder {
    rest: Vec<u8>,
}

impl Utf8Decoder {
    fn decode(&mut self, bytes: &[u8]) -> String {
        self.rest.extend_from_slice(bytes);
        let end = self.rest.len() - unfinished_len(&self.rest);
        let text = String::from_utf8_lossy(&self.rest[..end]).into_owned();
        self.rest.drain(..end);
        text
    }
}

/// 末尾にある、続きを待っている文字のバイト数。文字の切れ目で終わっていれば 0。
fn unfinished_len(bytes: &[u8]) -> usize {
    // UTF-8 は長くて 4 バイトなので、途中の文字は最後の 3 バイトまでに始まる
    (1..=bytes.len().min(3))
        .find(|&n| {
            let tail = &bytes[bytes.len() - n..];
            // error_len が None なら、壊れているのではなく、続きが足りない
            std::str::from_utf8(tail).is_err_and(|e| e.valid_up_to() == 0 && e.error_len().is_none())
        })
        .unwrap_or(0)
}

/// State for a single PTY terminal session.
pub struct PtyState {
    writer: Mutex<Option<Box<dyn Write + Send>>>,
    master: Mutex<Option<Box<dyn portable_pty::MasterPty + Send>>>,
    child: Mutex<Option<Box<dyn portable_pty::Child + Send + Sync>>>,
    reader_handle: Mutex<Option<JoinHandle<()>>>,
    alive: Mutex<bool>,
}

impl PtyState {
    pub fn new() -> Self {
        Self {
            writer: Mutex::new(None),
            master: Mutex::new(None),
            child: Mutex::new(None),
            reader_handle: Mutex::new(None),
            alive: Mutex::new(false),
        }
    }

    /// Whether a PTY session is currently active.
    pub fn is_alive(&self) -> bool {
        *self.alive.lock()
    }

    /// Spawn a new PTY session with the user's shell.
    pub fn spawn(&self, app: &AppHandle, cols: u16, rows: u16, cwd: &str) -> Result<(), TasukiError> {
        // Kill existing session if any
        self.kill();

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| TasukiError::Pty(format!("Failed to open PTY: {e}")))?;

        // Use the user's login shell, falling back to /bin/sh
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string());
        let mut cmd = CommandBuilder::new(&shell);
        cmd.args(["--login"]);
        cmd.cwd(cwd);

        // Inherit common environment variables
        for key in &["PATH", "HOME", "USER", "LANG", "TERM", "COLORTERM"] {
            if let Ok(val) = std::env::var(key) {
                cmd.env(key, val);
            }
        }
        // Ensure TERM is set for proper escape-sequence support
        cmd.env("TERM", "xterm-256color");
        cmd.env("COLORTERM", "truecolor");

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| TasukiError::Pty(format!("Failed to spawn shell: {e}")))?;
        drop(pair.slave);

        let reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| TasukiError::Pty(format!("Failed to clone PTY reader: {e}")))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| TasukiError::Pty(format!("Failed to take PTY writer: {e}")))?;

        *self.writer.lock() = Some(writer);
        *self.master.lock() = Some(pair.master);
        *self.child.lock() = Some(child);
        *self.alive.lock() = true;

        // Background thread: read PTY output and emit to frontend
        let app_handle = app.clone();
        let handle = std::thread::spawn(move || {
            let mut reader = reader;
            let mut buf = [0u8; 65536];
            let mut decoder = Utf8Decoder::default();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => {
                        let _ = app_handle.emit("pty-exit", ());
                        break;
                    }
                    Ok(n) => {
                        let text = decoder.decode(&buf[..n]);
                        if !text.is_empty() {
                            let _ = app_handle.emit("pty-data", text);
                        }
                    }
                    Err(_) => {
                        let _ = app_handle.emit("pty-exit", ());
                        break;
                    }
                }
            }
        });

        *self.reader_handle.lock() = Some(handle);

        Ok(())
    }

    /// Write input data to the PTY.
    pub fn write(&self, data: &str) -> Result<(), TasukiError> {
        let mut guard = self.writer.lock();
        if let Some(writer) = guard.as_mut() {
            writer
                .write_all(data.as_bytes())
                .map_err(|e| TasukiError::Pty(format!("PTY write failed: {e}")))?;
            writer
                .flush()
                .map_err(|e| TasukiError::Pty(format!("PTY flush failed: {e}")))?;
            Ok(())
        } else {
            Err(TasukiError::Pty("No active PTY session".to_string()))
        }
    }

    /// Claude Code がキー入力を受け取っているときだけ書き込む。書き込んだら true を返す。
    pub fn write_to_claude_code(&self, data: &str) -> Result<bool, TasukiError> {
        let guard = self.master.lock();
        let Some(master) = guard.as_deref() else {
            return Ok(false);
        };
        let group = claude_code::foreground_group(master);
        // 調べている間に終わることがあるので、書き込む直前に、手前が替わっていないかをもう一度見る
        if group.is_none() || master.process_group_leader() != group {
            return Ok(false);
        }
        self.write(data)?;
        Ok(true)
    }

    /// Resize the PTY.
    pub fn resize(&self, cols: u16, rows: u16) -> Result<(), TasukiError> {
        let guard = self.master.lock();
        if let Some(master) = guard.as_ref() {
            master
                .resize(PtySize {
                    rows,
                    cols,
                    pixel_width: 0,
                    pixel_height: 0,
                })
                .map_err(|e| TasukiError::Pty(format!("PTY resize failed: {e}")))?;
            Ok(())
        } else {
            Err(TasukiError::Pty("No active PTY session".to_string()))
        }
    }

    /// Kill the PTY session, cleaning up all resources.
    pub fn kill(&self) {
        // Drop the writer and master, which closes the PTY
        *self.writer.lock() = None;
        *self.master.lock() = None;

        // Kill and wait for the child process to avoid zombies
        if let Some(mut child) = self.child.lock().take() {
            let _ = child.kill();
            let _ = child.wait();
        }

        // Join the reader thread
        if let Some(handle) = self.reader_handle.lock().take() {
            let _ = handle.join();
        }

        *self.alive.lock() = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 分けて届いた出力を、順に文字列にしてつなげる
    fn decode_all(chunks: &[&[u8]]) -> String {
        let mut decoder = Utf8Decoder::default();
        chunks.iter().map(|chunk| decoder.decode(chunk)).collect()
    }

    #[test]
    fn 文字の途中のどこで切れても_元の文字に戻る() {
        let text = "表の線─と日本語、絵文字🎽、é、\x1b[31m赤\x1b[0m";
        let bytes = text.as_bytes();
        for at in 0..=bytes.len() {
            assert_eq!(decode_all(&[&bytes[..at], &bytes[at..]]), text, "{at} バイト目");
        }
    }

    #[test]
    fn 一バイトずつ届いても_元の文字に戻る() {
        let text = "日本語🎽";
        let chunks: Vec<&[u8]> = text.as_bytes().chunks(1).collect();
        assert_eq!(decode_all(&chunks), text);
    }

    #[test]
    fn 途中の文字だけを待たせて_前の文字はすぐに出す() {
        let mut decoder = Utf8Decoder::default();
        assert_eq!(decoder.decode(b"ls \xe6\x97"), "ls ");
        assert_eq!(decoder.decode(b"\xa5"), "日");
    }

    #[test]
    fn 文字にならないバイトは_待たずに置き換える() {
        let mut decoder = Utf8Decoder::default();
        assert_eq!(decoder.decode(b"a\xff"), "a�");
        // 3 バイトの文字の途中で、別の文字が始まったとき
        assert_eq!(decoder.decode(b"\xe6\x97"), "");
        assert_eq!(decoder.decode(b"b"), "�b");
    }
}
