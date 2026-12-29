use git2::Repository;
use notify::RecursiveMode;
use notify_debouncer_mini::{new_debouncer, DebouncedEventBatch, DebouncedEventKind};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::TasukiError;
use crate::git::PENDING_COMMIT;

/// 動いているファイル監視のハンドル。drop すると、監視のスレッドが止まる。
pub struct WatcherHandle {
    stop_flag: Arc<AtomicBool>,
    join_handle: Option<JoinHandle<()>>,
}

impl Drop for WatcherHandle {
    fn drop(&mut self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(handle) = self.join_handle.take() {
            let _ = handle.join();
        }
    }
}

/// ファイルが変わったときに送るイベント
const FILE_CHANGED_EVENT: &str = "files-changed";

/// ゲートファイルが変わったときに送るイベント
const GATE_FILE_CHANGED_EVENT: &str = "gate-file-changed";

/// 止めたコミットの記録が書かれたか、消えたときに送るイベント
const PENDING_COMMIT_CHANGED_EVENT: &str = "pending-commit-changed";

/// 届いた変更のうち、差分の更新につながるものを見分ける
struct PathFilter {
    /// 監視しているリポジトリの場所。シンボリックリンクの先のパスで届くこともあるので両方持つ
    roots: Vec<PathBuf>,
    /// worktree のときに追加で監視する git のディレクトリ
    git_dirs: Vec<PathBuf>,
    repo: Option<Repository>,
}

impl PathFilter {
    fn new(root: &Path) -> Self {
        let mut roots = vec![root.to_path_buf()];
        if let Ok(canonical) = root.canonicalize() {
            if canonical != root {
                roots.push(canonical);
            }
        }
        Self {
            roots,
            git_dirs: resolve_worktree_git_dirs(root),
            repo: Repository::open(root).ok(),
        }
    }

    fn should_ignore(&self, path: &Path) -> bool {
        // worktree の git ディレクトリは本体の .git の中にもあるので、どれか 1 つで当てはまればよい
        let mut in_git_dirs = self
            .git_dirs
            .iter()
            .filter_map(|dir| path.strip_prefix(dir).ok())
            .peekable();
        if in_git_dirs.peek().is_some() {
            return !in_git_dirs.any(is_watched_git_path);
        }

        let Some(relative) = self.roots.iter().find_map(|r| path.strip_prefix(r).ok()) else {
            return true; // 承認ファイルを監視するディレクトリなど、リポジトリの外
        };

        let components: Vec<_> = relative.iter().collect();
        if let Some(dot_git) = components.iter().rposition(|c| *c == ".git") {
            let in_dot_git: PathBuf = components[dot_git + 1..].iter().collect();
            return !is_watched_git_path(&in_dot_git);
        }
        // 別の作業ツリーの変更は、このリポジトリの差分に出ない
        if components.iter().any(|c| *c == ".worktrees") {
            return true;
        }

        self.repo
            .as_ref()
            .is_some_and(|repo| is_ignored_by_git(repo, relative))
    }
}

/// コミットやブランチの切り替えで変わるファイルか
fn is_watched_git_path(in_git_dir: &Path) -> bool {
    in_git_dir == Path::new("HEAD") || in_git_dir.starts_with("refs")
}

