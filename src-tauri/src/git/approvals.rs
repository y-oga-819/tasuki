use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use git2::{Repository, Tree};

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

const APPROVALS: &str = "approvals.json";
/// 承認したときに HEAD にあった中身のハッシュ (なかったファイルは DELETED)
const HEADS: &str = "approval-heads.json";

/// 記録の置き場所。worktree ごとに分かれ、ブランチを切り替えても残る。
fn record_path(repo: &Repository, name: &str) -> PathBuf {
    repo.path().join("tasuki").join(name)
}

/// 読めない記録は「何も承認していない」とみなす。止まる側に倒れるので安全
fn read_record(repo: &Repository, name: &str) -> Approvals {
    fs::read_to_string(record_path(repo, name))
        .ok()
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default()
}

fn write_record(repo: &Repository, name: &str, record: &Approvals) -> Result<(), TasukiError> {
    let path = record_path(repo, name);
    let write = || -> std::io::Result<()> {
        fs::create_dir_all(path.parent().unwrap_or(Path::new(".")))?;
        fs::write(&path, serde_json::to_string(record)?)
    };
    write().map_err(|e| TasukiError::Io(format!("Cannot write approvals: {}", e)))
}

pub(super) fn hash_in_tree(tree: Option<&Tree<'_>>, path: &str) -> String {
    tree.and_then(|tree| tree.get_path(Path::new(path)).ok())
        .map_or(DELETED.to_string(), |entry| entry.id().to_string())
}

/// 今の中身と比べてよい承認。承認したあとに HEAD の中身が変わったファイルは除く。
/// 取り込んだほかの人の変更まで、承認のあとに変えたように見えてしまうため。
pub(super) fn comparable_approvals(repo: &Repository, head: Option<&Tree<'_>>) -> Approvals {
    let heads = read_record(repo, HEADS);
    let mut approvals = read_record(repo, APPROVALS);
    approvals.retain(|path, _| heads.get(path) == Some(&hash_in_tree(head, path)));
    approvals
}

