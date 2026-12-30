//! ターミナルで、いまキー入力を受け取っているのが Claude Code かどうかを見分ける。
//!
//! 見分けずに書き込むと、Claude Code が動いていないときに、送った文がシェルのコマンドとして実行される。

use portable_pty::MasterPty;
use std::process::Command;

/// Claude Code がキー入力を受け取っていれば、そのプロセスグループを返す。
///
/// 終わったとき、Ctrl+Z で止めたとき、ほかのコマンドを動かしているときは None。
pub fn foreground_group(master: &dyn MasterPty) -> Option<i32> {
    let group = master.process_group_leader()?;
    let output = Command::new("ps").args(["-ax", "-o", "pgid=", "-o", "args="]).output().ok()?;
    let processes = String::from_utf8_lossy(&output.stdout);
    has_claude_code(&processes, group).then_some(group)
}

/// `ps` の出力(1 行に「プロセスグループ コマンド」)で、group の中に Claude Code がいるか
fn has_claude_code(processes: &str, group: i32) -> bool {
    processes
        .lines()
        .filter_map(|line| line.trim_start().split_once(' '))
        .any(|(pgid, command)| pgid.parse() == Ok(group) && is_claude_code(command))
}

fn is_claude_code(command: &str) -> bool {
    let mut names = command.split_whitespace().map(|word| word.rsplit('/').next().unwrap_or(word));
    match names.next() {
        Some("claude") => true,
        // npm で入れたものは「node /usr/local/bin/claude」と出ることがある
        Some("node") => names.next() == Some("claude"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use portable_pty::{native_pty_system, CommandBuilder, PtySize};
    use std::io::Write;
    use std::time::{Duration, Instant};

    #[test]
    fn 入れ方や付けた引数が違っても_claude_code_と分かる() {
        for command in [
            "claude",
            "claude --continue",
            "/Users/me/.local/bin/claude --model opus",
            "node /opt/homebrew/bin/claude",
        ] {
            assert!(is_claude_code(command), "{command}");
        }
    }

    #[test]
    fn 名前に_claude_が入っているだけのコマンドは_claude_code_ではない() {
        for command in ["-zsh", "vim claude", "claude-monitor", "tail -f /tmp/claude", "node claude.js", ""] {
            assert!(!is_claude_code(command), "{command}");
        }
    }

    #[test]
    fn 調べるのは_指定したプロセスグループの中だけ() {
        let processes = "  501 -zsh\n  620 claude --continue\n  620 node mcp-server.js\n 6200 vim\n";
        assert!(has_claude_code(processes, 620));
        assert!(!has_claude_code(processes, 501));
        assert!(!has_claude_code(processes, 6200));
    }

    /// 名前だけが claude の、代わりのプログラムを本物の端末で動かす
    #[test]
    fn 手前で動いている間だけ見つかり_止めたときと終わったあとは見つからない() {
        let dir = tempfile::TempDir::new().unwrap();
        std::os::unix::fs::symlink("/bin/bash", dir.path().join("claude")).unwrap();
        let pty = native_pty_system().openpty(PtySize::default()).unwrap();
        let mut shell = CommandBuilder::new("/bin/bash");
        shell.args(["--norc", "--noprofile", "-i"]);
        shell.env("PATH", format!("{}:/usr/bin:/bin", dir.path().display()));
        let mut child = pty.slave.spawn_command(shell).unwrap();
        // Mac のシェルは、出力が読まれるまで次の入力を待たせることがあるので、読み捨てる
        let mut screen = pty.master.try_clone_reader().unwrap();
        std::thread::spawn(move || std::io::copy(&mut screen, &mut std::io::sink()));
        let mut keyboard = pty.master.take_writer().unwrap();
        let mut type_and_expect = |keys: &str, found: bool| {
            keyboard.write_all(keys.as_bytes()).unwrap();
            let start = Instant::now();
            while foreground_group(&*pty.master).is_some() != found {
                assert!(start.elapsed() < Duration::from_secs(10), "{keys:?} のあと");
                std::thread::sleep(Duration::from_millis(20));
            }
        };

        assert_eq!(foreground_group(&*pty.master), None);
        type_and_expect("claude -c 'sleep 60; :'\n", true);
        type_and_expect("\x1a", false); // Ctrl+Z
        type_and_expect("fg\n", true);
        type_and_expect("\x03", false); // Ctrl+C

        child.kill().unwrap();
        child.wait().unwrap();
    }

    #[test]
    fn 本物の_claude_code() {
        let home = std::env::var("HOME").unwrap();
        for command in ["claude".to_string(), format!("{home}/.local/bin/claude"), format!("alias c={home}/.local/bin/claude; c --permission-mode default")] {
            let pty = native_pty_system().openpty(PtySize { rows: 30, cols: 100, ..Default::default() }).unwrap();
            let mut shell = CommandBuilder::new("/bin/zsh");
            shell.args(["--login"]);
            shell.env("TERM", "xterm-256color");
            let mut child = pty.slave.spawn_command(shell).unwrap();
            let mut reader = pty.master.try_clone_reader().unwrap();
            std::thread::spawn(move || { let mut b = [0u8; 65536]; while matches!(std::io::Read::read(&mut reader, &mut b), Ok(n) if n > 0) {} });
            let mut keyboard = pty.master.take_writer().unwrap();
            std::thread::sleep(Duration::from_secs(2));
            println!("前: {:?} {:?}", pty.master.process_group_leader(), foreground_group(&*pty.master));
            for line in command.split("; ") { keyboard.write_all(format!("{line}\n").as_bytes()).unwrap(); std::thread::sleep(Duration::from_millis(500)); }
            for _ in 0..4 {
                std::thread::sleep(Duration::from_secs(2));
                let group = pty.master.process_group_leader().unwrap();
                let start = Instant::now();
                let found = foreground_group(&*pty.master);
                let took = start.elapsed();
                let ps = Command::new("ps").args(["-ax", "-o", "pgid=", "-o", "args="]).output().unwrap();
                let ps = String::from_utf8_lossy(&ps.stdout).lines().filter(|l| l.trim_start().starts_with(&format!("{group} "))).collect::<Vec<_>>().join(" / ");
                println!("REAL {command}: 見つかった={found:?} {took:?} ps={ps}");
            }
            let _ = child.kill();
        }
    }
}
