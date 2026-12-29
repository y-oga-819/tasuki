use git2::{Oid, Repository};
use serde::Serialize;

use super::approvals::{hash_working_file, DELETED};
use super::diff::{check_size, read_blob};
use super::repo::open_repo;
use crate::error::TasukiError;

/// 1 つのファイルとして読める大きさの上限。超えるファイルは、画面では開かない
const MAX_FULL_FILE_BYTES: u64 = 10_000_000;

/// 変更前と変更後の全文。足したファイルには変更前が、消したファイルには変更後がない
#[derive(Debug, Serialize)]
pub struct FullContents {
    pub old_content: Option<String>,
    pub new_content: Option<String>,
}

/// 差分に全文を入れなかったファイル(自動生成か、1MB を超えるもの)の全文を読む。
///
/// 中身は、差分に付けた番号で指定する。差分を出したあとにファイルが変わっていたら、
/// 差分の行と全文が合わないので、エラーにする。
pub fn read_full_file(
    repo_path: &str,
    path: &str,
    old_hash: Option<&str>,
    content_hash: &str,
) -> Result<FullContents, TasukiError> {
    let repo = open_repo(repo_path)?;
    let old_content = match old_hash {
        Some(hash) => Some(read_blob(&repo, Oid::from_str(hash)?, MAX_FULL_FILE_BYTES)?),
        None => None,
    };
    let new_content = match content_hash {
        DELETED => None,
        hash => Some(read_new_content(&repo, path, hash)?),
    };
    Ok(FullContents {
        old_content,
        new_content,
    })
}

fn read_new_content(repo: &Repository, path: &str, hash: &str) -> Result<String, TasukiError> {
    let id = Oid::from_str(hash)?;
    if repo.find_blob(id).is_ok() {
        return read_blob(repo, id, MAX_FULL_FILE_BYTES);
    }
    // まだ git に入れていない中身は、作業ツリーにしかない
    let workdir = repo
        .workdir()
        .ok_or_else(|| TasukiError::Git("Bare repository".to_string()))?;
    let full_path = workdir.join(path);
    check_size(std::fs::metadata(&full_path)?.len(), MAX_FULL_FILE_BYTES)?;
    let bytes = std::fs::read(&full_path)?;
    // 読む前に調べると、調べてから読むまでの間の変更に気づけない
    if hash_working_file(workdir, path).as_deref() != Some(hash) {
        return Err(TasukiError::Git(
            "The file has changed since this diff was loaded".to_string(),
        ));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::{get_uncommitted_diff, DiffFile};
    use std::fs;
    use std::path::Path;
    use tempfile::TempDir;

    const LOCK: &str = "package-lock.json";

    /// 自動生成のファイルを 1 つコミットしたリポジトリ
    fn setup_repo() -> (TempDir, String) {
        let dir = TempDir::new().unwrap();
        let repo = Repository::init(dir.path()).unwrap();
        fs::write(dir.path().join(LOCK), "{\n  \"v\": 1\n}\n").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new(LOCK)).unwrap();
        index.write().unwrap();
        let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
        let sig = git2::Signature::now("Test", "test@test.com").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
            .unwrap();
        let path = dir.path().to_string_lossy().to_string();
        (dir, path)
    }

    fn changed_file(repo_path: &str, path: &str) -> DiffFile {
        let diff = get_uncommitted_diff(repo_path).unwrap();
        let found = diff.files.into_iter().find(|f| f.file.path == path);
        let found = found.expect("差分にファイルがない");
        assert_eq!((found.old_content, found.new_content), (None, None));
        found.file
    }

    fn read(repo_path: &str, file: &DiffFile) -> Result<FullContents, TasukiError> {
        let hash = file.content_hash.as_deref().unwrap();
        read_full_file(repo_path, &file.path, file.old_hash.as_deref(), hash)
    }

    #[test]
    fn 自動生成のファイルの_変更前と変更後の全文を読める() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join(LOCK), "{\n  \"v\": 2\n}\n").unwrap();

        let contents = read(&repo_path, &changed_file(&repo_path, LOCK)).unwrap();
        assert_eq!(contents.old_content.as_deref(), Some("{\n  \"v\": 1\n}\n"));
        assert_eq!(contents.new_content.as_deref(), Some("{\n  \"v\": 2\n}\n"));
    }

    #[test]
    fn 消したファイルには変更後がなく_足したファイルには変更前がない() {
        let (dir, repo_path) = setup_repo();
        fs::remove_file(dir.path().join(LOCK)).unwrap();
        fs::write(dir.path().join("yarn.lock"), "まったく違う中身\n").unwrap();

        let deleted = read(&repo_path, &changed_file(&repo_path, LOCK)).unwrap();
        assert_eq!(deleted.old_content.as_deref(), Some("{\n  \"v\": 1\n}\n"));
        assert_eq!(deleted.new_content, None);

        let added = read(&repo_path, &changed_file(&repo_path, "yarn.lock")).unwrap();
        assert_eq!(added.old_content, None);
        assert_eq!(added.new_content.as_deref(), Some("まったく違う中身\n"));
    }

    #[test]
    fn 差分を出したあとに変わったファイルは_読まない() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join(LOCK), "{\n  \"v\": 2\n}\n").unwrap();
        let file = changed_file(&repo_path, LOCK);
        fs::write(dir.path().join(LOCK), "{\n  \"v\": 3\n}\n").unwrap();

        let error = read(&repo_path, &file).unwrap_err().to_string();
        assert!(error.contains("has changed"), "{error}");
    }

    #[test]
    fn 大きすぎるファイルは_読まない() {
        let (dir, repo_path) = setup_repo();
        let line = "a".repeat(999) + "\n";
        fs::write(dir.path().join("big.txt"), line.repeat(10_001)).unwrap();

        let file = changed_file(&repo_path, "big.txt");
        let error = read(&repo_path, &file).unwrap_err().to_string();
        assert!(error.contains("too large"), "{error}");
    }
}