/// コミットが止まったときに、後ろに隠れたウィンドウを前に出す
fn show_window(app_handle: &AppHandle) {
    if let Some(window) = app_handle.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// .gitignore などで無視されていて、差分に出ないファイルか
fn is_ignored_by_git(repo: &Repository, relative: &Path) -> bool {
    // 無視の対象でも、git で管理しているファイルは差分に出る
    let is_tracked = || -> Result<bool, git2::Error> {
        let mut index = repo.index()?;
        index.read(false)?;
        Ok(index.get_path(relative, 0).is_some())
    };
    repo.is_path_ignored(relative).unwrap_or(false) && !is_tracked().unwrap_or(false)
}

/// worktree のときに追加で監視する、git のディレクトリを求める。
/// 返すのは、worktree の gitdir と commondir(本体のリポジトリの .git/)。
fn resolve_worktree_git_dirs(repo_path: &Path) -> Vec<PathBuf> {
    let dot_git = repo_path.join(".git");
    if !dot_git.is_file() {
        return vec![];
    }

    let mut dirs = vec![];

    // .git ファイルから gitdir を読み取る
    let content = match std::fs::read_to_string(&dot_git) {
        Ok(c) => c,
        Err(_) => return dirs,
    };
    let Some(gitdir_str) = content.strip_prefix("gitdir: ") else {
        return dirs;
    };
    let gitdir_path = PathBuf::from(gitdir_str.trim());
    let gitdir = if gitdir_path.is_absolute() {
        gitdir_path
    } else {
        repo_path.join(gitdir_path)
    };

    // gitdir から commondir(本体のリポジトリの .git/)を求める
    let commondir_file = gitdir.join("commondir");
    if let Ok(rel) = std::fs::read_to_string(&commondir_file) {
        let commondir = gitdir.join(rel.trim());
        if let Ok(canonical) = commondir.canonicalize() {
            dirs.push(canonical);
        }
    }

    dirs.push(gitdir);
    dirs
}

/// ディレクトリの監視を始め、変更をフロントエンドにイベントで知らせる。
/// 返す `WatcherHandle` を drop すると、監視のスレッドが止まる。
pub fn start_watching(
    app_handle: AppHandle,
    watch_path: String,
    gate_file_path: Option<PathBuf>,
) -> Result<WatcherHandle, TasukiError> {
    let path = PathBuf::from(&watch_path);
    if !path.exists() {
        return Err(TasukiError::Watch(format!(
            "Path does not exist: {}",
            watch_path
        )));
    }

    let filter = PathFilter::new(&path);
    let git_path = |name| filter.repo.as_ref().map(|r| r.path().join(name));
    let pending_commit = git_path(PENDING_COMMIT);
    // git add で変わるファイル
    let index = git_path("index");

    let (tx, rx) = mpsc::channel();

    let mut debouncer = new_debouncer(Duration::from_millis(500), tx)?;

    debouncer
        .watcher()
        .watch(&path, RecursiveMode::Recursive)?;

    // worktree では、HEAD と refs の変更に気づくために、gitdir と commondir も監視する
    for gd in &filter.git_dirs {
        if gd.exists() {
            let _ = debouncer.watcher().watch(gd, RecursiveMode::Recursive);
        }
    }

    // Claude Code など、外からの書き込みに気づくために、ゲートファイルの親ディレクトリを監視する
    if let Some(ref gfp) = gate_file_path {
        if let Some(parent) = gfp.parent() {
            if parent.exists() {
                let _ = debouncer.watcher().watch(parent, RecursiveMode::NonRecursive);
            } else {
                // ないディレクトリは監視できないので、作っておく
                let _ = std::fs::create_dir_all(parent);
                let _ = debouncer.watcher().watch(parent, RecursiveMode::NonRecursive);
            }
        }
    }

    let stop_flag = Arc::new(AtomicBool::new(false));
    let flag_clone = Arc::clone(&stop_flag);

    let join_handle = std::thread::spawn(move || {
        let _debouncer = debouncer; // スレッドが終わるまで、debouncer を残しておく
        loop {
            if flag_clone.load(Ordering::Relaxed) {
                break;
            }
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Ok(DebouncedEventBatch::Events(events))) => {
                    let mut file_changed = Vec::new();
                    let mut gate_changed = false;
                    let mut pending_changed = false;

                    for event in events.iter().filter(|e| e.kind == DebouncedEventKind::Any) {
                        // ゲートファイルの変更かを調べる
                        if let Some(ref gfp) = gate_file_path {
                            if event.path == *gfp {
                                gate_changed = true;
                                continue;
                            }
                        }
                        // コミットできると記録は消える。そのときは前に出さない
                        let is_record = pending_commit.as_ref() == Some(&event.path);
                        if is_record && event.path.exists() {
                            show_window(&app_handle);
                        }
                        if is_record || index.as_ref() == Some(&event.path) {
                            pending_changed = true;
                            continue;
                        }
                        if !filter.should_ignore(&event.path) {
                            file_changed.push(event.path.to_string_lossy().to_string());
                        }
                    }

                    if !file_changed.is_empty() {
                        let _ = app_handle.emit(FILE_CHANGED_EVENT, &file_changed);
                    }
                    if pending_changed {
                        let _ = app_handle.emit(PENDING_COMMIT_CHANGED_EVENT, ());
                    }
                    if gate_changed {
                        let _ = app_handle.emit(GATE_FILE_CHANGED_EVENT, ());
                    }
                }
                Ok(Ok(DebouncedEventBatch::Rescan)) => {
                    // 監視の仕組みが変更を取りこぼしたかもしれない。どのファイルかは分からないので、
                    // フロントエンドに全体を更新してもらう(フロントエンドはパスの一覧を使わない)。
                    let _ = app_handle.emit(FILE_CHANGED_EVENT, Vec::<String>::new());
                    if gate_file_path.is_some() {
                        let _ = app_handle.emit(GATE_FILE_CHANGED_EVENT, ());
                    }
                }
                // DebouncedEventBatch は #[non_exhaustive] なので、残りの場合も書く必要がある
                Ok(Ok(_)) => {}
                Ok(Err(error)) => {
                    eprintln!("Watch error: {:?}", error);
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => {
                    break;
                }
            }
        }
    });

    Ok(WatcherHandle {
        stop_flag,
        join_handle: Some(join_handle),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn watcher_handle_drop_stops_thread() {
        let stop_flag = Arc::new(AtomicBool::new(false));
        let flag_clone = Arc::clone(&stop_flag);

        let join_handle = std::thread::spawn(move || {
            while !flag_clone.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(50));
            }
        });

        let handle = WatcherHandle {
            stop_flag,
            join_handle: Some(join_handle),
        };

        // drop すると、stop_flag が立ち、スレッドの終わりを待つ
        drop(handle);

        // ここまで来れば、スレッドは止まっている
    }

    #[test]
    fn watcher_handle_drop_is_safe_when_thread_already_finished() {
        let stop_flag = Arc::new(AtomicBool::new(false));

        let join_handle = std::thread::spawn(|| {
            // スレッドはすぐに終わる
        });

        let handle = WatcherHandle {
            stop_flag,
            join_handle: Some(join_handle),
        };

        // drop の前にスレッドが終わっていても、panic しない
        drop(handle);
    }

    fn setup_repo() -> (tempfile::TempDir, PathFilter) {
        let dir = tempfile::TempDir::new().unwrap();
        Repository::init(dir.path()).unwrap();
        std::fs::write(dir.path().join(".gitignore"), "node_modules/\n*.log\n").unwrap();
        let filter = PathFilter::new(dir.path());
        (dir, filter)
    }

    fn is_noticed(dir: &tempfile::TempDir, filter: &PathFilter, relative: &str) -> bool {
        !filter.should_ignore(&dir.path().join(relative))
    }

    #[test]
    fn 名前に_target_や_dist_を含むファイルの変更に気づく() {
        let (dir, filter) = setup_repo();
        for path in ["src/distance.ts", "docs/targets.md", "dist/app.js"] {
            assert!(is_noticed(&dir, &filter, path), "{path}");
        }
    }

    #[test]
    fn 置き場所の名前に_target_を含むリポジトリでも変更に気づく() {
        let parent = tempfile::TempDir::new().unwrap();
        let root = parent.path().join("target-app");
        Repository::init(&root).unwrap();
        let filter = PathFilter::new(&root);
        assert!(!filter.should_ignore(&root.join("src/main.rs")));
    }

    #[test]
    fn gitignore_で無視しているファイルの変更は知らせない() {
        let (dir, filter) = setup_repo();
        for path in ["node_modules/react/index.js", "logs/debug.log"] {
            assert!(!is_noticed(&dir, &filter, path), "{path}");
        }
    }

    #[test]
    fn 監視の途中で_gitignore_が変わっても従う() {
        let (dir, filter) = setup_repo();
        assert!(is_noticed(&dir, &filter, "coverage/index.html"));
        std::fs::write(dir.path().join(".gitignore"), "coverage/\n").unwrap();
        assert!(!is_noticed(&dir, &filter, "coverage/index.html"));
    }

    #[test]
    fn 無視の対象でも_git_で管理しているファイルの変更には気づく() {
        let (dir, filter) = setup_repo();
        std::fs::write(dir.path().join("kept.log"), "log\n").unwrap();
        let repo = Repository::open(dir.path()).unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("kept.log")).unwrap();
        index.write().unwrap();
        assert!(is_noticed(&dir, &filter, "kept.log"));
    }

    #[test]
    fn git_の中はコミットとブランチの変更だけに気づく() {
        let (dir, filter) = setup_repo();
        for path in [".git/HEAD", ".git/refs/heads/main"] {
            assert!(is_noticed(&dir, &filter, path), "{path}");
        }
        // 末尾が .git のパスでは、以前は監視のスレッドが止まっていた
        for path in [".git", ".git/index", ".git/HEAD.lock", "vendor/lib/.git"] {
            assert!(!is_noticed(&dir, &filter, path), "{path}");
        }
    }

    #[test]
    fn worktree_ではその_worktree_の_head_に気づく() {
        let (dir, _) = setup_repo();
        let git_dir = dir.path().join(".git/worktrees/wt");
        std::fs::create_dir_all(&git_dir).unwrap();
        std::fs::write(git_dir.join("commondir"), "../..\n").unwrap();
        let worktree = tempfile::TempDir::new().unwrap();
        let link = format!("gitdir: {}\n", git_dir.display());
        std::fs::write(worktree.path().join(".git"), link).unwrap();

        let filter = PathFilter::new(worktree.path());
        assert!(!filter.should_ignore(&git_dir.join("HEAD")));
        assert!(filter.should_ignore(&git_dir.join("index")));
    }

    #[test]
    fn リポジトリの外の変更は知らせない() {
        let (_dir, filter) = setup_repo();
        assert!(filter.should_ignore(Path::new("/tmp/tasuki/repo/main/other.json")));
    }
}
