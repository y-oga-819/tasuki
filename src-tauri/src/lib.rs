pub mod cli;
pub mod commands;
pub mod error;
pub mod git;
pub mod instance;
pub mod lsp;
pub mod pty;
pub mod state;
pub mod watcher;

use parking_lot::Mutex;
use state::AppState;

/// カレントディレクトリから、git リポジトリのルートを求める。
/// 見つからないとき(git リポジトリの外など)は、カレントディレクトリを返す。
fn resolve_repo_root() -> String {
    let cwd = std::env::current_dir().unwrap_or_else(|_| std::path::PathBuf::from("."));
    git::discover_repo_root(&cwd)
        .unwrap_or_else(|_| cwd.to_string_lossy().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    let cli_args = cli::parse_cli_args(&args);

    let repo_path = resolve_repo_root();
    let Some(_instance_lock) = instance::lock(&repo_path) else {
        eprintln!("Tasuki is already open for this repository.");
        return;
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            // ウィンドウに戻ったときに自動で更新できるように、
            // フォーカスの変化をフロントエンドへ知らせる。
            use tauri::Manager;
            let main_window = app.get_webview_window("main")
                .expect("main window not found");
            let window_clone = main_window.clone();
            main_window.on_window_event(move |event| {
                use tauri::Emitter;
                if let tauri::WindowEvent::Focused(focused) = event {
                    let _ = window_clone.emit("window-focus-changed", focused);
                }
            });
            Ok(())
        })
        .manage(AppState {
            repo_path,
            watcher_handle: Mutex::new(None),
        })
        .manage(pty::PtyState::new())
        .manage(lsp::LspState::new())
        .manage(cli_args)
        .invoke_handler(tauri::generate_handler![
            commands::get_diff,
            commands::get_unapproved_diff,
            commands::get_pending_commit,
            commands::get_pending_diff,
            commands::get_ref_diff,
            commands::get_commit_diff,
            commands::get_log,
            commands::list_docs,
            commands::read_file,
            commands::start_watching,
            commands::get_repo_path,
            commands::get_cli_args,
            commands::get_head_sha,
            commands::get_diff_hash,
            commands::get_repo_info,
            commands::list_design_docs,
            commands::read_design_doc,
            commands::list_review_docs,
            commands::read_review_doc,
            commands::write_commit_gate,
            commands::read_commit_gate,
            commands::clear_commit_gate,
            commands::update_approvals,
            commands::list_dir_docs,
            commands::read_external_file,
            commands::open_in_zed,
            commands::spawn_terminal,
            commands::write_terminal,
            commands::resize_terminal,
            commands::kill_terminal,
            commands::is_terminal_alive,
            commands::check_changes,
            commands::send_to_claude_code,
            commands::exit_app,
            commands::lsp_start,
            commands::lsp_document_symbols,
            commands::lsp_hover,
            commands::lsp_incoming_calls,
            commands::lsp_outgoing_calls,
            commands::lsp_analyze_diff,
            commands::lsp_stop,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tasuki");
}
