use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;
use tokio::sync::{oneshot, watch};

use crate::error::TasukiError;

mod trace;

// ---- 画面に渡す型 ----

#[derive(Debug, Clone, Serialize)]
pub struct LspLocation {
    pub file_path: String,
    pub line: u32,
    pub character: u32,
    pub end_line: u32,
    pub end_character: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocumentSymbol {
    pub name: String,
    pub kind: String,
    pub file_path: String,
    pub start_line: u32,
    pub start_character: u32,
    pub end_line: u32,
    pub end_character: u32,
    /// 名前の位置 (行、文字)。呼び出し元を聞くときは、この位置を渡す
    pub name_position: (u32, u32),
    pub children: Vec<DocumentSymbol>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CallHierarchyCall {
    pub name: String,
    pub kind: String,
    pub file_path: String,
    /// 関数の名前がある位置。この位置を渡すと、さらに上の呼び出し元を調べられる
    pub line: u32,
    pub character: u32,
    pub code_snippet: String,
    /// 呼び出し元の中で、実際に呼んでいる行 (0始まり)。呼び出し先では空
    pub call_lines: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MethodInspection {
    pub name: String,
    pub file_path: String,
    pub start_line: u32,
    pub end_line: u32,
    pub changed_lines: Vec<u32>,
    pub change_type: String,
    pub definition_code: String,
    pub callers: Vec<CallHierarchyCall>,
    pub callees: Vec<CallHierarchyCall>,
    pub hover_info: Option<String>,
    /// この関数を使っている、変わった関数
    pub used_by: Vec<ChangedUse>,
    /// 変わっていない関数を間にはさんで、この関数を使っている、変わった関数
    pub used_indirectly_by: Vec<IndirectUse>,
    /// 使っている所が多すぎて、間接のつながりを途中で調べるのをやめたか。
    /// true でも、見落としたつながりがあるとは限らない
    pub has_unchecked_users: bool,
}

/// 変わった関数が、別の変わった関数を使っている所
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChangedUse {
    /// 使っている側が、解析結果の何番目か
    pub method_index: usize,
    /// 使っている行 (0始まり)
    pub lines: Vec<u32>,
}

/// 変わった関数が、変わっていない関数を間にはさんで、別の変わった関数を使っている所
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct IndirectUse {
    /// 使っている側が、解析結果の何番目か
    pub method_index: usize,
    /// 間にある関数。使っている側に近い順
    pub between: Vec<FunctionBetween>,
}

/// 変わった関数の間にある、変わっていない関数
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
pub struct FunctionBetween {
    pub name: String,
    pub file_path: String,
    /// 関数の名前がある位置 (0始まり)
    pub line: u32,
    pub character: u32,
}

/// 差分を調べた結果
#[derive(Debug, Default, Serialize)]
pub struct DiffInspection {
    pub methods: Vec<MethodInspection>,
    /// 調べられなかった言語の、理由と次にすること。調べられた言語の結果は `methods` に入る
    pub errors: Vec<String>,
}

impl DiffInspection {
    /// 別のサーバーの結果を、後ろに足す
    fn append(&mut self, mut methods: Vec<MethodInspection>) {
        let offset = self.methods.len();
        for method in &mut methods {
            let direct = method.used_by.iter_mut().map(|user| &mut user.method_index);
            let indirect = method.used_indirectly_by.iter_mut().map(|user| &mut user.method_index);
            direct.chain(indirect).for_each(|index| *index += offset);
        }
        self.methods.append(&mut methods);
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct InspectorProgress {
    pub done: usize,
    pub total: usize,
}

// ---- この中だけで使う型 ----

/// 名前が使われている場所。行と文字は 0始まり
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Place {
    file_path: String,
    line: u32,
    character: u32,
}

/// ファイルの中にある関数
struct FunctionSymbol<'a> {
    symbol: &'a DocumentSymbol,
    use_position: (u32, u32),
}

/// 1つのファイルの変わった行。どちらも新しいファイルの行番号 (0始まり)
#[derive(Debug, Clone)]
pub struct ChangedLines {
    pub added: Vec<u32>,
    /// 行が消えた場所。消えた行のすぐ次に来る行の番号で表す
    pub deleted: Vec<u32>,
}

/// LSPサーバーに渡した、ファイルの中身
#[derive(Debug, Default)]
struct SentDocument {
    /// 渡した回数
    version: i64,
    text: String,
}

#[derive(Debug, Clone)]
pub(crate) struct ChangedMethod {
    name: String,
    file_path: String,
    start_line: u32,
    end_line: u32,
    name_position: (u32, u32),
    /// 使われている場所を聞くときに渡す位置。`memo` で包んだ関数だけ、名前の位置と違う
    use_position: (u32, u32),
    changed_lines: Vec<u32>,
    change_type: String,
}

// ---- LSPサーバーの状態 ----

/// プロジェクトの読み込みを待つ時間。過ぎたら、ほかの言語の結果を先に出す。
const LOADING_TIMEOUT: Duration = Duration::from_secs(60);

/// 言語ごとのLSPサーバー。差分に出てきた言語の分だけ起動する。
/// 起動してからプロジェクトを読み込むまで時間がかかるので、差分の言語が変わっても止めない。
#[derive(Default)]
pub struct LspServers {
    /// 起動するコマンドの名前ごとに持つ。同じコマンドを使う言語は、1 つのサーバーを使う
    servers: Mutex<BTreeMap<&'static str, Arc<LspState>>>,
}

impl LspServers {
    /// 指定した言語のサーバー。まだ起動していないこともある。
    pub fn for_language(&self, language_id: &str) -> Result<Arc<LspState>, TasukiError> {
        let (command, args) = detect_lsp_command(language_id)
            .ok_or_else(|| TasukiError::Lsp(format!("No LSP server for language: {language_id}")))?;
        let mut servers = self.servers.lock();
        let server = servers.entry(command).or_insert_with(|| Arc::new(LspState::new(command, args)));
        Ok(Arc::clone(server))
    }

    /// 指定したファイルを調べるサーバー。
    pub fn for_file(&self, file_path: &str) -> Result<Arc<LspState>, TasukiError> {
        self.for_language(detect_language_id(file_path))
    }

    /// 呼び出し元か呼び出し先として、画面に渡したことのあるファイルか。
    pub fn has_shown(&self, file_path: &str) -> bool {
        self.servers.lock().values().any(|server| server.has_shown(file_path))
    }

    /// すべてのサーバーを止める。
    pub fn stop(&self) {
        for server in self.servers.lock().values() {
            server.stop();
        }
    }

    /// 変わったファイルを言語ごとのサーバーに分けて同時に調べ、結果を 1 つにまとめる。
    /// `on_progress` には、すべてのサーバーを合わせた (終わった数, 全体の数) を渡す。
    pub async fn analyze_diff<F>(
        &self,
        changed_files: HashMap<String, ChangedLines>,
        root_path: &str,
        on_progress: F,
    ) -> DiffInspection
    where
        F: Fn(usize, usize) + Send + Sync + 'static,
    {
        let mut by_server: BTreeMap<&str, (Arc<LspState>, HashMap<String, ChangedLines>)> = BTreeMap::new();
        for (file_path, lines) in changed_files {
            let Ok(server) = self.for_file(&file_path) else {
                continue; // 調べられない種類のファイル
            };
            let (_, files) = by_server.entry(server.command).or_insert_with(|| (server, HashMap::new()));
            files.insert(file_path, lines);
        }

        let progress = Arc::new(Mutex::new(vec![(0usize, 0usize); by_server.len()]));
        let on_progress = Arc::new(on_progress);
        let mut tasks = Vec::new();
        for (i, (server, files)) in by_server.into_values().enumerate() {
            let root_path = root_path.to_string();
            let progress = Arc::clone(&progress);
            let on_progress = Arc::clone(&on_progress);
            tasks.push(tokio::spawn(async move {
                server.ensure_started(&root_path).await?;
                server.wait_until_loaded(LOADING_TIMEOUT).await?;
                server
                    .analyze_diff_from_changed(&files, &root_path, |done, total| {
                        let mut progress = progress.lock();
                        progress[i] = (done, total);
                        on_progress(
                            progress.iter().map(|(done, _)| done).sum(),
                            progress.iter().map(|(_, total)| total).sum(),
                        );
                    })
                    .await
            }));
        }

        let mut inspection = DiffInspection::default();
        for task in tasks {
            match task.await {
                Ok(Ok(methods)) => inspection.append(methods),
                Ok(Err(e)) => inspection.errors.push(e.to_string()),
                Err(e) => inspection.errors.push(format!("Inspector failed: {e}")),
            }
        }
        inspection
    }
}

/// LSPサーバー 1 つ
pub struct LspState {
    /// 起動するコマンド
    command: &'static str,
    args: &'static [&'static str],
    writer: Mutex<Option<ChildStdin>>,
    child: Mutex<Option<Child>>,
    reader_handle: Mutex<Option<JoinHandle<()>>>,
    /// LSPサーバーと、やり取りできるか。返事を読めなくなるか、書き込みに失敗すると false になる
    alive: Arc<AtomicBool>,
    /// プロジェクトを読み込んでいる途中か。この間に聞くと、呼び出し元などが 0 件で返ってくる
    loading: watch::Sender<bool>,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Value>>>>,
    next_id: Mutex<i64>,
    root_uri: Mutex<String>,
    /// LSPサーバーに中身を渡したファイル。URI ごとに持つ
    opened_files: Mutex<HashMap<String, SentDocument>>,
    /// 呼び出し元と呼び出し先として画面に渡したファイル。
    /// ライブラリの定義など、リポジトリの外にあっても画面で開ける
    shown_files: Mutex<HashSet<String>>,
}

impl LspState {
    fn new(command: &'static str, args: &'static [&'static str]) -> Self {
        Self {
            command,
            args,
            writer: Mutex::new(None),
            child: Mutex::new(None),
            reader_handle: Mutex::new(None),
            alive: Arc::new(AtomicBool::new(false)),
            loading: watch::Sender::new(false),
            pending: Arc::new(Mutex::new(HashMap::new())),
            next_id: Mutex::new(1),
            root_uri: Mutex::new(String::new()),
            opened_files: Mutex::new(HashMap::new()),
            shown_files: Mutex::new(HashSet::new()),
        }
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    /// 使える状態にする。動いていれば何もせず、止まっていれば起動し直す。
    pub async fn ensure_started(&self, root_path: &str) -> Result<(), TasukiError> {
        if self.is_alive() {
            return Ok(());
        }
        self.start(root_path)?;
        self.initialize().await
    }

    /// プロジェクトの読み込みが終わるのを待つ。`timeout` を過ぎても終わらなければ、失敗にする。
    async fn wait_until_loaded(&self, timeout: Duration) -> Result<(), TasukiError> {
        let mut loading = self.loading.subscribe();
        let loaded = tokio::time::timeout(timeout, loading.wait_for(|loading| !loading)).await;
        if loaded.is_err() {
            return Err(TasukiError::Lsp(format!(
                "{} is still loading the project. Press Retry to check again",
                self.command
            )));
        }
        // 読み込みの途中で落ちたときも、待つのをやめる
        self.check_alive()
    }

    fn start(&self, root_path: &str) -> Result<(), TasukiError> {
        // 落ちたサーバーの後始末をする。プロセスや、渡したファイルの記録が残っている
        self.stop();

        let child = Command::new(self.command)
            .args(self.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| start_error(self.command, &e))?;

        self.connect(child, root_path)
    }

    /// 起動したプロセスにつなぎ、返事を読むスレッドを動かす。
    fn connect(&self, mut child: Child, root_path: &str) -> Result<(), TasukiError> {
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| TasukiError::Lsp("Failed to capture LSP stdin".to_string()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| TasukiError::Lsp("Failed to capture LSP stdout".to_string()))?;

        *self.writer.lock() = Some(stdin);
        *self.child.lock() = Some(child);
        self.alive.store(true, Ordering::SeqCst);
        // 読み込みが終わったことを知らせてくるのは、rust-analyzer だけ
        self.loading.send_replace(self.command == "rust-analyzer");

        let root_uri = format!("file://{root_path}");
        *self.root_uri.lock() = root_uri;

        // LSPサーバーからの返事を、別のスレッドで読み続ける
        let pending = Arc::clone(&self.pending);
        let alive = Arc::clone(&self.alive);
        let loading = self.loading.clone();
        let handle = std::thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                match read_lsp_message(&mut reader) {
                    Ok(Some(msg)) => {
                        // `method` があれば、サーバーからの知らせ。読み込みの状態だけを使う
                        if let Some(method) = msg.get("method") {
                            if method == "experimental/serverStatus" {
                                let done = msg["params"]["quiescent"].as_bool().unwrap_or(true);
                                loading.send_replace(!done);
                            }
                        } else if let Some(id) = msg.get("id").and_then(|v| v.as_i64()) {
                            if let Some(sender) = pending.lock().remove(&id) {
                                let _ = sender.send(msg);
                            }
                        }
                    }
                    Ok(None) => break, // 出力が終わった
                    Err(_) => break,
                }
            }
            // もう返事は来ない。待っている問い合わせを、時間切れまで待たせずに失敗させる
            alive.store(false, Ordering::SeqCst);
            loading.send_replace(false);
            pending.lock().clear();
        });

        *self.reader_handle.lock() = Some(handle);

        Ok(())
    }

    /// LSPサーバーと最初のやり取りをし、使えるようになるのを待つ。
    /// 失敗したサーバーは使えないので止める。残すと、次から動いている扱いになる。
    async fn initialize(&self) -> Result<(), TasukiError> {
        let result = self.handshake().await;
        if result.is_err() {
            let stopped = self.check_alive();
            self.stop();
            stopped?;
        }
        result
    }

    /// initialize のやり取りをして、LSPサーバーが使えるようになるまで待つ。
    async fn handshake(&self) -> Result<(), TasukiError> {
        let root_uri = self.root_uri.lock().clone();

        let params = json!({
            "processId": std::process::id(),
            "rootUri": root_uri,
            "capabilities": {
                "textDocument": {
                    "callHierarchy": {
                        "dynamicRegistration": false
                    },
                    "documentSymbol": {
                        "dynamicRegistration": false,
                        "hierarchicalDocumentSymbolSupport": true
                    },
                    "hover": {
                        "dynamicRegistration": false,
                        "contentFormat": ["plaintext", "markdown"]
                    },
                    "definition": {
                        "dynamicRegistration": false
                    },
                    "references": {
                        "dynamicRegistration": false
                    }
                },
                // 読み込みが終わったことを、rust-analyzer に知らせてもらう
                "experimental": {
                    "serverStatusNotification": true
                }
            },
            "workspaceFolders": [{
                "uri": root_uri,
                "name": "workspace"
            }]
        });

        let _result = self.send_request("initialize", params).await?;

        // initialized の通知を送る (返事は来ない)
        self.send_notification("initialized", json!({}));

        Ok(())
    }

    /// ファイルの中にある、関数や型などの一覧を取る。
    pub async fn document_symbols(
        &self,
        file_path: &str,
    ) -> Result<Vec<DocumentSymbol>, TasukiError> {
        let uri = path_to_uri(file_path, &self.root_uri.lock());
        if !self.opened_files.lock().contains_key(&uri) {
            self.send_document(&uri);
        }

        let params = json!({
            "textDocument": { "uri": uri }
        });

        let result = self.send_request("textDocument/documentSymbol", params).await?;

        let symbols = result
            .get("result")
            .cloned()
            .unwrap_or(Value::Null);

        Ok(parse_document_symbols(&symbols, file_path))
    }

    /// その位置にある名前の、型や説明を取る。
    pub async fn hover(
        &self,
        file_path: &str,
        line: u32,
        character: u32,
    ) -> Result<Option<String>, TasukiError> {
        let uri = path_to_uri(file_path, &self.root_uri.lock());

        let params = json!({
            "textDocument": { "uri": uri },
            "position": { "line": line, "character": character }
        });

        let result = self.send_request("textDocument/hover", params).await?;

        let hover = result.get("result");
        if hover.is_none() || hover == Some(&Value::Null) {
            return Ok(None);
        }

        let contents = hover
            .and_then(|h| h.get("contents"));

        match contents {
            Some(Value::String(s)) => Ok(Some(s.clone())),
            Some(Value::Object(obj)) => {
                Ok(obj.get("value").and_then(|v| v.as_str()).map(|s| s.to_string()))
            }
            _ => Ok(None),
        }
    }

    /// その位置にある関数を、呼び出している関数を集める。
    pub async fn incoming_calls(
        &self,
        file_path: &str,
        line: u32,
        character: u32,
    ) -> Result<Vec<CallHierarchyCall>, TasukiError> {
        let items = self.prepare_call_hierarchy(file_path, line, character).await?;
        if items.is_empty() {
            return Ok(vec![]);
        }

        let item = &items[0];
        let params = json!({ "item": item });
        let result = self
            .send_request("callHierarchy/incomingCalls", params)
            .await?;

        let calls = parse_incoming_calls(result.get("result").unwrap_or(&Value::Null));
        self.remember_shown(&calls);
        Ok(calls)
    }

    /// 名前が使われている場所を集める。定義そのものは含まない。
    async fn references(
        &self,
        file_path: &str,
        line: u32,
        character: u32,
    ) -> Result<Vec<Place>, TasukiError> {
        let root_uri = self.root_uri.lock().clone();
        let params = json!({
            "textDocument": { "uri": path_to_uri(file_path, &root_uri) },
            "position": { "line": line, "character": character },
            "context": { "includeDeclaration": false }
        });
        let result = self.send_request("textDocument/references", params).await?;
        Ok(parse_references(result.get("result").unwrap_or(&Value::Null), &uri_to_path(&root_uri)))
    }

    /// 名前が出てくる場所を集める。依存の一覧は除く。名前を決めている場所は、混ざることがある。
    async fn uses(&self, root_path: &str, file_path: &str, use_position: (u32, u32)) -> Vec<Place> {
        let (line, character) = use_position;
        let references = self.references(file_path, line, character).await.unwrap_or_default();
        references
            .into_iter()
            .filter(|p| !is_dependency_list(&read_method_code(root_path, &p.file_path, p.line, p.line)))
            .collect()
    }

    /// その位置にある関数が、呼び出している関数を集める。
    pub async fn outgoing_calls(
        &self,
        file_path: &str,
        line: u32,
        character: u32,
    ) -> Result<Vec<CallHierarchyCall>, TasukiError> {
        let items = self.prepare_call_hierarchy(file_path, line, character).await?;
        if items.is_empty() {
            return Ok(vec![]);
        }

        let item = &items[0];
        let params = json!({ "item": item });
        let result = self
            .send_request("callHierarchy/outgoingCalls", params)
            .await?;

        let calls = parse_outgoing_calls(result.get("result").unwrap_or(&Value::Null));
        self.remember_shown(&calls);
        Ok(calls)
    }

    pub(crate) fn remember_shown(&self, calls: &[CallHierarchyCall]) {
        self.shown_files.lock().extend(calls.iter().map(|call| call.file_path.clone()));
    }

    /// 呼び出し元か呼び出し先として、画面に渡したことのあるファイルか。
    pub fn has_shown(&self, file_path: &str) -> bool {
        self.shown_files.lock().contains(file_path)
    }

    /// LSPサーバーを止める。
    pub fn stop(&self) {
        *self.writer.lock() = None;

        if let Some(mut child) = self.child.lock().take() {
            let _ = child.kill();
            let _ = child.wait();
        }

        if let Some(handle) = self.reader_handle.lock().take() {
            let _ = handle.join();
        }

        self.pending.lock().clear();
        self.opened_files.lock().clear();
        self.alive.store(false, Ordering::SeqCst);
    }

    // ---- 差分の解析 ----

    /// 変わった行を、それを含むいちばん内側の関数に割り当てる。
    /// `arrow_functions` は、アロー関数が入った const の名前の位置。
    pub(crate) fn match_lines_to_symbols(
        file_path: &str,
        changed_lines: &ChangedLines,
        symbols: &[DocumentSymbol],
        arrow_functions: &HashSet<(u32, u32)>,
    ) -> Vec<ChangedMethod> {
        let functions = collect_functions(symbols, arrow_functions);
        let added: HashSet<u32> = changed_lines.added.iter().copied().collect();

        let mut lines_by_function: HashMap<(u32, u32), Vec<u32>> = HashMap::new();
        for &line in changed_lines.added.iter().chain(&changed_lines.deleted) {
            let innermost = functions
                .iter()
                .filter(|FunctionSymbol { symbol: f, .. }| {
                    // 関数の先頭の行のすぐ上で消えた行は、その関数の外にある
                    let starts_before = f.start_line < line || added.contains(&line);
                    f.start_line <= line && line <= f.end_line && starts_before
                })
                .min_by_key(|f| f.symbol.end_line - f.symbol.start_line);
            if let Some(function) = innermost {
                let lines = lines_by_function.entry(function.symbol.name_position).or_default();
                if !lines.contains(&line) {
                    lines.push(line);
                }
            }
        }

        let mut result: Vec<ChangedMethod> = functions
            .iter()
            .filter_map(|&FunctionSymbol { symbol: f, use_position }| {
                let lines = lines_by_function.remove(&f.name_position)?;
                let is_new = (f.start_line..=f.end_line).all(|line| added.contains(&line));
                Some(ChangedMethod {
                    name: f.name.clone(),
                    file_path: file_path.to_string(),
                    start_line: f.start_line,
                    end_line: f.end_line,
                    name_position: f.name_position,
                    use_position,
                    changed_lines: lines,
                    change_type: if is_new { "added" } else { "modified" }.to_string(),
                })
            })
            .collect();
        result.sort_by_key(|m| m.start_line);
        result
    }

    /// 変わった行を含む const のうち、アロー関数が入ったものの名前の位置を集める。
    /// 記号の一覧だけでは値が関数かどうか分からないので、呼び出しの階層を持つかをLSPサーバーに聞く。
    async fn find_arrow_functions(
        &self,
        file_path: &str,
        changed_lines: &ChangedLines,
        symbols: &[DocumentSymbol],
    ) -> HashSet<(u32, u32)> {
        let mut found = HashSet::new();
        for (line, character) in changed_constants(symbols, changed_lines) {
            let items = self.prepare_call_hierarchy(file_path, line, character).await;
            if items.is_ok_and(|items| !items.is_empty()) {
                found.insert((line, character));
            }
        }
        found
    }

    /// 変わった行から、変わった関数と、その呼び出し元と呼び出し先までを調べる。
    /// 関数を 1 つ調べ終わるたびに、`on_progress` を (終わった数, 全体の数) で呼ぶ。
    pub async fn analyze_diff_from_changed<F>(
        &self,
        changed_files: &HashMap<String, ChangedLines>,
        root_path: &str,
        on_progress: F,
    ) -> Result<Vec<MethodInspection>, TasukiError>
    where
        F: Fn(usize, usize),
    {
        if changed_files.is_empty() {
            return Ok(vec![]);
        }

        self.resend_opened_documents();

        let mut all_methods: Vec<ChangedMethod> = Vec::new();
        let mut definitions: HashSet<Place> = HashSet::new();

        // 1. ファイルごとに関数の一覧を取り、変わった行を割り当てる
        for (file_path, changed_lines) in changed_files {
            let symbols = match self.document_symbols(file_path).await {
                Ok(syms) => syms,
                Err(_) => continue, // 一覧を取れないファイルは飛ばす
            };

            let arrow_functions = self.find_arrow_functions(file_path, changed_lines, &symbols).await;
            let methods =
                Self::match_lines_to_symbols(file_path, changed_lines, &symbols, &arrow_functions);
            all_methods.extend(methods);
            definitions.extend(collect_definitions(&symbols));
        }
        self.check_alive()?;

        // 渡されるファイルの順番は決まっていないので、毎回同じ並びにする
        all_methods.sort_by(|a, b| (&a.file_path, a.start_line).cmp(&(&b.file_path, b.start_line)));

        let total = all_methods.len();
        on_progress(0, total);

        // 2. 関数ごとに、コードと、呼び出し元と呼び出し先を取る
        let mut inspections: Vec<MethodInspection> = Vec::new();
        let mut tracer = trace::Tracer::new(self, root_path, &all_methods, definitions);

        for (i, method) in all_methods.iter().enumerate() {
            // 関数のコードをファイルから読む
            let definition_code = read_method_code(root_path, &method.file_path, method.start_line, method.end_line);

            // 行の先頭 (export など) を渡すと、TypeScript では何も返ってこないので、名前の位置を渡す
            let (name_line, name_character) = method.name_position;
            let callers = self
                .incoming_calls(&method.file_path, name_line, name_character)
                .await
                .unwrap_or_default();

            let callees = self
                .outgoing_calls(&method.file_path, name_line, name_character)
                .await
                .unwrap_or_default();

            let hover_info = self
                .hover(&method.file_path, name_line, name_character)
                .await
                .unwrap_or(None);

            let uses = tracer.uses_of(&method.file_path, method.use_position).await;
            let (used_indirectly_by, has_unchecked_users) = tracer.indirect_users(i, &uses).await;

            inspections.push(MethodInspection {
                name: method.name.clone(),
                file_path: method.file_path.clone(),
                start_line: method.start_line,
                end_line: method.end_line,
                changed_lines: method.changed_lines.clone(),
                change_type: method.change_type.clone(),
                definition_code,
                callers,
                callees,
                hover_info,
                used_by: find_changed_users(i, &uses, &all_methods),
                used_indirectly_by,
                has_unchecked_users,
            });

            on_progress(i + 1, total);
        }
        self.check_alive()?;

        Ok(inspections)
    }

    // ---- 内部で使う関数 ----

    /// 解析の途中でLSPサーバーが落ちていたら、失敗として返す。
    /// 1件ずつの失敗は飛ばしているので、確かめないと「変わった関数はない」という結果に見える。
    fn check_alive(&self) -> Result<(), TasukiError> {
        if self.is_alive() {
            Ok(())
        } else {
            let cmd = self.command;
            Err(TasukiError::Lsp(format!(
                "{cmd} stopped. Press Retry to start it again. \
                 If it keeps stopping, run {cmd} in a terminal to see why"
            )))
        }
    }

    fn send_notification(&self, method: &str, params: Value) {
        let msg = json!({
            "jsonrpc": "2.0",
            "method": method,
            "params": params,
        });

        if let Err(e) = self.write_message(&msg) {
            eprintln!("[LSP] Failed to send notification {method}: {e}");
        }
    }

    async fn send_request(&self, method: &str, params: Value) -> Result<Value, TasukiError> {
        let id = {
            let mut next = self.next_id.lock();
            let id = *next;
            *next += 1;
            id
        };

        let msg = json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        });

        let (tx, rx) = oneshot::channel();
        self.pending.lock().insert(id, tx);

        if let Err(e) = self.write_message(&msg) {
            // 書き込めなければ返事は来ないので、待つのをやめる
            self.pending.lock().remove(&id);
            return Err(e);
        }

        // 返事を読むスレッドが終わったあとに登録した問い合わせは、だれも片付けない
        if !self.is_alive() {
            self.pending.lock().remove(&id);
        }

        // 返事が来ないまま止まらないように、30 秒で打ち切る
        match tokio::time::timeout(std::time::Duration::from_secs(30), rx).await {
            Ok(Ok(val)) => {
                // LSPサーバーがエラーを返していないかを確かめる
                if let Some(error) = val.get("error") {
                    let code = error.get("code").and_then(Value::as_i64).unwrap_or_default();
                    let message = error
                        .get("message")
                        .and_then(Value::as_str)
                        .unwrap_or("Unknown LSP error");
                    return Err(TasukiError::Lsp(format!(
                        "LSP error on {method} (code={code}): {message}"
                    )));
                }
                Ok(val)
            }
            Ok(Err(_)) => {
                Err(TasukiError::Lsp(format!("LSP request {method} (id={id}) got no response")))
            }
            Err(_) => {
                self.pending.lock().remove(&id);
                Err(TasukiError::Lsp(format!("LSP request {method} (id={id}) timed out after 30s")))
            }
        }
    }