/// 承認した中身を git に保存し、あとで今の中身と比べられるようにする。
/// 保存できなかったファイルは、HEAD から変わった所を全部見せることになるだけなので、
/// 失敗しても承認は続ける。
fn save_contents(workdir: &Path, shown: &Approvals) -> std::io::Result<()> {
    let mut child = Command::new("git")
        .arg("-C")
        .arg(workdir)
        .args(["hash-object", "-w", "--stdin-paths"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    if let Some(mut stdin) = child.stdin.take() {
        for path in shown.keys().filter(|path| workdir.join(path).is_file()) {
            writeln!(stdin, "{path}")?;
        }
    }
    child.wait()?;
    Ok(())
}

/// 画面に出ていた中身を承認する。`approved` が false なら、その中身の承認を外す。
/// 前の中身の承認は残し、そこからの変更だけを見られるようにする。
pub fn update_approvals(
    repo_path: &str,
    shown: Approvals,
    approved: bool,
) -> Result<(), TasukiError> {
    let repo = open_repo(repo_path)?;
    let mut approvals = read_record(&repo, APPROVALS);

    if approved {
        if let Some(workdir) = repo.workdir() {
            if let Err(e) = save_contents(workdir, &shown) {
                eprintln!("Cannot save approved contents: {e}");
            }
        }
        let head = repo.head().and_then(|h| h.peel_to_tree()).ok();
        let mut heads = read_record(&repo, HEADS);
        for path in shown.keys() {
            heads.insert(path.clone(), hash_in_tree(head.as_ref(), path));
        }
        write_record(&repo, HEADS, &heads)?;
        approvals.extend(shown);
    } else {
        approvals.retain(|file, hash| shown.get(file) != Some(hash));
    }
    write_record(&repo, APPROVALS, &approvals)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::git::{get_unapproved_diff, get_uncommitted_diff, DiffResult};
    use tempfile::TempDir;

    pub(in crate::git) fn git(dir: &Path, args: &[&str]) -> String {
        let output = Command::new("git")
            .current_dir(dir)
            .args(["-c", "user.name=t", "-c", "user.email=t@example.com"])
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success(), "git {:?}", args);
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    }

    pub(in crate::git) fn setup_repo() -> (TempDir, String) {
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
        read_record(&open_repo(repo_path).unwrap(), APPROVALS)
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

    /// 今の変更を、全部見て承認する
    fn approve_all(repo_path: &str) {
        let diff = get_uncommitted_diff(repo_path).unwrap();
        let shown = diff
            .files
            .into_iter()
            .map(|f| (f.file.path, f.file.content_hash.unwrap()));
        update_approvals(repo_path, shown.collect(), true).unwrap();
    }

    /// 変わった行を「パス 足したり消したりした行」の形で返す
    pub(in crate::git) fn changed_lines(diff: &DiffResult) -> Vec<String> {
        let mut result = Vec::new();
        for f in &diff.files {
            for line in f
                .hunks
                .iter()
                .flat_map(|h| &h.lines)
                .filter(|l| l.origin != ' ')
            {
                result.push(format!(
                    "{} {}{}",
                    f.file.path,
                    line.origin,
                    line.content.trim_end()
                ));
            }
        }
        result
    }

    #[test]
    fn 承認のあとに変わった所だけを出す() {
        let (dir, repo_path) = setup_repo();
        let write = |name: &str, body: &str| fs::write(dir.path().join(name), body).unwrap();
        write("edited.txt", "edited.txt 1\n承認した行\n");
        write("new.txt", "新しい 1\n");
        write("staged.txt", "staged.txt 2\n");
        fs::remove_file(dir.path().join("gone.txt")).unwrap();
        approve_all(&repo_path);
        assert!(get_unapproved_diff(&repo_path).unwrap().files.is_empty());

        write("edited.txt", "edited.txt 1\n承認した行\nあとで足した行\n");
        write("new.txt", "新しい 2\n");
        write("another.txt", "まだ見ていない\n");
        git(dir.path(), &["add", "edited.txt"]);

        let diff = get_unapproved_diff(&repo_path).unwrap();
        assert_eq!(
            changed_lines(&diff),
            [
                "another.txt +まだ見ていない",
                "edited.txt +あとで足した行",
                "new.txt -新しい 1",
                "new.txt +新しい 2",
            ]
        );
        // 画面に出た分を承認すれば、残りはなくなる
        let shown = diff
            .files
            .into_iter()
            .map(|f| (f.file.path, f.file.content_hash.unwrap()));
        update_approvals(&repo_path, shown.collect(), true).unwrap();
        assert!(get_unapproved_diff(&repo_path).unwrap().files.is_empty());
    }

    #[test]
    fn 承認のあとに_head_の中身が変わったファイルは_head_と比べる() {
        let (dir, repo_path) = setup_repo();
        let edit = |body: &str| fs::write(dir.path().join("edited.txt"), body).unwrap();
        edit("承認した\n");
        approve_all(&repo_path);
        // 承認していない中身を、自分でコミットした
        edit("コミットした\n");
        git(dir.path(), &["commit", "-qam", "x"]);
        edit("コミットした\n今の変更\n");

        let diff = get_unapproved_diff(&repo_path).unwrap();
        assert_eq!(changed_lines(&diff), ["edited.txt +今の変更"]);
    }

    #[test]
    fn 承認は足され_同じファイルは新しい中身に置き換わる() {
        let (_dir, repo_path) = setup_repo();
        update_approvals(&repo_path, files(&[("a", "1"), ("b", "1")]), true).unwrap();
        update_approvals(&repo_path, files(&[("b", "2")]), true).unwrap();
        assert_eq!(read(&repo_path), files(&[("a", "1"), ("b", "2")]));
    }

    #[test]
    fn 承認を外すと_画面に出ていた中身の承認だけが消える() {
        let (_dir, repo_path) = setup_repo();
        update_approvals(&repo_path, files(&[("a", "1"), ("b", "1")]), true).unwrap();
        update_approvals(&repo_path, files(&[("a", "2"), ("b", "1")]), false).unwrap();
        assert_eq!(read(&repo_path), files(&[("a", "1")]));
    }
}
