//! 本物の rust-analyzer と typescript-language-server を同時に動かして、結果を見る (マージ禁止)
use std::collections::HashMap;
use std::time::Instant;
use tasuki_lib::lsp::{ChangedLines, LspServers};

fn line_of(root: &str, path: &str, text: &str) -> u32 {
    let content = std::fs::read_to_string(format!("{root}/{path}")).unwrap();
    content.lines().position(|l| l.contains(text)).unwrap() as u32 + 1
}

#[tokio::test(flavor = "multi_thread")]
async fn 本物のサーバーで_両方の言語を調べる() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_str().unwrap().to_string();
    let servers = LspServers::default();
    let changed = |targets: &[(&str, &str)]| -> HashMap<String, ChangedLines> {
        targets
            .iter()
            .map(|(p, t)| (p.to_string(), ChangedLines { added: vec![line_of(&root, p, t)], deleted: vec![] }))
            .collect()
    };
    let both = [
        ("src-tauri/src/git/repo.rs", "pub fn open_repo("),
        ("src/utils/diff-utils.ts", "export function formatLineRef("),
    ];
    for (name, targets) in [
        ("両方 1回目", &both[..]),
        ("両方 2回目", &both[..]),
        ("TypeScriptだけ", &both[1..]),
        ("Rustだけ", &both[..1]),
    ] {
        let start = Instant::now();
        let result = servers.analyze_diff(changed(targets), &root, |_, _| {}).await;
        println!("RESULT == {name} {:.1}秒 errors={:?}", start.elapsed().as_secs_f32(), result.errors);
        for m in &result.methods {
            println!("RESULT {} {} 呼び出し元{} 呼び出し先{} hover={}", m.file_path, m.name, m.callers.len(), m.callees.len(), m.hover_info.is_some());
        }
        if name == "両方 1回目" { tokio::time::sleep(std::time::Duration::from_secs(60)).await; }
    }
    servers.stop();
}