    fn write_message(&self, msg: &Value) -> Result<(), TasukiError> {
        let mut guard = self.writer.lock();
        if let Some(writer) = guard.as_mut() {
            let body = serde_json::to_string(msg)
                .map_err(|e| TasukiError::Lsp(format!("JSON serialize failed: {e}")))?;
            let header = format!("Content-Length: {}\r\n\r\n", body.len());

            writer
                .write_all(header.as_bytes())
                .and_then(|()| writer.write_all(body.as_bytes()))
                .and_then(|()| writer.flush())
                .map_err(|e| {
                    // 書き込めないなら、サーバーはもう落ちている
                    self.alive.store(false, Ordering::SeqCst);
                    TasukiError::Lsp(format!("LSP write failed: {e}"))
                })
        } else {
            Err(TasukiError::Lsp("No active LSP session".to_string()))
        }
    }

    async fn prepare_call_hierarchy(
        &self,
        file_path: &str,
        line: u32,
        character: u32,
    ) -> Result<Vec<Value>, TasukiError> {
        let uri = path_to_uri(file_path, &self.root_uri.lock());

        let params = json!({
            "textDocument": { "uri": uri },
            "position": { "line": line, "character": character }
        });

        let result = self
            .send_request("textDocument/prepareCallHierarchy", params)
            .await?;

        let items = result
            .get("result")
            .cloned()
            .unwrap_or(Value::Null);

        match items {
            Value::Array(arr) => Ok(arr),
            _ => Ok(vec![]),
        }
    }

