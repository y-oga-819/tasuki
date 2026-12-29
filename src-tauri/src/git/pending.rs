//! 次のコミットに入る中身の差分。
//! コミットを止めたときは、hooks/tasuki-git-hooks/ の pre-commit が残した記録を使う。
//! 止めたコミットがなければ、今の stage を使う。

use std::fs;

use git2::{Index, Oid, Repository, Tree};
use serde::{Deserialize, Serialize};

use super::approvals::{comparable_approvals, hash_in_tree};
use super::diff::{content_hash, index_entry, parse_diff, reviewed_content, workdir_options};
use super::diff::{DiffResult, NewSide};
use super::repo::open_repo;
use crate::error::TasukiError;

/// 記録の置き場所。git のディレクトリの中に、hook が書く
pub const PENDING_COMMIT: &str = "tasuki/pending-commit.json";

/// hook が書く記録
#[derive(Deserialize)]
struct Record {
    head: String,
    tree: String,
}

/// 次のコミットに入る中身
#[derive(Debug, Serialize)]
pub struct PendingCommit {
    /// 中身の番号。中身が変わると変わる
    pub tree: String,
    /// 止めたコミットのものか。今の stage なら false
    pub blocked: bool,
    /// 変わっているのに、このコミットには入らないファイルの数
    pub left_out: usize,
}

/// 止めたコミットの tree。止めたあとに HEAD が動いていれば、古い記録なので None
fn blocked_tree(repo: &Repository, head: Oid) -> Option<Oid> {
    let json = fs::read_to_string(repo.path().join(PENDING_COMMIT)).ok()?;
    let record: Record = serde_json::from_str(&json).ok()?;
    let tree = record.tree.parse().ok()?;
    (head.to_string() == record.head && repo.find_tree(tree).is_ok()).then_some(tree)
}

/// HEAD の tree と、次のコミットに入る tree と、それが止めたコミットのものか。
/// まだコミットがないときと、マージの衝突が残っていて tree を作れないときは None
fn head_and_pending(repo: &Repository) -> Option<(Tree<'_>, Tree<'_>, bool)> {
    let head = repo.head().ok()?.peel_to_commit().ok()?;
    let blocked = blocked_tree(repo, head.id());
    let pending = match blocked {
        Some(tree) => tree,
        None => repo.index().ok()?.write_tree().ok()?,
    };
    let pending = repo.find_tree(pending).ok()?;
    Some((head.tree().ok()?, pending, blocked.is_some()))
}

/// 次のコミットに入る中身があるかを調べる
pub fn get_pending_commit(repo_path: &str) -> Result<Option<PendingCommit>, TasukiError> {
    let repo = open_repo(repo_path)?;
    let Some((head, pending, blocked)) = head_and_pending(&repo) else {
        return Ok(None);
    };
    let mut opts = workdir_options();
    let changed = repo.diff_tree_to_workdir_with_index(Some(&head), Some(&mut opts))?;
    let left_out = changed
        .deltas()
        .filter(|delta| {
            let path = delta
                .new_file()
                .path()
                .unwrap_or("".as_ref())
                .to_string_lossy()
                .to_string();
            // サブモジュールのように、中身のハッシュがないものは数えない
            content_hash(&repo, delta, &path)
                .is_some_and(|hash| hash != hash_in_tree(Some(&pending), &path))
        })
        .count();
    let tree = pending.id().to_string();
    Ok(Some(PendingCommit {
        tree,
        blocked,
        left_out,
    }))
}

/// 次のコミットに入る変更を取得する。
/// `unapproved` なら、承認したことのあるファイルは、承認した中身と比べる。
pub fn get_pending_diff(repo_path: &str, unapproved: bool) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;
    let (head, pending, _) = head_and_pending(&repo)
        .ok_or_else(|| TasukiError::Git("Cannot read the staged changes".to_string()))?;
    let mut diff = repo.diff_tree_to_tree(Some(&head), Some(&pending), None)?;

    if unapproved {
        let approvals = comparable_approvals(&repo, Some(&head));
        let mut base = Index::new()?;
        base.read_tree(&head)?;
        for delta in diff.deltas() {
            let file = delta.new_file();
            let Some(path) = file.path() else { continue };
            let mode = u32::from(file.mode());
            match reviewed_content(&repo, Some(&head), &approvals, path, mode) {
                Some((id, mode)) => base.add(&index_entry(path, id, mode))?,
                None => base.remove_path(path)?,
            }
        }
        let mut target = Index::new()?;
        target.read_tree(&pending)?;
        diff = repo.diff_index_to_index(&base, &target, None)?;
    }
    parse_diff(&repo, &mut diff, NewSide::Git)
}

