use parking_lot::Mutex;

use crate::watcher::WatcherHandle;

/// コマンドの間で共有する、アプリの状態。
///
/// `repo_path` は起動後に変わらないので、Mutex は要らない。
/// `watcher_handle` は `parking_lot::Mutex` で守る(poison が起きない)。
pub struct AppState {
    pub repo_path: String,
    pub watcher_handle: Mutex<Option<WatcherHandle>>,
}