    /// 前に渡したファイルのうち、中身が変わったものを渡し直す。
    /// LSPサーバーは、一度渡されたファイルを、ディスクから読み直さない。
    fn resend_opened_documents(&self) {
        let uris: Vec<String> = self.opened_files.lock().keys().cloned().collect();
        for uri in uris {
            self.send_document(&uri);
        }
    }

    /// ファイルの今の中身を、LSPサーバーに渡す。消えたファイルは空として渡す。
    /// 前に渡した中身と同じなら渡さない。渡すと、サーバーは変わっていないファイルも読み直す。
    fn send_document(&self, uri: &str) {
        let path = uri.strip_prefix("file://").unwrap_or(uri);
        let text = std::fs::read_to_string(path).unwrap_or_default();
        let version = {
            let mut opened = self.opened_files.lock();
            let sent = opened.entry(uri.to_string()).or_default();
            if sent.version > 0 && sent.text == text {
                return;
            }
            sent.version += 1;
            sent.text.clone_from(&text);
            sent.version
        };

        if version == 1 {
            self.send_notification(
                "textDocument/didOpen",
                json!({
                    "textDocument": {
                        "uri": uri,
                        "languageId": detect_language_id(path),
                        "version": version,
                        "text": text
                    }
                }),
            );
        } else {
            self.send_notification(
                "textDocument/didChange",
                json!({
                    "textDocument": { "uri": uri, "version": version },
                    "contentChanges": [{ "text": text }]
                }),
            );
        }
    }
}

