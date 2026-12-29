//! 内蔵ターミナルで動いている Claude Code に、判定の結果を送る試作。
//! cmux send の代わりに、PTY に直接書く。

use portable_pty::MasterPty;
use std::io::Write;
use std::{process::Command, thread::sleep, time::Duration};

/// ターミナルの手前で動いているプログラムが Claude Code か。
/// シェルに送ると文がコマンドとして実行されるので、送る前に必ず調べる
pub fn claude_is_foreground(master: &dyn MasterPty) -> bool {
    let Some(pid) = master.process_group_leader() else { return false };
    let out = Command::new("ps").args(["-o", "command=", "-p", &pid.to_string()]).output();
    out.is_ok_and(|o| is_claude(&String::from_utf8_lossy(&o.stdout)))
}

/// `claude --resume` や `node /usr/local/bin/claude` を見分ける
fn is_claude(command: &str) -> bool {
    command.split_whitespace().take(3).any(|w| w.rsplit('/').next() == Some("claude"))
}

/// 送れたら true。Claude Code が手前にいなければ、何も書かずに false
pub fn send(master: &dyn MasterPty, writer: &mut dyn Write, message: &str) -> std::io::Result<bool> {
    if !claude_is_foreground(master) {
        return Ok(false);
    }
    // 貼り付けとして送る。改行が入っていても途中で送信されない
    write!(writer, "\x1b[200~{}\x1b[201~", message.trim_end())?;
    writer.flush()?;
    // 同じかたまりで届くと Enter が貼り付けの一部になるので、間をあける
    sleep(Duration::from_millis(150));
    writer.write_all(b"\r")?;
    writer.flush()?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};
    use std::io::Read;

    fn open(dir: &std::path::Path) -> (Box<dyn MasterPty + Send>, Box<dyn Write + Send>) {
        let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
        let mut cmd = CommandBuilder::new("/bin/bash");
        cmd.args(["--norc", "--noprofile", "-i"]);
        cmd.cwd(dir);
        pair.slave.spawn_command(cmd).unwrap();
        let mut reader = pair.master.try_clone_reader().unwrap();
        std::thread::spawn(move || { let mut b = [0; 4096]; while reader.read(&mut b).is_ok_and(|n| n > 0) {} });
        let writer = pair.master.take_writer().unwrap();
        sleep(Duration::from_millis(500));
        (pair.master, writer)
    }

    fn setup(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("send-to-pty-{name}-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("bin")).unwrap();
        let src = concat!(env!("CARGO_MANIFEST_DIR"), "/../libghostty/fake-claude.py");
        let body = std::fs::read_to_string(src).unwrap();
        let bin = dir.join("bin/claude");
        std::fs::write(&bin, format!("#!/usr/bin/env python3\n{body}")).unwrap();
        Command::new("chmod").arg("+x").arg(&bin).status().unwrap();
        dir
    }

    #[test]
    fn claude_が手前なら_文と_enter_が別々に届く() {
        let dir = setup("claude");
        let (master, mut writer) = open(&dir);
        writer.write_all(b"./bin/claude got.txt\r").unwrap();
        sleep(Duration::from_millis(1000));
        assert!(send(&*master, &mut *writer, "1行目\n2行目: 承認しました。").unwrap());
        sleep(Duration::from_millis(500));
        let got = std::fs::read_to_string(dir.join("got.txt")).unwrap();
        let lines: Vec<_> = got.lines().collect();
        assert_eq!(lines.len(), 2, "{got}");
        assert!(lines[0].contains("[200~") && lines[0].contains("[201~"));
        assert_eq!(lines[1], r"b'\r'");
    }

    #[test]
    fn シェルが手前なら_何も書かない() {
        let dir = setup("shell");
        let (master, mut writer) = open(&dir);
        assert!(!send(&*master, &mut *writer, "touch ran.txt").unwrap());
        sleep(Duration::from_millis(300));
        assert!(!dir.join("ran.txt").exists());
    }

    #[test]
    fn 名前に_claude_を含むだけのものは_見分ける() {
        assert!(is_claude("claude --resume abc"));
        assert!(is_claude("node /opt/homebrew/bin/claude"));
        assert!(!is_claude("vim claude.md"));
        assert!(!is_claude("-zsh"));
    }
}
