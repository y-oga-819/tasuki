//! 今の pty.rs の読み方(読めた分ごとに from_utf8_lossy)で、日本語が化けるかを確かめる。
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use std::io::Read;

#[test]
fn 読めた分ごとに文字へ直すと_日本語が化ける() {
    let pair = native_pty_system().openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 }).unwrap();
    let mut cmd = CommandBuilder::new("python3");
    cmd.args(["-c", "import sys; sys.stdout.write('承認しました。' * 20000)"]);
    pair.slave.spawn_command(cmd).unwrap();
    drop(pair.slave);
    let mut reader = pair.master.try_clone_reader().unwrap();
    let (mut now, mut raw, mut buf, mut reads) = (String::new(), Vec::new(), [0u8; 65536], 0);
    while let Ok(n) = reader.read(&mut buf) {
        if n == 0 { break }
        reads += 1;
        now.push_str(&String::from_utf8_lossy(&buf[..n]));
        raw.extend_from_slice(&buf[..n]);
    }
    let broken = now.matches('\u{FFFD}').count();
    println!("読んだ回数 {reads}、化けた文字 {broken}");
    assert!(String::from_utf8(raw).is_ok(), "元のバイト列は正しい");
    assert!(broken > 0);
}