// ---- 状態を持たない関数 ----

/// 起動できなかった理由を、次にすることが分かる文にする。
fn start_error(cmd: &str, e: &std::io::Error) -> TasukiError {
    TasukiError::Lsp(match e.kind() {
        std::io::ErrorKind::NotFound => {
            format!("{cmd} was not found. Install it, then press Retry")
        }
        _ => format!("Failed to start {cmd}: {e}"),
    })
}

fn detect_lsp_command(language_id: &str) -> Option<(&'static str, &'static [&'static str])> {
    match language_id {
        "typescript" | "javascript" | "typescriptreact" | "javascriptreact" => {
            Some(("typescript-language-server", &["--stdio"]))
        }
        "rust" => Some(("rust-analyzer", &[])),
        "python" => Some(("pyright-langserver", &["--stdio"])),
        "go" => Some(("gopls", &["serve"])),
        "php" => Some(("intelephense", &["--stdio"])),
        _ => None,
    }
}

fn detect_language_id(file_path: &str) -> &'static str {
    match file_path.rsplit('.').next() {
        Some("ts" | "mts" | "cts") => "typescript",
        Some("tsx") => "typescriptreact",
        Some("js" | "mjs" | "cjs") => "javascript",
        Some("jsx") => "javascriptreact",
        Some("rs") => "rust",
        Some("py") => "python",
        Some("go") => "go",
        Some("php") => "php",
        _ => "plaintext",
    }
}

fn path_to_uri(file_path: &str, root_uri: &str) -> String {
    if file_path.starts_with('/') {
        format!("file://{file_path}")
    } else {
        let root = root_uri.strip_prefix("file://").unwrap_or(root_uri);
        format!("file://{root}/{file_path}")
    }
}

/// LSPサーバーからのメッセージ (JSON-RPC) を 1 つ読む。
fn read_lsp_message(reader: &mut BufReader<impl std::io::Read>) -> Result<Option<Value>, TasukiError> {
    let mut content_length: usize = 0;

    // ヘッダーを読む
    loop {
        let mut header_line = String::new();
        let n = reader
            .read_line(&mut header_line)
            .map_err(|e| TasukiError::Lsp(format!("Failed to read LSP header: {e}")))?;
        if n == 0 {
            return Ok(None); // 出力が終わった
        }
        let trimmed = header_line.trim();
        if trimmed.is_empty() {
            break; // ヘッダーの終わり
        }
        if let Some(len_str) = trimmed.strip_prefix("Content-Length: ") {
            content_length = len_str
                .parse()
                .map_err(|e| TasukiError::Lsp(format!("Invalid Content-Length: {e}")))?;
        }
    }

    if content_length == 0 {
        return Err(TasukiError::Lsp("Missing Content-Length header".to_string()));
    }

    // 本文を読む
    let mut body = vec![0u8; content_length];
    std::io::Read::read_exact(reader, &mut body)
        .map_err(|e| TasukiError::Lsp(format!("Failed to read LSP body: {e}")))?;

    let msg: Value = serde_json::from_slice(&body)
        .map_err(|e| TasukiError::Lsp(format!("Invalid LSP JSON: {e}")))?;

    Ok(Some(msg))
}

/// documentSymbol の返事を、こちらの型に直す。
fn parse_document_symbols(value: &Value, file_path: &str) -> Vec<DocumentSymbol> {
    match value {
        Value::Array(arr) => arr.iter().filter_map(|v| parse_one_symbol(v, file_path)).collect(),
        _ => vec![],
    }
}

fn parse_one_symbol(value: &Value, file_path: &str) -> Option<DocumentSymbol> {
    let name = value.get("name")?.as_str()?.to_string();
    let kind_num = value.get("kind")?.as_u64()?;
    let kind = symbol_kind_to_string(kind_num);

    let range = value.get("range")?;
    let start = range.get("start")?;
    let end = range.get("end")?;
    let name_start = value.get("selectionRange").unwrap_or(range).get("start")?;

    let children_val = value.get("children").cloned().unwrap_or(Value::Null);
    let children = parse_document_symbols(&children_val, file_path);

    Some(DocumentSymbol {
        name,
        kind,
        file_path: file_path.to_string(),
        start_line: start.get("line")?.as_u64()? as u32,
        start_character: start.get("character")?.as_u64()? as u32,
        end_line: end.get("line")?.as_u64()? as u32,
        end_character: end.get("character")?.as_u64()? as u32,
        name_position: (
            name_start.get("line")?.as_u64()? as u32,
            name_start.get("character")?.as_u64()? as u32,
        ),
        children,
    })
}