#[cfg(test)]
mod tests {
    use super::super::approvals::tests::{changed_lines, git, setup_repo};
    use super::super::update_approvals;
    use super::*;

    /// hook と同じ記録を、今の index から作る
    fn block_commit(dir: &std::path::Path) {
        let (head, tree) = (git(dir, &["rev-parse", "HEAD"]), git(dir, &["write-tree"]));
        fs::create_dir_all(dir.join(".git/tasuki")).unwrap();
        let json = format!(r#"{{"head":"{head}","tree":"{tree}"}}"#);
        fs::write(dir.join(".git/tasuki/pending-commit.json"), json).unwrap();
    }

    #[test]
    fn 止めたコミットに入る中身だけを出し_入らないファイルを数える() {
        let (dir, repo_path) = setup_repo();
        let write = |name: &str, body: &str| fs::write(dir.path().join(name), body).unwrap();

        write("staged.txt", "入る\n");
        fs::remove_file(dir.path().join("gone.txt")).unwrap();
        git(dir.path(), &["add", "-A"]);
        block_commit(dir.path());
        assert_eq!(get_pending_commit(&repo_path).unwrap().unwrap().left_out, 0);

        // 止まったあとに変えた分は入らない
        write("staged.txt", "入らない\n");
        write("new.txt", "入らない\n");
        assert_eq!(get_pending_commit(&repo_path).unwrap().unwrap().left_out, 2);
        let diff = get_pending_diff(&repo_path, false).unwrap();
        assert_eq!(
            changed_lines(&diff),
            [
                "gone.txt -gone.txt 1",
                "staged.txt -staged.txt 1",
                "staged.txt +入る"
            ]
        );
    }

    #[test]
    fn 止めたコミットの中で_承認のあとに変わった所だけを出す() {
        let (dir, repo_path) = setup_repo();
        let stage = |body: &str| {
            fs::write(dir.path().join("edited.txt"), body).unwrap();
            fs::remove_file(dir.path().join("gone.txt")).ok();
            git(dir.path(), &["add", "-A"]);
            block_commit(dir.path());
        };
        stage("1\n");
        let shown = get_pending_diff(&repo_path, false).unwrap().files;
        let shown = shown
            .into_iter()
            .map(|f| (f.file.path, f.file.content_hash.unwrap()));
        update_approvals(&repo_path, shown.collect(), true).unwrap();
        assert!(get_pending_diff(&repo_path, true).unwrap().files.is_empty());

        stage("1\n2\n");
        let diff = get_pending_diff(&repo_path, true).unwrap();
        assert_eq!(changed_lines(&diff), ["edited.txt +2"]);
    }

    #[test]
    fn head_が動いたら_古い記録は使わない() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join("edited.txt"), "2\n").unwrap();
        git(dir.path(), &["add", "-A"]);
        block_commit(dir.path());
        assert!(get_pending_commit(&repo_path).unwrap().unwrap().blocked);
        git(dir.path(), &["commit", "-qm", "x"]);
        assert!(!get_pending_commit(&repo_path).unwrap().unwrap().blocked);
    }

    #[test]
    fn 止めたコミットがなければ_今の_stage_を出す() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join("edited.txt"), "1\n").unwrap();
        git(dir.path(), &["add", "edited.txt"]);
        fs::write(dir.path().join("new.txt"), "入らない\n").unwrap();

        let pending = get_pending_commit(&repo_path).unwrap().unwrap();
        assert_eq!((pending.blocked, pending.left_out), (false, 1));
        let diff = get_pending_diff(&repo_path, false).unwrap();
        let paths: Vec<_> = diff.files.iter().map(|f| &f.file.path).collect();
        assert_eq!(paths, ["edited.txt"]);
    }
}
