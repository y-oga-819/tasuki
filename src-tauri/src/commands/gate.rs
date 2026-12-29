use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::State;

use crate::error::TasukiError;
use crate::git;
use crate::state::AppState;

/// 指摘と判定を書き出すファイル。git のディレクトリの中に、承認の記録と並べて置く
pub const REVIEW_FILE: &str = "tasuki/review.json";

/// ファイルに書き出すコミットゲートのデータ(v3)
#[derive(Serialize)]
struct CommitGate {
    version: u32,
    /// "approved" か "rejected"。判定していなければ None
    status: Option<String>,
    timestamp: String,
    threads: serde_json::Value,
    doc_threads: serde_json::Value,
}

/// 作業ツリーごとに分かれ、ブランチを切り替えても、コミットしていない変更と一緒に残る
fn review_path(state: &State<AppState>) -> Result<PathBuf, TasukiError> {
    Ok(git::open_repo(&state.repo_path)?.path().join(REVIEW_FILE))
}

/// コミットゲートのファイルを書く(v3: スレッド単位)。
#[tauri::command]
pub async fn write_commit_gate(
    state: State<'_, AppState>,
    status: Option<String>,
    threads: String,
    doc_threads: String,
) -> Result<String, TasukiError> {
    let path = review_path(&state)?;
    let path_str = path.to_string_lossy().to_string();

    tokio::task::spawn_blocking(move || {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| TasukiError::Io(format!("Cannot create gate dir: {}", e)))?;
        }

        let gate = CommitGate {
            version: 3,
            status,
            timestamp: chrono::Utc::now().to_rfc3339(),
            threads: serde_json::from_str(&threads)
                .map_err(|e| TasukiError::Io(format!("Invalid threads JSON: {}", e)))?,
            doc_threads: serde_json::from_str(&doc_threads)
                .map_err(|e| TasukiError::Io(format!("Invalid doc_threads JSON: {}", e)))?,
        };

        let gate_json = serde_json::to_string(&gate)
            .map_err(|e| TasukiError::Io(format!("JSON serialize error: {}", e)))?;

        fs::write(&path, gate_json)
            .map_err(|e| TasukiError::Io(format!("Cannot write gate file: {}", e)))?;

        Ok(path_str)
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// 画面に出ていた中身を承認する。approved が false なら承認を外す
#[tauri::command]
pub async fn update_approvals(
    state: State<'_, AppState>,
    shown: git::Approvals,
    approved: bool,
) -> Result<(), TasukiError> {
    let repo_path = state.repo_path.clone();
    tokio::task::spawn_blocking(move || git::update_approvals(&repo_path, shown, approved))
        .await
        .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// いまのコミットゲートのファイルを読む。なければ None を返す。
#[tauri::command]
pub async fn read_commit_gate(state: State<'_, AppState>) -> Result<Option<String>, TasukiError> {
    let path = review_path(&state)?;

    tokio::task::spawn_blocking(move || {
        if !path.exists() {
            return Ok(None);
        }
        let content = fs::read_to_string(&path)
            .map_err(|e| TasukiError::Io(format!("Cannot read gate file: {}", e)))?;
        Ok(Some(content))
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}

/// コミットゲートのファイルを消す
#[tauri::command]
pub async fn clear_commit_gate(state: State<'_, AppState>) -> Result<(), TasukiError> {
    let path = review_path(&state)?;

    tokio::task::spawn_blocking(move || {
        if path.exists() {
            fs::remove_file(&path)
                .map_err(|e| TasukiError::Io(format!("Cannot remove gate file: {}", e)))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| TasukiError::Io(e.to_string()))?
}