fn symbol_kind_to_string(kind: u64) -> String {
    match kind {
        6 => "method".to_string(),
        12 => "function".to_string(),
        9 => "constructor".to_string(),
        5 => "class".to_string(),
        11 => "interface".to_string(),
        13 => "variable".to_string(),
        14 => "constant".to_string(),
        23 => "struct".to_string(),
        10 => "enum".to_string(),
        2 => "module".to_string(),
        _ => format!("kind_{kind}"),
    }
}

/// 名前の付いた関数を、入れ子の中まで集める。
fn collect_functions<'a>(
    symbols: &'a [DocumentSymbol],
    arrow_functions: &HashSet<(u32, u32)>,
) -> Vec<FunctionSymbol<'a>> {
    let mut result = Vec::new();
    for sym in symbols {
        let is_function = match sym.kind.as_str() {
            "function" | "method" | "constructor" => !is_anonymous_function(&sym.name),
            "constant" | "variable" => {
                arrow_functions.contains(&sym.name_position) || wraps_function(sym)
            }
            _ => false,
        };
        if is_function {
            result.push(FunctionSymbol { symbol: sym, use_position: sym.name_position });
        }
        let start = result.len();
        result.extend(collect_functions(&sym.children, arrow_functions));
        // `const Card = memo(function Card() {…})` の中の名前は、外からは見えない。使われるのは const のほう
        if matches!(sym.kind.as_str(), "constant" | "variable") {
            let same_name = |f: &&mut FunctionSymbol| f.symbol.name == sym.name;
            if let Some(inner) = result[start..].iter_mut().next().filter(same_name) {
                inner.use_position = sym.name_position;
            }
        }
    }
    result
}

/// typescript-language-server は、名前のない関数を「useEffect() callback」や「<function>」と呼ぶ。
fn is_anonymous_function(name: &str) -> bool {
    name.ends_with(" callback") || name.starts_with('<')
}

/// `const save = useCallback(() => …)` のように、関数を React の関数で包んだ const か。
fn wraps_function(sym: &DocumentSymbol) -> bool {
    const WRAPPERS: [&str; 3] = ["useCallback", "memo", "forwardRef"];
    sym.children.iter().any(|child| {
        child.name.strip_suffix("() callback").is_some_and(|callee| {
            WRAPPERS.contains(&callee.strip_prefix("React.").unwrap_or(callee))
        })
    })
}

/// 名前を決めている場所を、入れ子の中まで集める。ここを指す参照は、使っている所ではない。
/// typescript-language-server は、使っている所を聞かれると、同じ interface を持つほかのメソッドの定義も返す。
fn collect_definitions(symbols: &[DocumentSymbol]) -> Vec<Place> {
    let mut result = Vec::new();
    for sym in symbols {
        let (line, character) = sym.name_position;
        // `{ save }` のように名前だけを書いたプロパティは、save を使っている所でもある
        let name_only = (sym.start_line, sym.start_character) == sym.name_position
            && (sym.end_line, sym.end_character) == (line, character + sym.name.encode_utf16().count() as u32);
        if !name_only {
            result.push(Place { file_path: sym.file_path.clone(), line, character });
        }
        result.extend(collect_definitions(&sym.children));
    }
    result
}

/// 変わった行を含む const の、名前の位置を集める。
fn changed_constants(symbols: &[DocumentSymbol], changed_lines: &ChangedLines) -> Vec<(u32, u32)> {
    let mut result = Vec::new();
    for sym in symbols {
        let range = sym.start_line..=sym.end_line;
        let mut lines = changed_lines.added.iter().chain(&changed_lines.deleted);
        if !lines.any(|line| range.contains(line)) {
            continue;
        }
        if matches!(sym.kind.as_str(), "constant" | "variable") {
            result.push(sym.name_position);
        }
        result.extend(changed_constants(&sym.children, changed_lines));
    }
    result
}

/// その場所を含む、いちばん内側の変わった関数の番号。
fn innermost_method(place: &Place, methods: &[ChangedMethod]) -> Option<usize> {
    methods
        .iter()
        .enumerate()
        .filter(|(_, m)| m.file_path == place.file_path && (m.start_line..=m.end_line).contains(&place.line))
        .min_by_key(|(_, m)| m.end_line - m.start_line)
        .map(|(index, _)| index)
}

/// 使っている場所を、それを含むいちばん内側の変わった関数ごとにまとめる。
fn find_changed_users(
    target: usize,
    uses: &[Place],
    methods: &[ChangedMethod],
) -> Vec<ChangedUse> {
    let mut lines_by_method: BTreeMap<usize, BTreeSet<u32>> = BTreeMap::new();
    for place in uses {
        if let Some(index) = innermost_method(place, methods) {
            lines_by_method.entry(index).or_default().insert(place.line);
        }
    }
    // 自分の中で自分を使う (再帰) のは、つながりに数えない
    lines_by_method.remove(&target);
    lines_by_method
        .into_iter()
        .map(|(method_index, lines)| ChangedUse { method_index, lines: lines.into_iter().collect() })
        .collect()
}

/// `}, [save]);` のような、React の依存の一覧の行か。名前が出てくるだけで、使ってはいない。
fn is_dependency_list(line: &str) -> bool {
    line.trim_start().starts_with("}, [")
}

/// 使われている場所のうち、リポジトリの中のものを取り出す。
fn parse_references(value: &Value, root_path: &str) -> Vec<Place> {
    let locations = value.as_array().into_iter().flatten();
    locations
        .filter_map(|location| {
            let path = uri_to_path(location.get("uri")?.as_str()?);
            let start = location.get("range")?.get("start")?;
            Some(Place {
                file_path: path.strip_prefix(root_path)?.strip_prefix('/')?.to_string(),
                line: start.get("line")?.as_u64()? as u32,
                character: start.get("character")?.as_u64()? as u32,
            })
        })
        .collect()
}

/// incomingCalls の返事を、こちらの型に直す。
fn parse_incoming_calls(value: &Value) -> Vec<CallHierarchyCall> {
    match value {
        Value::Array(arr) => arr
            .iter()
            .filter_map(|v| {
                let mut call = parse_call_hierarchy_item(v.get("from")?)?;
                call.call_lines = parse_call_lines(v.get("fromRanges"));
                Some(call)
            })
            .collect(),
        _ => vec![],
    }
}

/// outgoingCalls の返事を、こちらの型に直す。
fn parse_outgoing_calls(value: &Value) -> Vec<CallHierarchyCall> {
    match value {
        Value::Array(arr) => arr
            .iter()
            .filter_map(|v| {
                let to = v.get("to")?;
                parse_call_hierarchy_item(to)
            })
            .collect(),
        _ => vec![],
    }
}

/// fromRanges から、呼んでいる行を小さい順に重複なしで取り出す。
fn parse_call_lines(from_ranges: Option<&Value>) -> Vec<u32> {
    let ranges = from_ranges.and_then(Value::as_array);
    let mut lines: Vec<u32> = ranges
        .into_iter()
        .flatten()
        .filter_map(|range| Some(range.get("start")?.get("line")?.as_u64()? as u32))
        .collect();
    lines.sort_unstable();
    lines.dedup();
    lines
}

fn parse_call_hierarchy_item(item: &Value) -> Option<CallHierarchyCall> {
    let name = item.get("name")?.as_str()?.to_string();
    let kind_num = item.get("kind")?.as_u64()?;
    let kind = symbol_kind_to_string(kind_num);

    let uri = item.get("uri")?.as_str()?;
    let file_path = uri_to_path(uri);

    // range は手前のコメントや export から始まることがあるので、名前の位置を使う
    let range = item.get("selectionRange").or_else(|| item.get("range"))?;
    let start = range.get("start")?;

    Some(CallHierarchyCall {
        name,
        kind,
        file_path,
        line: start.get("line")?.as_u64()? as u32,
        character: start.get("character")?.as_u64()? as u32,
        code_snippet: String::new(), // 今はどこでも使っておらず、いつも空
        call_lines: Vec::new(),
    })
}

/// URI をパスに戻す。LSPサーバーは `[id].tsx` を `%5Bid%5D.tsx` のように書いて返す。
fn uri_to_path(uri: &str) -> String {
    let encoded = uri.strip_prefix("file://").unwrap_or(uri);
    let mut bytes = Vec::with_capacity(encoded.len());
    let mut rest = encoded.as_bytes();
    while let Some((&first, tail)) = rest.split_first() {
        let hex = tail.get(..2).and_then(|h| std::str::from_utf8(h).ok());
        match hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
            Some(byte) if first == b'%' => {
                bytes.push(byte);
                rest = &tail[2..];
            }
            _ => {
                bytes.push(first);
                rest = tail;
            }
        }
    }
    String::from_utf8(bytes).unwrap_or_else(|_| encoded.to_string())
}

