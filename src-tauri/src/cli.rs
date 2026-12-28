use serde::Serialize;

/// 解析した CLI 引数。フロントエンドに渡す
#[derive(Debug, Clone, Serialize)]
pub struct CliArgs {
    /// 起動時の差分モード
    pub mode: String,
    /// 1つ目の ref(ブランチ名、コミットなど)
    pub from_ref: Option<String>,
    /// 2つ目の ref(範囲の比較で使う)
    pub to_ref: Option<String>,
    /// 開くドキュメント
    pub doc_file: Option<String>,
}

/// CLI 引数を解析する
///
/// 使い方:
///   tasuki                    → mode="uncommitted"
///   tasuki .                  → mode="uncommitted"
///   tasuki staged             → mode="staged"
///   tasuki working            → mode="working"
///   tasuki HEAD~3             → mode="commit", from_ref="HEAD~3"
///   tasuki abc1234            → mode="commit", from_ref="abc1234"
///   tasuki feature main       → mode="range", from_ref="feature", to_ref="main"
///   tasuki docs               → mode="docs"
///   tasuki docs file.md       → mode="docs", doc_file="file.md"
///   tasuki init               → mode="init"
pub fn parse_cli_args(args: &[String]) -> CliArgs {
    // 実行ファイル名(args[0])を飛ばす
    let user_args: Vec<&str> = args.iter().skip(1).map(|s| s.as_str()).collect();

    match user_args.as_slice() {
        [] | ["."] => CliArgs {
            mode: "uncommitted".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
        ["staged"] => CliArgs {
            mode: "staged".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
        ["working"] => CliArgs {
            mode: "working".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
        ["docs"] => CliArgs {
            mode: "docs".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
        ["docs", file] => CliArgs {
            mode: "docs".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: Some(file.to_string()),
        },
        ["init"] => CliArgs {
            mode: "init".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
        [from, to] => CliArgs {
            mode: "range".to_string(),
            from_ref: Some(from.to_string()),
            to_ref: Some(to.to_string()),
            doc_file: None,
        },
        [commit_ref] => CliArgs {
            mode: "commit".to_string(),
            from_ref: Some(commit_ref.to_string()),
            to_ref: None,
            doc_file: None,
        },
        _ => CliArgs {
            mode: "uncommitted".to_string(),
            from_ref: None,
            to_ref: None,
            doc_file: None,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_no_args() {
        let args = vec!["tasuki".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "uncommitted");
    }

    #[test]
    fn test_parse_dot() {
        let args = vec!["tasuki".to_string(), ".".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "uncommitted");
    }

    #[test]
    fn test_parse_staged() {
        let args = vec!["tasuki".to_string(), "staged".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "staged");
    }

    #[test]
    fn test_parse_working() {
        let args = vec!["tasuki".to_string(), "working".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "working");
    }

    #[test]
    fn test_parse_commit_ref() {
        let args = vec!["tasuki".to_string(), "HEAD~3".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "commit");
        assert_eq!(cli.from_ref.as_deref(), Some("HEAD~3"));
    }

    #[test]
    fn test_parse_range() {
        let args = vec![
            "tasuki".to_string(),
            "feature".to_string(),
            "main".to_string(),
        ];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "range");
        assert_eq!(cli.from_ref.as_deref(), Some("feature"));
        assert_eq!(cli.to_ref.as_deref(), Some("main"));
    }

    #[test]
    fn test_parse_docs() {
        let args = vec!["tasuki".to_string(), "docs".to_string()];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "docs");
    }

    #[test]
    fn test_parse_docs_file() {
        let args = vec![
            "tasuki".to_string(),
            "docs".to_string(),
            "architecture.md".to_string(),
        ];
        let cli = parse_cli_args(&args);
        assert_eq!(cli.mode, "docs");
        assert_eq!(cli.doc_file.as_deref(), Some("architecture.md"));
    }
}
