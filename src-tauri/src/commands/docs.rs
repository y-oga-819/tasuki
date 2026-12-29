use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::State;

use super::lsp::validate_file_path;
use crate::error::TasukiError;
use crate::git;
use crate::lsp::LspServers;
use crate::state::AppState;

/// ドキュメント(.md と .html)の一覧を取得する
#[tauri::command]
pub async fn list_docs(state: State<'_, AppState>) -> Result<Vec<String>, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::list_doc_files(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// ファイルの中身を読む。
/// 読めるのは、リポジトリの中と、Inspector が呼び出し元か呼び出し先として出したファイルだけ。
#[tauri::command]
pub async fn read_file(
    state: State<'_, AppState>,
    lsp: State<'_, LspServers>,
    file_path: String,
) -> Result<String, TasukiError> {
    let repo_path = state.repo_path.clone();
    check_readable(&lsp, &repo_path, &file_path)?;
    tokio::task::spawn_blocking(move || git::read_file(&repo_path, &file_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// ~/.claude/designs/{リポジトリ名}/ にある設計書の一覧を、下の階層も含めて取得する
#[tauri::command]
pub async fn list_design_docs(state: State<'_, AppState>) -> Result<Vec<String>, TasukiError> {
    list_claude_docs(&state, "designs").await
}

/// ~/.claude/designs/{リポジトリ名}/{filename} の設計書を読む
#[tauri::command]
pub async fn read_design_doc(
    state: State<'_, AppState>,
    filename: String,
) -> Result<String, TasukiError> {
    read_claude_doc(&state, "designs", &filename).await
}

/// ~/.claude/reviews/{リポジトリ名}/ にあるレビュー文書の一覧を、下の階層も含めて取得する
#[tauri::command]
pub async fn list_review_docs(state: State<'_, AppState>) -> Result<Vec<String>, TasukiError> {
    list_claude_docs(&state, "reviews").await
}

/// ~/.claude/reviews/{リポジトリ名}/{filename} のレビュー文書を読む
#[tauri::command]
pub async fn read_review_doc(
    state: State<'_, AppState>,
    filename: String,
) -> Result<String, TasukiError> {
    read_claude_doc(&state, "reviews", &filename).await
}

/// 指定したフォルダにあるドキュメント(.md と .html)の一覧を取得する(Viewer モード用)。
/// dir_path は絶対パスで渡す。
#[tauri::command]
pub async fn list_dir_docs(dir_path: String) -> Result<Vec<String>, TasukiError> {
    tokio::task::spawn_blocking(move || {
        let path = PathBuf::from(&dir_path);

        if !path.is_absolute() {
            return Err(TasukiError::Io(
                "dir_path must be an absolute path".to_string(),
            ));
        }
        if !path.is_dir() {
            return Err(TasukiError::Io(format!("Not a directory: {}", dir_path)));
        }

        let mut files = Vec::new();
        collect_doc_files(&path, &path, &mut files)?;
        files.sort();
        Ok(files)
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 絶対パスでファイルを読む(Viewer モードの外部ドキュメント用)。
/// 安全のため、読めるのは .md と .html だけにしている。
#[tauri::command]
pub async fn read_external_file(file_path: String) -> Result<String, TasukiError> {
    tokio::task::spawn_blocking(move || {
        let path = PathBuf::from(&file_path);

        if !path.is_absolute() {
            return Err(TasukiError::Io(
                "file_path must be an absolute path".to_string(),
            ));
        }

        if !is_doc_extension(&path) {
            return Err(TasukiError::Io(
                "Only .md and .html files can be read".to_string(),
            ));
        }

        let content = fs::read_to_string(&path)
            .map_err(|e| TasukiError::Io(format!("Cannot read file: {}", e)))?;

        if path.extension().map_or(false, |ext| ext == "html") {
            let html_dir = path.parent().unwrap_or(Path::new("."));
            Ok(inline_local_resources(&content, html_dir))
        } else {
            Ok(content)
        }
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

// ---- 補助関数 ----

/// `read_file` で読んでよいファイルかを確かめる
fn check_readable(lsp: &LspServers, repo_path: &str, file_path: &str) -> Result<(), TasukiError> {
    if lsp.has_shown(file_path) {
        return Ok(());
    }
    validate_file_path(file_path, repo_path)
        .map_err(|_| TasukiError::Io(format!("Cannot read {file_path}: not found in the repository")))
}

/// ~/.claude/{subdir}/{リポジトリ名}/ にあるドキュメントの一覧を、下の階層も含めて取得する
async fn list_claude_docs(
    state: &State<'_, AppState>,
    subdir: &str,
) -> Result<Vec<String>, TasukiError> {
    let repo_path = state.repo_path.clone();
    let subdir = subdir.to_string();
    tokio::task::spawn_blocking(move || {
        let repo_name = get_repo_name(&repo_path)?;

        let home = dirs::home_dir()
            .ok_or_else(|| TasukiError::Io("Cannot determine home directory".to_string()))?;
        let doc_dir = home.join(".claude").join(&subdir).join(&repo_name);

        if !doc_dir.exists() {
            return Ok(Vec::new());
        }

        let mut files = Vec::new();
        collect_doc_files(&doc_dir, &doc_dir, &mut files)?;
        files.sort();
        Ok(files)
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// ~/.claude/{subdir}/{リポジトリ名}/{filename} のドキュメントを読む
async fn read_claude_doc(
    state: &State<'_, AppState>,
    subdir: &str,
    filename: &str,
) -> Result<String, TasukiError> {
    validate_design_doc_filename(filename)?;

    let repo_path = state.repo_path.clone();
    let subdir = subdir.to_string();
    let filename = filename.to_string();
    tokio::task::spawn_blocking(move || {
        let repo_name = get_repo_name(&repo_path)?;

        let home = dirs::home_dir()
            .ok_or_else(|| TasukiError::Io("Cannot determine home directory".to_string()))?;
        let doc_dir = home.join(".claude").join(&subdir).join(&repo_name);
        let file_path = doc_dir.join(&filename);

        // 実際のパスが、対象のフォルダの中にあることを確かめる
        if let (Ok(canonical_file), Ok(canonical_dir)) =
            (file_path.canonicalize(), doc_dir.canonicalize())
        {
            if !canonical_file.starts_with(&canonical_dir) {
                return Err(TasukiError::Io(
                    format!("Invalid filename: path outside {} directory", subdir),
                ));
            }
        }

        let content = fs::read_to_string(&file_path)
            .map_err(|e| TasukiError::Io(format!("Cannot read {} doc: {}", subdir, e)))?;

        if file_path.extension().map_or(false, |ext| ext == "html") {
            let html_dir = file_path.parent().unwrap_or(&doc_dir);
            Ok(inline_local_resources(&content, html_dir))
        } else {
            Ok(content)
        }
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// git::get_repo_info でリポジトリ名を取得する
fn get_repo_name(repo_path: &str) -> Result<String, TasukiError> {
    let info = git::get_repo_info(repo_path)?;
    Ok(info.repo_name)
}

/// 安全のため、設計書のファイル名(パス)を検証する
fn validate_design_doc_filename(filename: &str) -> Result<(), TasukiError> {
    let path = Path::new(filename);

    // 空のパスは受け付けない
    if path.components().count() == 0 {
        return Err(TasukiError::Io(
            "Invalid filename: empty path".to_string(),
        ));
    }

    // 通常の名前だけを許す(ParentDir、CurDir、RootDir、Prefix は拒む)
    for component in path.components() {
        match component {
            Component::Normal(_) => {}
            _ => {
                return Err(TasukiError::Io(
                    "Invalid filename: path traversal detected".to_string(),
                ))
            }
        }
    }

    if !is_doc_extension(path) {
        return Err(TasukiError::Io(
            "Invalid filename: only .md and .html files are allowed".to_string(),
        ));
    }

    Ok(())
}

/// HTML が参照しているローカルの CSS と JS を、HTML の中に埋め込む。
/// 相対パスの `<link href="...css">` は `<style>` に、`<script src="...js">` は中身入りの `<script>` に置き換える。
/// CDN の参照(http:// と https://)はそのまま残す。
/// 参照先のファイルがなければ、元のタグを残す。
fn inline_local_resources(html: &str, html_dir: &Path) -> String {
    use regex::Regex;

    // <link ... href="....css" ...> に一致させる
    let css_re =
        Regex::new(r#"<link\s+[^>]*href="([^"]+\.css)"[^>]*>"#).unwrap();
    let result = css_re.replace_all(html, |caps: &regex::Captures| {
        let href = &caps[1];
        if href.starts_with("http://") || href.starts_with("https://") {
            return caps[0].to_string();
        }
        let file_path = html_dir.join(href);
        match fs::read_to_string(&file_path) {
            Ok(content) => {
                // CSS の中の </style> でタグが途中で閉じないように、エスケープする
                let escaped = content.replace("</style>", "<\\/style>");
                format!("<style>{}</style>", escaped)
            }
            Err(_) => caps[0].to_string(),
        }
    });

    // <script ... src="....js" ...></script> に一致させる
    let js_re =
        Regex::new(r#"<script\s+[^>]*src="([^"]+\.js)"[^>]*>\s*</script>"#).unwrap();
    let result = js_re.replace_all(&result, |caps: &regex::Captures| {
        let src = &caps[1];
        if src.starts_with("http://") || src.starts_with("https://") {
            return caps[0].to_string();
        }
        let file_path = html_dir.join(src);
        match fs::read_to_string(&file_path) {
            Ok(content) => {
                // JS の中の </script> でタグが途中で閉じないように、エスケープする。
                // <\/script> は、JS の文字列とコメントの中でそのまま使える。
                let escaped = content.replace("</script>", "<\\/script>");
                format!("<script>{}</script>", escaped)
            }
            Err(_) => caps[0].to_string(),
        }
    });

    result.into_owned()
}

fn is_doc_extension(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|e| e.to_str()),
        Some("md") | Some("html")
    )
}

/// `dir` の下にある .md と .html を再帰的に集める。パスは `base` からの相対パスで入れる。
fn collect_doc_files(base: &Path, dir: &Path, files: &mut Vec<String>) -> Result<(), TasukiError> {
    let entries = fs::read_dir(dir)
        .map_err(|e| TasukiError::Io(format!("Cannot read design dir: {}", e)))?;

    for entry in entries {
        let entry = entry.map_err(|e| TasukiError::Io(e.to_string()))?;
        let path = entry.path();

        if path.is_dir() {
            collect_doc_files(base, &path, files)?;
        } else if is_doc_extension(&path) {
            if let Ok(rel) = path.strip_prefix(base) {
                files.push(rel.to_string_lossy().to_string());
            }
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lsp::CallHierarchyCall;

    #[test]
    fn リポジトリの中のファイルだけを_読めるようにする() {
        let dir = tempfile::TempDir::new().unwrap();
        let repo = dir.path().join("repo");
        fs::create_dir_all(repo.join("docs")).unwrap();
        fs::write(repo.join("docs/guide.md"), "").unwrap();
        fs::write(dir.path().join("secret.txt"), "").unwrap();
        let lsp = LspServers::default();
        let can_read = |path: &str| check_readable(&lsp, repo.to_str().unwrap(), path).is_ok();

        assert!(can_read("docs/guide.md"));
        assert!(can_read(repo.join("docs/guide.md").to_str().unwrap()));
        assert!(!can_read("../secret.txt"));
        assert!(!can_read(dir.path().join("secret.txt").to_str().unwrap()));
        assert!(!can_read("docs/none.md"));
    }

    #[test]
    fn inspector_が出した呼び出し先は_リポジトリの外でも読める() {
        let dir = tempfile::TempDir::new().unwrap();
        let library = dir.path().join("vec.rs").to_str().unwrap().to_string();
        fs::write(&library, "").unwrap();
        let repo = tempfile::TempDir::new().unwrap();
        let repo = repo.path().to_str().unwrap();
        let lsp = LspServers::default();
        assert!(check_readable(&lsp, repo, &library).is_err());

        lsp.for_language("rust").unwrap().remember_shown(&[CallHierarchyCall {
            name: "push".to_string(),
            kind: "method".to_string(),
            file_path: library.clone(),
            line: 0,
            character: 0,
            code_snippet: String::new(),
            call_lines: vec![],
        }]);

        assert!(check_readable(&lsp, repo, &library).is_ok());
    }

    #[test]
    fn test_validate_design_doc_filename_valid() {
        assert!(validate_design_doc_filename("0001_design.md").is_ok());
        assert!(validate_design_doc_filename("my-design.md").is_ok());
        assert!(validate_design_doc_filename("subdir/file.md").is_ok());
        assert!(validate_design_doc_filename("a/b/c/deep.md").is_ok());
    }

    #[test]
    fn test_validate_design_doc_filename_html_valid() {
        assert!(validate_design_doc_filename("0007_html-view-mode.html").is_ok());
        assert!(validate_design_doc_filename("design.html").is_ok());
        assert!(validate_design_doc_filename("subdir/file.html").is_ok());
    }

    #[test]
    fn test_collect_doc_files_includes_html() {
        let dir = tempfile::TempDir::new().unwrap();
        let base = dir.path();
        std::fs::write(base.join("readme.md"), "# README").unwrap();
        std::fs::write(base.join("design.html"), "<h1>Design</h1>").unwrap();
        std::fs::write(base.join("notes.txt"), "notes").unwrap();
        std::fs::create_dir(base.join("sub")).unwrap();
        std::fs::write(base.join("sub/nested.html"), "<p>nested</p>").unwrap();

        let mut files = Vec::new();
        collect_doc_files(base, base, &mut files).unwrap();
        files.sort();

        assert!(files.contains(&"readme.md".to_string()));
        assert!(files.contains(&"design.html".to_string()));
        assert!(files.contains(&"sub/nested.html".to_string()));
        assert!(!files.contains(&"notes.txt".to_string()));
    }

    #[test]
    fn test_validate_design_doc_filename_path_traversal() {
        assert!(validate_design_doc_filename("../secret.md").is_err());
        assert!(validate_design_doc_filename("../../etc/passwd").is_err());
        assert!(validate_design_doc_filename("sub/../escape.md").is_err());
    }

    #[test]
    fn test_validate_design_doc_filename_wrong_extension() {
        assert!(validate_design_doc_filename("file.txt").is_err());
        assert!(validate_design_doc_filename("file.rs").is_err());
        assert!(validate_design_doc_filename("file").is_err());
        assert!(validate_design_doc_filename("file.jsx").is_err());
    }

    #[test]
    fn test_read_external_file_accepts_html() {
        let dir = tempfile::TempDir::new().unwrap();
        let html_path = dir.path().join("design.html");
        std::fs::write(&html_path, "<h1>Hello</h1>").unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let result = rt.block_on(read_external_file(html_path.to_string_lossy().to_string()));
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "<h1>Hello</h1>");
    }

    #[test]
    fn test_read_external_file_rejects_non_doc() {
        let dir = tempfile::TempDir::new().unwrap();
        let txt_path = dir.path().join("notes.txt");
        std::fs::write(&txt_path, "notes").unwrap();

        let rt = tokio::runtime::Runtime::new().unwrap();
        let result = rt.block_on(read_external_file(txt_path.to_string_lossy().to_string()));
        assert!(result.is_err());
    }

    #[test]
    fn test_validate_design_doc_filename_special() {
        assert!(validate_design_doc_filename(".").is_err());
        assert!(validate_design_doc_filename("..").is_err());
        assert!(validate_design_doc_filename("/etc/passwd").is_err());
    }

    #[test]
    fn test_inline_local_resources_css() {
        let dir = tempfile::TempDir::new().unwrap();
        let template_dir = dir.path().join("template");
        std::fs::create_dir(&template_dir).unwrap();
        std::fs::write(template_dir.join("design.css"), "body { color: red; }").unwrap();

        let html_dir = dir.path().join("docs");
        std::fs::create_dir(&html_dir).unwrap();

        let html = r#"<link rel="stylesheet" href="../template/design.css">"#;
        let result = inline_local_resources(html, &html_dir);
        assert_eq!(result, "<style>body { color: red; }</style>");
    }

    #[test]
    fn test_inline_local_resources_css_href_first() {
        let dir = tempfile::TempDir::new().unwrap();
        let template_dir = dir.path().join("template");
        std::fs::create_dir(&template_dir).unwrap();
        std::fs::write(template_dir.join("design.css"), "h1 { font-size: 2em; }").unwrap();

        let html_dir = dir.path().join("docs");
        std::fs::create_dir(&html_dir).unwrap();

        let html = r#"<link href="../template/design.css" rel="stylesheet">"#;
        let result = inline_local_resources(html, &html_dir);
        assert_eq!(result, "<style>h1 { font-size: 2em; }</style>");
    }

    #[test]
    fn test_inline_local_resources_js() {
        let dir = tempfile::TempDir::new().unwrap();
        let template_dir = dir.path().join("template");
        std::fs::create_dir(&template_dir).unwrap();
        std::fs::write(template_dir.join("design.js"), "console.log('hello');").unwrap();

        let html_dir = dir.path().join("docs");
        std::fs::create_dir(&html_dir).unwrap();

        let html = r#"<script src="../template/design.js"></script>"#;
        let result = inline_local_resources(html, &html_dir);
        assert_eq!(result, "<script>console.log('hello');</script>");
    }

    #[test]
    fn test_inline_local_resources_cdn_untouched() {
        let dir = tempfile::TempDir::new().unwrap();
        let html = r#"<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">"#;
        let result = inline_local_resources(html, dir.path());
        assert_eq!(result, html);
    }

    #[test]
    fn test_inline_local_resources_missing_file_keeps_original() {
        let dir = tempfile::TempDir::new().unwrap();
        let html = r#"<link rel="stylesheet" href="../template/missing.css">"#;
        let result = inline_local_resources(html, dir.path());
        assert_eq!(result, html);
    }

    #[test]
    fn test_inline_local_resources_js_escapes_closing_script_tag() {
        let dir = tempfile::TempDir::new().unwrap();
        let template_dir = dir.path().join("template");
        std::fs::create_dir(&template_dir).unwrap();
        std::fs::write(
            template_dir.join("design.js"),
            "/* Usage: <script src=\"design.js\"></script> */\nconsole.log('ok');",
        )
        .unwrap();

        let html_dir = dir.path().join("docs");
        std::fs::create_dir(&html_dir).unwrap();

        let html = r#"<script src="../template/design.js"></script>"#;
        let result = inline_local_resources(html, &html_dir);
        // タグが途中で閉じないように、JS の中の </script> はエスケープされる
        assert_eq!(
            result,
            "<script>/* Usage: <script src=\"design.js\"><\\/script> */\nconsole.log('ok');</script>"
        );
        // 最後の閉じタグより前に、エスケープしていない </script> が残っていない
        let inner = &result["<script>".len()..result.len() - "</script>".len()];
        assert!(!inner.contains("</script>"));
    }

    #[test]
    fn test_inline_local_resources_md_skipped() {
        let content = "# Hello\nThis is markdown";
        let dir = tempfile::TempDir::new().unwrap();
        let result = inline_local_resources(content, dir.path());
        assert_eq!(result, content);
    }
}
