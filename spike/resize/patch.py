"""調査用。CI の中だけで、大きさと文字が PTY に届いた順番を記録するように、本体を書き換える。"""
import json, re, sys
def sub(path, pairs):
    s = open(path).read()
    for a, b in pairs:
        assert a in s, (path, a); s = s.replace(a, b, 1)
    open(path, "w").write(s)
fixed = "fixed" in sys.argv
sub("src-tauri/src/commands/terminal.rs", [
    ("    pty_state.write(&data)", "    if let Some(n) = data.strip_prefix(\"\\0T\") { spike_append(&format!(\"write {n}\")); return Ok(()); }\n    pty_state.write(&data)"),
    ("    pty_state.resize(cols, rows)", "    pty_state.resize(cols, rows)"),
])
open("src-tauri/src/commands/terminal.rs", "a").write('''
pub fn spike_append(line: &str) {
    use std::io::Write;
    static F: std::sync::OnceLock<std::sync::Mutex<std::fs::File>> = std::sync::OnceLock::new();
    let f = F.get_or_init(|| std::sync::Mutex::new(std::fs::File::create(std::env::var("SPIKE_LOG").unwrap()).unwrap()));
    let _ = writeln!(f.lock().unwrap(), "{line}");
}
#[tauri::command]
pub fn spike_log(line: String) { spike_append(&line); if line == "done" || line.starts_with("error") { std::process::exit(0) } }
''')
# 錠を持ったまま記録するので、記録の順番は、PTY の大きさが変わった順番と同じになる
sub("src-tauri/src/pty.rs", [(".map_err(|e| TasukiError::Pty(format!(\"PTY resize failed: {e}\")))?;",
    ".map_err(|e| TasukiError::Pty(format!(\"PTY resize failed: {e}\")))?;\n            crate::commands::terminal::spike_append(&format!(\"resize {cols}\"));")])
sub("src-tauri/src/lib.rs", [("            commands::spawn_terminal,", "            commands::terminal::spike_log,\n            commands::spawn_terminal,"),
    ("            let window_clone = main_window.clone();", '''            #[cfg(target_os = "macos")]
            main_window.with_webview(|w| unsafe {
                let v = w.inner() as *mut objc2::runtime::AnyObject;
                let _: () = objc2::msg_send![v, _setWindowOcclusionDetectionEnabled: false];
            })?;
            let window_clone = main_window.clone();''')])
sub("src-tauri/Cargo.toml", [("[dev-dependencies]", "[target.'cfg(target_os = \"macos\")'.dependencies]\nobjc2 = \"0.6\"\n\n[dev-dependencies]"), ("lto = true", "lto = false"), ("codegen-units = 1", "codegen-units = 16")])
s = open("src-tauri/src/commands/mod.rs").read(); s = re.sub(r"(?m)^mod terminal;", "pub mod terminal;", s); open("src-tauri/src/commands/mod.rs", "w").write(s)
c = json.load(open("src-tauri/tauri.conf.json")); c["app"]["windows"][0].update(width=1300, height=800, backgroundThrottling="disabled"); json.dump(c, open("src-tauri/tauri.conf.json", "w"))
open("src/main.tsx", "a").write('\nimport "../spike/resize/driver";\n')
if fixed:  # 前の通知が終わってから、最新の大きさだけを送る
    sub("src/components/TerminalManager.ts", [('''      if (this.spawned) {
        api.resizeTerminal(cols, rows).catch(() => {});
      }''', '''      if (this.spawned) this.sendSize(cols, rows);'''),
      ("  /** Remove from parent without disposing the terminal */", '''  private nextSize: [number, number] | null = null;
  private sending = false;
  /** 大きさは 1 つずつ送る。続けて送ると、PTY に届く順番が入れ替わる */
  private async sendSize(cols: number, rows: number): Promise<void> {
    this.nextSize = [cols, rows];
    if (this.sending) return;
    this.sending = true;
    while (this.nextSize) {
      const [c, r] = this.nextSize;
      this.nextSize = null;
      await api.resizeTerminal(c, r).catch(() => {});
    }
    this.sending = false;
  }

  /** Remove from parent without disposing the terminal */''')])
