use serde::Serialize;
use tauri::State;

use crate::cli::CliArgs;
use crate::error::TasukiError;
use crate::git::{self, CommitInfo, DiffResult, PendingCommit, RepoInfo};
use crate::state::AppState;
use crate::watcher;

/// 変更の有無だけを表す軽い情報。先に変更を確かめてから知らせるために使う
#[derive(Debug, Clone, Serialize)]
pub struct ChangeStatus {
    pub head_sha: String,
    pub has_changes: bool,
}

/// コミットしていない変更をすべて取得する(既定)
#[tauri::command]
pub async fn get_diff(state: State<'_, AppState>) -> Result<DiffResult, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_uncommitted_diff(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// まだ承認していない変更だけを取得する
#[tauri::command]
pub async fn get_unapproved_diff(state: State<'_, AppState>) -> Result<DiffResult, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_unapproved_diff(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 止めたコミットがあるかを調べる
#[tauri::command]
pub async fn get_pending_commit(
    state: State<'_, AppState>,
) -> Result<Option<PendingCommit>, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_pending_commit(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 止めたコミットに入るはずだった変更を取得する
#[tauri::command]
pub async fn get_pending_diff(
    state: State<'_, AppState>,
    unapproved: bool,
) -> Result<DiffResult, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_pending_diff(&repo_path, unapproved))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 2つの ref の差分を取得する
#[tauri::command]
pub async fn get_ref_diff(
    state: State<'_, AppState>,
    from_ref: String,
    to_ref: String,
) -> Result<DiffResult, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_ref_diff(&repo_path, &from_ref, &to_ref))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 指定したコミットの差分を取得する
#[tauri::command]
pub async fn get_commit_diff(
    state: State<'_, AppState>,
    commit_ref: String,
) -> Result<DiffResult, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_commit_diff(&repo_path, &commit_ref))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 最近のコミットログを取得する
#[tauri::command]
pub async fn get_log(
    state: State<'_, AppState>,
    max_count: Option<usize>,
) -> Result<Vec<CommitInfo>, TasukiError> {
    let repo_path = state.repo_path.clone();
    let count = max_count.unwrap_or(20);
    tokio::task::spawn_blocking(move || git::get_log(&repo_path, count))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// リポジトリの情報(名前、ブランチ、worktree かどうか)を取得する
#[tauri::command]
pub async fn get_repo_info(state: State<'_, AppState>) -> Result<RepoInfo, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_repo_info(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// いまのリポジトリのパスを取得する
#[tauri::command]
pub async fn get_repo_path(state: State<'_, AppState>) -> Result<String, TasukiError> {
    Ok(state.repo_path.clone())
}

/// HEAD のコミットの SHA を取得する
#[tauri::command]
pub async fn get_head_sha(state: State<'_, AppState>) -> Result<String, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::get_head_sha(&repo_path))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 変更を検知するために、差分の SHA-256 ハッシュを求める
#[tauri::command]
pub async fn get_diff_hash(
    _state: State<'_, AppState>,
    diff_result: DiffResult,
) -> Result<String, TasukiError> {
    Ok(tokio::task::spawn_blocking(move || git::compute_diff_hash(&diff_result))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?)
}

/// リポジトリのファイルの監視を始める
#[tauri::command]
pub async fn start_watching(
    app_handle: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<(), TasukiError> {
    let repo_path = state.repo_path.clone();

    // 監視する gate ファイルのパスを求める
    let gate_path = {
        let info = crate::git::get_repo_info(&repo_path)?;
        info.branch_name.map(|branch| {
            super::gate::gate_file_path(&info.repo_name, &branch)
        })
    };

    // 新しい監視を作る前に、前の監視があれば止める
    let mut watcher_guard = state.watcher_handle.lock();
    watcher_guard.take();

    let handle = watcher::start_watching(app_handle, repo_path, gate_path)?;
    *watcher_guard = Some(handle);
    Ok(())
}

/// 起動時に渡された CLI 引数を取得する
#[tauri::command]
pub async fn get_cli_args(cli_args: State<'_, CliArgs>) -> Result<CliArgs, TasukiError> {
    Ok(cli_args.inner().clone())
}

/// 変更の有無(HEAD の SHA と作業ツリーの状態)だけを調べる。
/// 差分をすべて作るより、ずっと軽い。
#[tauri::command]
pub async fn check_changes(state: State<'_, AppState>) -> Result<ChangeStatus, TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || {
        let repo = git::open_repo(&repo_path)?;
        let head_sha = repo.head()?.peel_to_commit()?.id().to_string();
        let has_changes = git::has_changes(&repo)?;
        Ok(ChangeStatus {
            head_sha,
            has_changes,
        })
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}
