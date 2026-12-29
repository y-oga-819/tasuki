//! 1 つの作業ツリーで、Tasuki を 1 つだけ開く。
//! コミットを止めるたびに git の hook が起動するので、開いていれば 2 つ目は終わる。

use std::fs::{self, File, TryLockError};
use std::path::Path;

use crate::git::open_repo;

/// 開いている間、持っておく鍵。落ちたときも含めて、アプリが終わると OS が外す。
/// 鍵のファイルを作れない場所では、持たずに開く
pub struct InstanceLock {
    file: Option<File>,
}

impl Drop for InstanceLock {
    /// ファイルを閉じるだけだと、ちょうど作っている途中の子プロセスにも渡っていて、
    /// 子が閉じるまで鍵が残ることがある。先に鍵を外す
    fn drop(&mut self) {
        if let Some(file) = &self.file {
            let _ = file.unlock();
        }
    }
}

/// 同じ作業ツリーの Tasuki がほかに開いていれば None
pub fn lock(repo_path: &str) -> Option<InstanceLock> {
    let file = open_repo(repo_path)
        .ok()
        .and_then(|repo| create_lock_file(repo.path()).ok());
    match file.as_ref().map(File::try_lock) {
        Some(Err(TryLockError::WouldBlock)) => None,
        _ => Some(InstanceLock { file }),
    }
}

fn create_lock_file(git_dir: &Path) -> std::io::Result<File> {
    let dir = git_dir.join("tasuki");
    fs::create_dir_all(&dir)?;
    File::create(dir.join("app.lock"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn 同じリポジトリでは_閉じるまで_2_つ目を開けない() {
        let dir = TempDir::new().unwrap();
        git2::Repository::init(dir.path()).unwrap();
        let path = dir.path().to_string_lossy();

        let first = lock(&path);
        assert!(first.is_some());
        assert!(lock(&path).is_none());
        drop(first);
        assert!(lock(&path).is_some());
    }

    #[test]
    fn 閉じた鍵は_子プロセスがまだ持っていても_外れる() {
        let dir = TempDir::new().unwrap();
        git2::Repository::init(dir.path()).unwrap();
        let path = dir.path().to_string_lossy();

        let first = lock(&path).unwrap();
        // 子プロセスを作った直後は、開いているファイルが子にも渡る。複製しても同じ状態になる
        let _in_child = first.file.as_ref().unwrap().try_clone().unwrap();
        drop(first);
        assert!(lock(&path).is_some());
    }

    #[test]
    fn git_リポジトリの外では_いくつでも開ける() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().to_string_lossy();
        let first = lock(&path);
        assert!(first.is_some() && lock(&path).is_some());
    }
}
