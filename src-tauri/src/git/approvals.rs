use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::repo::open_repo;
use crate::error::TasukiError;

/// 消したファイルの「中身のハッシュ」として使う値
pub const DELETED: &str = "deleted";

/// 承認した中身。パスごとに、最後に承認した中身のハッシュを持つ。
/// コミットしても減らない。コミットしてよいかは hooks/tasuki-git-hooks/ の pre-commit が
/// コミットされる中身と比べて決める。
pub type Approvals = BTreeMap<String, String>;

/// 作業ツリーにあるファイルの中身のハッシュ (git が中身に付ける番号)。
/// hook と同じ値になるように、hook と同じ `git hash-object` で求める。
/// サブモジュールなど、ファイルでないものは None。
pub(super) fn hash_working_file(workdir: &Path, path: &str) -> Option<String> {
    if !workdir.join(path).is_file() {
        return None;
    }
    let output = Command::new("git")
        .arg("-C")
        .arg(workdir)
        .args(["hash-object", "--", path])
        .output()
        .ok()?;
    let hash = String::from_utf8(output.stdout).ok()?.trim().to_string();
    (output.status.success() && !hash.is_empty()).then_some(hash)
}

/// 記録の置き場所。worktree ごとに分かれ、ブランチを切り替えても残る。
fn approvals_path(repo_path: &str) -> Result<PathBuf, TasukiError> {
    Ok(open_repo(repo_path)?.path().join("tasuki/approvals.json"))
}

/// 画面に出ていた中身を承認する。`approved` が false なら、そのファイルの承認を外す。
pub fn update_approvals(
    repo_path: &str,
    shown: Approvals,
    approved: bool,
) -> Result<(), TasukiError> {
    let path = approvals_path(repo_path)?;
    // 読めない記録は「何も承認していない」とみなす。止まる側に倒れるので安全
    let mut approvals: Approvals = fs::read_to_string(&path)
        .ok()
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default();

    if approved {
        approvals.extend(shown);
    } else {
        approvals.retain(|file, _| !shown.contains_key(file));
    }

    let write = || -> std::io::Result<()> {
        fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))?;
        fs::write(&path, serde_json::to_string(&approvals)?)
    };
    write().map_err(|e| TasukiError::Io(format!("Cannot write approvals: {}", e)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::get_uncommitted_diff;
    use tempfile::TempDir;

    fn git(dir: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=t", "-c", "user.email=t@example.com"])
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success(), "git {:?}", args);
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    }

    fn setup_repo() -> (TempDir, String) {
        let dir = TempDir::new().unwrap();
        git(dir.path(), &["init", "-q"]);
        for name in ["edited.txt", "staged.txt", "gone.txt"] {
            fs::write(dir.path().join(name), format!("{name} 1\n")).unwrap();
        }
        git(dir.path(), &["add", "."]);
        git(dir.path(), &["commit", "-qm", "initial"]);
        let path = dir.path().to_string_lossy().to_string();
        (dir, path)
    }

    fn read(repo_path: &str) -> Approvals {
        let json = fs::read_to_string(approvals_path(repo_path).unwrap()).unwrap();
        serde_json::from_str(&json).unwrap()
    }

    fn files(pairs: &[(&str, &str)]) -> Approvals {
        pairs
            .iter()
            .map(|(p, h)| (p.to_string(), h.to_string()))
            .collect()
    }

    #[test]
    fn 差分の中身のハッシュは_作業ツリーのハッシュと同じになる() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join("edited.txt"), "2\n").unwrap();
        fs::write(dir.path().join("new.txt"), "new\n").unwrap();
        // ステージに入れたあとで、もう一度変える
        fs::write(dir.path().join("staged.txt"), "2\n").unwrap();
        git(dir.path(), &["add", "staged.txt"]);
        fs::write(dir.path().join("staged.txt"), "3\n").unwrap();
        fs::remove_file(dir.path().join("gone.txt")).unwrap();

        let diff = get_uncommitted_diff(&repo_path).unwrap();
        let hash_of = |path: &str| {
            let found = diff.files.iter().find(|f| f.file.path == path);
            found.unwrap().file.content_hash.clone().unwrap()
        };

        for path in ["edited.txt", "new.txt", "staged.txt"] {
            assert_eq!(
                hash_of(path),
                git(dir.path(), &["hash-object", path]),
                "{path}"
            );
        }
        assert_eq!(hash_of("gone.txt"), DELETED);
    }

    #[test]
    fn 承認は足され_同じファイルは新しい中身に置き換わる() {
        let (_dir, repo_path) = setup_repo();
        update_approvals(&repo_path, files(&[("a", "1"), ("b", "1")]), true).unwrap();
        update_approvals(&repo_path, files(&[("b", "2")]), true).unwrap();
        assert_eq!(read(&repo_path), files(&[("a", "1"), ("b", "2")]));
    }

    #[test]
    fn 承認を外すと_そのファイルだけが消える() {
        let (_dir, repo_path) = setup_repo();
        update_approvals(&repo_path, files(&[("a", "1"), ("b", "1")]), true).unwrap();
        update_approvals(&repo_path, files(&[("b", "1")]), false).unwrap();
        assert_eq!(read(&repo_path), files(&[("a", "1")]));
    }
}