/// ファイルから、指定した行の範囲を読む。
fn read_method_code(root_path: &str, file_path: &str, start_line: u32, end_line: u32) -> String {
    use std::path::PathBuf;

    let root = PathBuf::from(root_path);
    let full_path = if file_path.starts_with('/') {
        PathBuf::from(file_path)
    } else {
        root.join(file_path)
    };

    // リポジトリの外を指すパスは読まない
    let canonical = match full_path.canonicalize() {
        Ok(p) => p,
        Err(_) => return String::new(),
    };
    let canonical_root = match root.canonicalize() {
        Ok(p) => p,
        Err(_) => return String::new(),
    };
    if !canonical.starts_with(&canonical_root) {
        return String::new();
    }

    let content = match std::fs::read_to_string(&canonical) {
        Ok(c) => c,
        Err(_) => return String::new(),
    };

    let lines: Vec<&str> = content.lines().collect();
    let start = start_line as usize;
    let end = (end_line as usize + 1).min(lines.len());

    if start >= lines.len() {
        return String::new();
    }

    lines[start..end].join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 名前の位置を (先頭の行, 6) にした記号を作る
    fn symbol(name: &str, kind: &str, start: u32, end: u32, children: Vec<DocumentSymbol>) -> DocumentSymbol {
        DocumentSymbol {
            name: name.to_string(),
            kind: kind.to_string(),
            file_path: "src/app.tsx".to_string(),
            start_line: start,
            start_character: 0,
            end_line: end,
            end_character: 1,
            name_position: (start, 6),
            children,
        }
    }

    /// 変わった関数を「名前 変わり方 行」の形で返す
    fn changed(
        symbols: &[DocumentSymbol],
        arrow_functions: &[(u32, u32)],
        added: &[u32],
        deleted: &[u32],
    ) -> Vec<String> {
        let lines = ChangedLines { added: added.to_vec(), deleted: deleted.to_vec() };
        let arrows = arrow_functions.iter().copied().collect();
        LspState::match_lines_to_symbols("src/app.tsx", &lines, symbols, &arrows)
            .iter()
            .map(|m| format!("{} {} {:?}", m.name, m.change_type, m.changed_lines))
            .collect()
    }

    /// LSPサーバーの代わりに `cat` を動かす。送った内容がそのまま返ってくる
    fn echo_server() -> (LspState, BufReader<std::process::ChildStdout>) {
        let mut child = Command::new("cat").stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        let reader = BufReader::new(child.stdout.take().unwrap());
        let state = LspState::new("cat", &[]);
        *state.writer.lock() = child.stdin.take();
        *state.child.lock() = Some(child);
        (state, reader)
    }

    /// LSPサーバーの代わりに、シェルのスクリプトを動かす
    fn fake_server(script: &str) -> LspState {
        fake_server_as("lsp-server", script)
    }

    fn fake_server_as(command: &'static str, script: &str) -> LspState {
        let child = Command::new("sh")
            .args(["-c", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let state = LspState::new(command, &[]);
        state.connect(child, "/repo").unwrap();
        state
    }

    /// 読み込みの状態を知らせる、シェルのコマンド
    fn send_status(quiescent: bool) -> String {
        let body = format!(r#"{{"method":"experimental/serverStatus","params":{{"quiescent":{quiescent}}}}}"#);
        format!("printf 'Content-Length: {}\\r\\n\\r\\n%s' '{body}'\n", body.len())
    }

    /// どのファイルにも関数 `a` (0〜3行目) と `b` (5〜8行目) があり、`b` が `a` を使っている、と答えるサーバー
    fn two_functions_server(command: &'static str, file_path: &str) -> LspState {
        let symbols = [function_symbol("a", 0, 3), function_symbol("b", 5, 8)].join(",");
        let used = format!("*textDocument/references*) result='[{}]' ;;", location(file_path, 6));
        answering_server(command, &symbols, &used)
    }

    /// `file_path` に、10行ずつの関数 `f0` (0〜8行目)、`f1` (10〜18行目)、… が並ぶ、と答えるサーバー。
    /// `uses` は (使っている行, 使われている関数の番号)。聞かれたら、関数の外にある 9 行目も一緒に答える
    pub(super) fn functions_server(command: &'static str, file_path: &str, uses: &[(u32, u32)]) -> LspState {
        let count = uses.iter().map(|(line, used)| (line / 10).max(*used) + 1).max().unwrap_or(1);
        let symbols: Vec<_> = (0..count).map(|i| function_symbol(&format!("f{i}"), i * 10, i * 10 + 8)).collect();
        let mut answers = String::new();
        for i in 0..count {
            let lines = uses.iter().filter(|(_, used)| *used == i).map(|(line, _)| *line);
            let places: Vec<_> = [9].into_iter().chain(lines).map(|line| location(file_path, line)).collect();
            let line = i * 10;
            answers += &format!("*textDocument/references*'\"line\":{line}'[,}}]*) result='[{}]' ;;\n", places.join(","));
        }
        answering_server(command, &symbols.join(","), &answers)
    }

    pub(super) fn function_symbol(name: &str, start: u32, end: u32) -> String {
        let range = json!({ "start": { "line": start, "character": 0 }, "end": { "line": end, "character": 1 } });
        json!({ "name": name, "kind": 12, "range": range }).to_string()
    }

    pub(super) fn location(file_path: &str, line: u32) -> String {
        let start = json!({ "line": line, "character": 0 });
        json!({ "uri": format!("file:///repo/{file_path}"), "range": { "start": start } }).to_string()
    }

    /// 関数の一覧と、使われている場所を聞かれたときだけ答えるサーバー。
    /// `references` には、シェルの case の形で答えを書く
    pub(super) fn answering_server(command: &'static str, symbols: &str, references: &str) -> LspState {
        let script = send_status(true) + r#"
            while read -r name length; do
                read -r blank
                body=$(dd bs=1 count="${length%?}" 2>/dev/null)
                case "$body" in
                    *textDocument/documentSymbol*) result='[SYMBOLS]' ;;
                    REFERENCES
                    *'"id":'*) result=null ;;
                    *) continue ;;
                esac
                id=${body#*'"id":'}
                reply="{\"jsonrpc\":\"2.0\",\"id\":${id%%,*},\"result\":$result}"
                printf 'Content-Length: %d\r\n\r\n%s' "${#reply}" "$reply"
            done"#;
        fake_server_as(command, &script.replace("SYMBOLS", symbols).replace("REFERENCES", references))
    }

    pub(super) fn servers(list: Vec<LspState>) -> LspServers {
        let servers = LspServers::default();
        servers.servers.lock().extend(list.into_iter().map(|server| (server.command, Arc::new(server))));
        servers
    }

    fn changed_in(file_paths: &[&str]) -> HashMap<String, ChangedLines> {
        let lines = ChangedLines { added: vec![1, 6], deleted: vec![] };
        file_paths.iter().map(|path| (path.to_string(), lines.clone())).collect()
    }

    /// `functions_server` の関数のうち、番号で指定したものが変わったことにする
    pub(super) fn changed_at(files: &[(&str, &[u32])]) -> HashMap<String, ChangedLines> {
        let lines = |functions: &[u32]| functions.iter().map(|i| i * 10 + 1).collect();
        let changed = |functions| ChangedLines { added: lines(functions), deleted: vec![] };
        files.iter().map(|(path, functions)| (path.to_string(), changed(functions))).collect()
    }

    /// 時間切れ (30秒) を待たずに終わることを確かめる
    pub(super) async fn soon<T>(work: impl std::future::Future<Output = T>) -> T {
        tokio::time::timeout(std::time::Duration::from_secs(10), work).await.expect("待たされた")
    }

    #[tokio::test]
    async fn サーバーが落ちたら_待っている問い合わせはすぐに失敗し_動いていない扱いになる() {
        let state = fake_server("read line; exit 1");
        assert!(state.is_alive());

        assert!(soon(state.send_request("textDocument/hover", json!({}))).await.is_err());

        assert!(!state.is_alive());
        assert!(state.pending.lock().is_empty());
    }

    #[test]
    fn 入っていないサーバーは_入れるように伝える() {
        let e = Command::new("tasuki-no-such-server").spawn().unwrap_err();
        assert!(start_error("rust-analyzer", &e).to_string().contains("rust-analyzer was not found. Install it"));
    }

    #[tokio::test]
    async fn 起動してすぐ落ちたら_落ちたことと_次にすることを伝える() {
        let state = fake_server("exit 1");
        let e = soon(state.initialize()).await.unwrap_err().to_string();
        assert!(e.contains("stopped. Press Retry"), "{e}");
    }

    #[test]
    fn 同じコマンドを使う言語は_1_つのサーバーを使う() {
        let servers = LspServers::default();
        let of = |path: &str| servers.for_file(path).unwrap();

        assert!(Arc::ptr_eq(&of("src/app.tsx"), &of("vite.config.mjs")));
        assert!(!Arc::ptr_eq(&of("src/app.tsx"), &of("src/main.rs")));
        assert!(servers.for_file("README.md").is_err());
    }

    #[tokio::test]
    async fn 読み込みが終わったと知らせが来るまで待つ() {
        let script = send_status(false) + "read line\n" + &send_status(true) + "exec sleep 60";
        let state = fake_server_as("rust-analyzer", &script);

        let e = state.wait_until_loaded(Duration::from_millis(300)).await.unwrap_err().to_string();
        assert!(e.contains("still loading the project. Press Retry"), "{e}");

        state.send_notification("next", json!({}));
        soon(state.wait_until_loaded(LOADING_TIMEOUT)).await.unwrap();
        state.stop();
    }

    #[tokio::test]
    async fn 読み込みの途中でサーバーが落ちたら_待つのをやめる() {
        let state = fake_server_as("rust-analyzer", "read line; exit 1");
        state.send_notification("next", json!({}));

        let e = soon(state.wait_until_loaded(LOADING_TIMEOUT)).await.unwrap_err().to_string();
        assert!(e.contains("rust-analyzer stopped"), "{e}");
    }

    #[tokio::test]
    async fn 読み込みの状態を知らせてこないサーバーは_待たない() {
        let state = fake_server_as("typescript-language-server", "exec sleep 60");
        soon(state.wait_until_loaded(LOADING_TIMEOUT)).await.unwrap();
        state.stop();
    }

    #[tokio::test]
    async fn 差分に出てきた言語を全部調べ_1_つの結果にまとめる() {
        let servers = servers(vec![
            two_functions_server("rust-analyzer", "src/main.rs"),
            two_functions_server("typescript-language-server", "src/app.ts"),
        ]);
        let progress = Arc::new(Mutex::new(vec![]));
        let seen = Arc::clone(&progress);

        let files = changed_in(&["src/app.ts", "src/main.rs", "README.md"]);
        let result = soon(servers.analyze_diff(files, "/repo", move |done, total| {
            seen.lock().push((done, total));
        }))
        .await;

        assert!(result.errors.is_empty(), "{:?}", result.errors);
        let methods: Vec<_> = result
            .methods
            .iter()
            .map(|m| (m.file_path.as_str(), m.name.as_str(), m.used_by.iter().map(|u| u.method_index).collect()))
            .collect();
        assert_eq!(
            methods,
            [
                ("src/main.rs", "a", vec![1]),
                ("src/main.rs", "b", vec![]),
                ("src/app.ts", "a", vec![3]),
                ("src/app.ts", "b", vec![]),
            ]
        );
        assert_eq!(progress.lock().last(), Some(&(4, 4)));
        servers.stop();
    }

    /// `src/app.ts` を調べ、使っている側を「使われている側 < 使っている側」で返す
    async fn direct_links(symbols: &str, references: &str) -> Vec<String> {
        let servers = servers(vec![answering_server("typescript-language-server", symbols, references)]);
        let result = soon(servers.analyze_diff(changed_in(&["src/app.ts"]), "/repo", |_, _| {})).await;
        servers.stop();
        let users = |m: &MethodInspection| -> Vec<_> {
            m.used_by.iter().map(|user| format!("{} < {}", m.name, result.methods[user.method_index].name)).collect()
        };
        result.methods.iter().flat_map(users).collect()
    }

    #[tokio::test]
    async fn 変わった関数の中にある_同じ名前のメソッドの定義は_使っている所に数えない() {
        // b の 7 行目に、変わっていない同じ名前のメソッド a の定義がある
        let mut b: Value = serde_json::from_str(&function_symbol("b", 5, 8)).unwrap();
        b["children"] = json!([serde_json::from_str::<Value>(&function_symbol("a", 7, 8)).unwrap()]);
        let symbols = format!("{},{b}", function_symbol("a", 0, 3));
        let answer = |line| format!("*textDocument/references*) result='[{}]' ;;", location("src/app.ts", line));

        assert!(direct_links(&symbols, &answer(7)).await.is_empty());
        assert_eq!(direct_links(&symbols, &answer(6)).await, ["a < b"]);
    }

    #[tokio::test]
    async fn memo_で包んだ関数も_使っている所が分かる() {
        // const a = memo(function a() {…}) の、中の名前 (15 文字目) では、何も返ってこない
        let inner = json!({ "start": { "line": 0, "character": 15 }, "end": { "line": 3, "character": 1 } });
        let mut a: Value = serde_json::from_str(&function_symbol("a", 0, 3)).unwrap();
        a["kind"] = json!(14);
        a["children"] = json!([{ "name": "a", "kind": 12, "range": inner }]);
        let symbols = format!("{a},{}", function_symbol("b", 5, 8));
        let references = format!(
            "*textDocument/references*'\"character\":15'*) result='[]' ;;
            *textDocument/references*) result='[{}]' ;;",
            location("src/app.ts", 6)
        );
        assert_eq!(direct_links(&symbols, &references).await, ["a < b"]);
    }

    #[tokio::test]
    async fn 片方のサーバーが落ちても_もう片方の結果を出す() {
        let servers = servers(vec![
            fake_server_as("rust-analyzer", &(send_status(true) + "read line; exit 1")),
            two_functions_server("typescript-language-server", "src/app.ts"),
        ]);

        let files = changed_in(&["src/app.ts", "src/main.rs"]);
        let result = soon(servers.analyze_diff(files, "/repo", |_, _| {})).await;

        assert_eq!(result.methods.len(), 2);
        assert_eq!(result.errors.len(), 1);
        assert!(result.errors[0].contains("rust-analyzer stopped"), "{:?}", result.errors);
        servers.stop();
    }

    #[tokio::test]
    async fn 最初のやり取りに失敗したサーバーは_止める() {
        let state = fake_server(
            r#"read line
            body='{"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"no"}}'
            printf 'Content-Length: %d\r\n\r\n%s' "${#body}" "$body"
            exec sleep 60"#,
        );

        assert!(soon(state.initialize()).await.is_err());

        assert!(!state.is_alive());
        assert!(state.child.lock().is_none());
    }

    #[tokio::test]
    async fn 解析の途中でサーバーが落ちたら_変わった関数がない結果にせず_失敗にする() {
        let state = fake_server("read line; exit 1");
        let lines = ChangedLines { added: vec![0], deleted: vec![] };
        let changed_files = HashMap::from([("src/app.tsx".to_string(), lines)]);

        let result = soon(state.analyze_diff_from_changed(&changed_files, "/repo", |_, _| {})).await;

        assert!(result.is_err());
    }

    #[tokio::test]
    async fn 呼び出し先として画面に渡したファイルを_覚えておく() {
        // 2 つの問い合わせに、順に返事をする。メッセージの終わりに改行がないので、
        // 次のメッセージの 1 行目までを読めば、次の問い合わせが来るまで待てる
        let state = fake_server(
            r#"reply() { printf 'Content-Length: %d\r\n\r\n%s' "${#1}" "$1"; }
            item='{"name":"push","kind":6,"uri":"file:///lib/vec.rs","range":{"start":{"line":1,"character":0}}}'
            read header
            reply '{"jsonrpc":"2.0","id":1,"result":['"$item"']}'
            read blank; read next
            reply '{"jsonrpc":"2.0","id":2,"result":[{"to":'"$item"'}]}'
            exec sleep 60"#,
        );
        assert!(!state.has_shown("/lib/vec.rs"));

        let calls = soon(state.outgoing_calls("src/main.rs", 0, 0)).await.unwrap();

        assert_eq!(calls[0].file_path, "/lib/vec.rs");
        assert!(state.has_shown("/lib/vec.rs"));
        assert!(!state.has_shown("/lib/string.rs"));
        state.stop();
    }

    #[test]
    fn 前に渡したファイルは_中身が変わったときだけ渡し直す() {
        let dir = tempfile::TempDir::new().unwrap();
        let path = dir.path().join("app.ts");
        let uri = format!("file://{}", path.display());
        let (state, mut sent) = echo_server();

        // 空のファイルも、最初の 1 回は渡す
        std::fs::write(&path, "").unwrap();
        state.send_document(&uri);
        let first = read_lsp_message(&mut sent).unwrap().unwrap();
        assert_eq!(first["method"], "textDocument/didOpen");
        assert_eq!(first["params"]["textDocument"]["text"], "");

        // 中身が同じなら、何も渡さない。次に届くのは、直したあとの中身になる
        state.resend_opened_documents();
        std::fs::write(&path, "直したあと").unwrap();
        state.resend_opened_documents();
        let second = read_lsp_message(&mut sent).unwrap().unwrap();
        assert_eq!(second["method"], "textDocument/didChange");
        assert_eq!(second["params"]["textDocument"]["version"], 2);
        assert_eq!(second["params"]["contentChanges"][0]["text"], "直したあと");

        std::fs::remove_file(&path).unwrap();
        state.resend_opened_documents();
        let third = read_lsp_message(&mut sent).unwrap().unwrap();
        assert_eq!(third["params"]["contentChanges"][0]["text"], "");
    }

    /// ```tsx
    /// function Panel() {                    // 0
    ///   const save = useCallback(() => {    // 2
    ///   });                                 // 5
    ///   useEffect(() => {                   // 7
    ///   });                                 // 9
    ///   const close = () => {               // 11
    ///   };                                  // 13
    /// }                                     // 20
    /// ```
    fn panel() -> Vec<DocumentSymbol> {
        vec![symbol("Panel", "function", 0, 20, vec![
            symbol("save", "constant", 2, 5, vec![symbol("useCallback() callback", "function", 2, 5, vec![])]),
            symbol("useEffect() callback", "function", 7, 9, vec![]),
            symbol("close", "constant", 11, 13, vec![]),
        ])]
    }

    #[test]
    fn 変わった行を_いちばん内側の名前付きの関数に割り当てる() {
        assert_eq!(
            changed(&panel(), &[(11, 6)], &[3, 8, 12, 15], &[]),
            ["Panel modified [8, 15]", "save modified [3]", "close modified [12]"]
        );
    }

    #[test]
    fn 関数が入っていない_const_は拾わない() {
        assert_eq!(changed(&panel(), &[], &[12], &[]), ["Panel modified [12]"]);
        // 結果を受け取るだけの const も関数ではない
        let names = vec![symbol("names", "constant", 0, 3, vec![symbol("list.map() callback", "function", 0, 3, vec![])])];
        assert!(changed(&names, &[], &[1], &[]).is_empty());
    }

    #[test]
    fn 全部の行が足された関数だけを_added_とする() {
        assert_eq!(changed(&panel(), &[], &[2, 3, 4, 5], &[]), ["save added [2, 3, 4, 5]"]);
        assert_eq!(changed(&panel(), &[], &[3], &[3]), ["save modified [3]"]);
    }

    #[test]
    fn 消えた行は_消えた場所を含む関数に割り当てる() {
        // 2行目のすぐ上で消えたので、save ではなく Panel の変更
        assert_eq!(changed(&panel(), &[], &[], &[2]), ["Panel modified [2]"]);
        // 閉じかっこのすぐ上で消えたので、save の変更
        assert_eq!(changed(&panel(), &[], &[], &[5]), ["save modified [5]"]);
        // 関数の外で消えたものは、どの関数の変更でもない
        assert!(changed(&panel(), &[], &[], &[0, 21]).is_empty());
    }

    #[test]
    fn 変わった行を含む_const_だけを_lsp_に聞く() {
        let lines = ChangedLines { added: vec![12], deleted: vec![3] };
        assert_eq!(changed_constants(&panel(), &lines), [(2, 6), (11, 6)]);
    }

    #[test]
    fn 関数の名前の位置を取り出す() {
        // 1行目がコメントで、2行目が「export function save() {」
        let response = json!([{
            "name": "save",
            "kind": 12,
            "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 9, "character": 1 } },
            "selectionRange": { "start": { "line": 1, "character": 16 }, "end": { "line": 1, "character": 20 } }
        }]);
        let symbols = parse_document_symbols(&response, "src/save.ts");
        assert_eq!(symbols[0].name_position, (1, 16));
    }

    #[test]
    fn 呼び出し元の_名前の位置と_呼んでいる行を取り出す() {
        let response = json!([{
            "from": {
                "name": "save",
                "kind": 12,
                "uri": "file:///repo/src/save.ts",
                "range": { "start": { "line": 3, "character": 0 }, "end": { "line": 20, "character": 1 } },
                "selectionRange": { "start": { "line": 5, "character": 16 }, "end": { "line": 5, "character": 20 } }
            },
            "fromRanges": [
                { "start": { "line": 12, "character": 4 }, "end": { "line": 12, "character": 9 } },
                { "start": { "line": 8, "character": 4 }, "end": { "line": 8, "character": 9 } },
                { "start": { "line": 8, "character": 20 }, "end": { "line": 8, "character": 25 } }
            ]
        }]);

        let calls = parse_incoming_calls(&response);
        assert_eq!(calls.len(), 1);
        assert_eq!((calls[0].line, calls[0].character), (5, 16));
        assert_eq!(calls[0].call_lines, vec![8, 12]);
    }

    fn method(file_path: &str, start_line: u32, end_line: u32) -> ChangedMethod {
        ChangedMethod {
            name: format!("{file_path}:{start_line}"),
            file_path: file_path.to_string(),
            start_line,
            end_line,
            name_position: (start_line, 6),
            use_position: (start_line, 6),
            changed_lines: vec![],
            change_type: "modified".to_string(),
        }
    }

    fn place(file_path: &str, line: u32, character: u32) -> Place {
        Place { file_path: file_path.to_string(), line, character }
    }

    #[test]
    fn 使っている場所を_いちばん内側の変わった関数ごとにまとめる() {
        let methods = [method("panel.tsx", 0, 50), method("panel.tsx", 10, 20), method("gate.ts", 0, 9)];
        let used = |line| place("panel.tsx", line, 8);
        let uses = [used(15), used(12), used(12), used(40), place("other.ts", 3, 8), place("gate.ts", 5, 8)];

        // other.ts の関数は変わっておらず、gate.ts の5行目は自分の中なので、どちらも出ない
        assert_eq!(
            find_changed_users(2, &uses, &methods),
            [
                ChangedUse { method_index: 0, lines: vec![40] },
                ChangedUse { method_index: 1, lines: vec![12, 15] },
            ]
        );
    }

    #[test]
    fn 名前を決めている場所を集める() {
        // const store = {
        //   save() {},
        //   close,      ← 外の close を使っている所でもある
        // };
        let mut close = symbol("close", "kind_7", 2, 2, vec![]);
        (close.start_character, close.end_character, close.name_position) = (2, 7, (2, 2));
        let store = symbol("store", "constant", 0, 3, vec![symbol("save", "method", 1, 1, vec![]), close]);
        assert_eq!(collect_definitions(&[store]), [place("src/app.tsx", 0, 6), place("src/app.tsx", 1, 6)]);
    }

    #[test]
    fn memo_で包んだ関数は_外の_const_の位置で_使われている場所を聞く() {
        let wrapped = |outer: &str| {
            let mut inner = symbol("Card", "function", 0, 9, vec![symbol("save", "function", 2, 4, vec![])]);
            inner.name_position = (0, 27);
            vec![symbol(outer, "constant", 0, 9, vec![inner])]
        };
        let positions = |symbols: Vec<DocumentSymbol>| -> Vec<_> {
            let functions = collect_functions(&symbols, &HashSet::new());
            functions.iter().map(|f| (f.symbol.name.clone(), f.symbol.name_position, f.use_position)).collect()
        };
        let save = ("save".to_string(), (2, 6), (2, 6));
        assert_eq!(positions(wrapped("Card")), [("Card".to_string(), (0, 27), (0, 6)), save.clone()]);
        // `const timer = setTimeout(function Card() {…})` の timer は、関数の別名ではない
        assert_eq!(positions(wrapped("timer")), [("Card".to_string(), (0, 27), (0, 27)), save]);
    }

    #[test]
    fn 依存の一覧の行を見分ける() {
        assert!(is_dependency_list("  }, [writeGate, notify]);"));
        assert!(!is_dependency_list("    writeGate(\"approved\");"));
    }

    #[test]
    fn 使われている場所を_リポジトリからのパスで取り出す() {
        let at = |uri: &str, line: u32| json!({ "uri": uri, "range": { "start": { "line": line, "character": 2 } } });
        let response = json!([
            at("file:///repo/src/%5Bid%5D/page.tsx", 7),
            at("file:///repo-old/src/app.ts", 1),
        ]);
        assert_eq!(parse_references(&response, "/repo"), [place("src/[id]/page.tsx", 7, 2)]);
    }

    #[test]
    fn 記号や日本語の入った_uri_をパスに戻す() {
        assert_eq!(uri_to_path("file:///repo/src/%5Bid%5D/%E7%94%BB%E9%9D%A2.tsx"), "/repo/src/[id]/画面.tsx");
        assert_eq!(uri_to_path("file:///repo/100%.ts"), "/repo/100%.ts");
    }

    #[test]
    fn クラスの中のメソッドを集める() {
        let class = vec![symbol("Store", "class", 0, 50, vec![
            symbol("constructor", "constructor", 2, 5, vec![]),
            symbol("save", "method", 7, 15, vec![]),
        ])];
        let names: Vec<_> = collect_functions(&class, &HashSet::new()).iter().map(|f| f.symbol.name.as_str()).collect();
        assert_eq!(names, ["constructor", "save"]);
    }
}
