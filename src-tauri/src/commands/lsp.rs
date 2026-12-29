use std::path::PathBuf;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, State};

use crate::error::TasukiError;
use crate::lsp::{
    CallHierarchyCall, ChangedLines, DiffInspection, DocumentSymbol, InspectorProgress, LspServers,
};
use crate::state::AppState;

/// `file_path` が、リポジトリの中を指しているかを確かめる。
pub(super) fn validate_file_path(file_path: &str, root_path: &str) -> Result<(), TasukiError> {
    let root = PathBuf::from(root_path);
    let full = if file_path.starts_with('/') {
        PathBuf::from(file_path)
    } else {
        root.join(file_path)
    };
    let canonical = full
        .canonicalize()
        .map_err(|_| TasukiError::Lsp(format!("Cannot resolve path: {file_path}")))?;
    let canonical_root = root
        .canonicalize()
        .map_err(|_| TasukiError::Lsp("Cannot resolve repo root".to_string()))?;
    if !canonical.starts_with(&canonical_root) {
        return Err(TasukiError::Lsp(format!(
            "Path traversal denied: {file_path}"
        )));
    }
    Ok(())
}

/// 画面から受け取る、変わったファイル (`DiffResult` から取り出したもの)。
#[derive(Debug, Deserialize)]
pub struct ChangedFileInfo {
    pub file_path: String,
    pub added_lines: Vec<u32>,
    pub deleted_lines: Vec<u32>,
}

#[tauri::command]
pub async fn lsp_start(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    language_id: String,
) -> Result<(), TasukiError> {
    let server = lsp.for_language(&language_id)?;
    server.ensure_started(&app_state.repo_path).await
}

#[tauri::command]
pub async fn lsp_document_symbols(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    file_path: String,
) -> Result<Vec<DocumentSymbol>, TasukiError> {
    validate_file_path(&file_path, &app_state.repo_path)?;
    let server = lsp.for_file(&file_path)?;
    server.document_symbols(&file_path).await
}

#[tauri::command]
pub async fn lsp_hover(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    file_path: String,
    line: u32,
    character: u32,
) -> Result<Option<String>, TasukiError> {
    validate_file_path(&file_path, &app_state.repo_path)?;
    let server = lsp.for_file(&file_path)?;
    server.hover(&file_path, line, character).await
}

#[tauri::command]
pub async fn lsp_incoming_calls(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    file_path: String,
    line: u32,
    character: u32,
) -> Result<Vec<CallHierarchyCall>, TasukiError> {
    validate_file_path(&file_path, &app_state.repo_path)?;
    let server = lsp.for_file(&file_path)?;
    server.incoming_calls(&file_path, line, character).await
}

#[tauri::command]
pub async fn lsp_outgoing_calls(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    file_path: String,
    line: u32,
    character: u32,
) -> Result<Vec<CallHierarchyCall>, TasukiError> {
    validate_file_path(&file_path, &app_state.repo_path)?;
    let server = lsp.for_file(&file_path)?;
    server.outgoing_calls(&file_path, line, character).await
}

#[tauri::command]
pub async fn lsp_analyze_diff(
    lsp: State<'_, LspServers>,
    app_state: State<'_, AppState>,
    app_handle: AppHandle,
    changed_files: Vec<ChangedFileInfo>,
) -> Result<DiffInspection, TasukiError> {
    let root_path = app_state.repo_path.clone();

    // 調べる前に、すべてのパスを確かめる
    for f in &changed_files {
        validate_file_path(&f.file_path, &root_path)?;
    }

    // 内部の型に直す
    let changed_map: std::collections::HashMap<String, ChangedLines> = changed_files
        .into_iter()
        .map(|f| {
            (
                f.file_path,
                ChangedLines {
                    added: f.added_lines,
                    deleted: f.deleted_lines,
                },
            )
        })
        .collect();

    let inspection = lsp
        .analyze_diff(changed_map, &root_path, move |done, total| {
            let _ = app_handle.emit(
                "inspector:progress",
                InspectorProgress { done, total },
            );
        })
        .await;

    Ok(inspection)
}

#[tauri::command]
pub async fn lsp_stop(lsp: State<'_, LspServers>) -> Result<(), TasukiError> {
    lsp.stop();
    Ok(())
}
