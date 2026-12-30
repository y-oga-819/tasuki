//! 変わっていない関数を間にはさんで、変わった関数どうしがつながる所を探す

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use super::{
    changed_constants, collect_definitions, find_changed_users, innermost_method, ChangedLines, ChangedMethod,
    DocumentSymbol, FunctionBetween, IndirectUse, LspState, Place,
};

/// 間にはさむ関数の数の上限。
/// 実際の変更で試すと、3つに増やしてもつながりはほとんど増えず、調べる時間だけが延びた
const MAX_BETWEEN: usize = 2;
/// 変わった関数1つにつき、LSPサーバーに聞くことの数の上限。
/// あちこちで使われている関数で、解析が終わらなくなるのを防ぐ
const MAX_LOOKUPS: usize = 50;

/// 変わっていない関数
#[derive(Clone)]
struct Function {
    shown: FunctionBetween,
    use_position: (u32, u32),
}

/// LSPサーバーに聞くこと。同じことは、何度出てきても1回と数える
#[derive(PartialEq, Eq, Hash)]
enum Lookup {
    /// ファイルの中にある関数の一覧
    File(String),
    /// const に入っているのが関数か
    Constant(String, (u32, u32)),
    /// 関数が使われている場所
    Function(FunctionBetween),
}

/// 使われている場所を、呼び出し元の向きにたどる。
/// 別の変わった関数から同じ所をたどることが多いので、LSPサーバーの答えは取っておく
pub(super) struct Tracer<'a> {
    server: &'a LspState,
    root_path: &'a str,
    methods: &'a [ChangedMethod],
    /// 名前を決めている場所。調べたファイルの分だけある
    definitions: HashSet<Place>,
    symbols: HashMap<String, Vec<DocumentSymbol>>,
    functions: HashMap<Place, Option<Function>>,
    uses: HashMap<(String, (u32, u32)), Vec<Place>>,
}

impl<'a> Tracer<'a> {
    /// `definitions` は、変わったファイルの中で、名前を決めている場所
    pub(super) fn new(
        server: &'a LspState,
        root_path: &'a str,
        methods: &'a [ChangedMethod],
        definitions: HashSet<Place>,
    ) -> Self {
        let (symbols, functions, uses) = (HashMap::new(), HashMap::new(), HashMap::new());
        Self { server, root_path, methods, definitions, symbols, functions, uses }
    }

    /// 関数を使っている場所を集める。変わっていないファイルの分には、同じ名前のメソッドの定義が混ざることがある。
    pub(super) async fn uses_of(&mut self, file_path: &str, use_position: (u32, u32)) -> Vec<Place> {
        let key = (file_path.to_string(), use_position);
        if let Some(uses) = self.uses.get(&key) {
            return uses.clone();
        }
        let mut uses = self.server.uses(self.root_path, file_path, use_position).await;
        uses.retain(|place| !self.definitions.contains(place));
        self.uses.insert(key, uses.clone());
        uses
    }

    /// `target` を間接に使っている、変わった関数を集める。`uses` は `target` が使われている場所。
    /// 近いほうから順に調べるので、つながり方がいくつもあれば、間の関数がいちばん少ないものになる。
    /// 2つ目の値は、上限に届いて、途中で調べるのをやめたか。
    pub(super) async fn indirect_users(&mut self, target: usize, uses: &[Place]) -> (Vec<IndirectUse>, bool) {
        // 直接使っている関数は、もう線がある
        let direct = find_changed_users(target, uses, self.methods);
        let mut known: HashSet<usize> = direct.iter().map(|user| user.method_index).collect();
        known.insert(target);

        let mut found: BTreeMap<usize, Vec<FunctionBetween>> = BTreeMap::new();
        let mut lookups: HashSet<Lookup> = HashSet::new();
        let mut stopped = false;

        let mut queue = VecDeque::from([(uses.to_vec(), Vec::new())]);
        while let Some((places, between)) = queue.pop_front() {
            for place in places {
                if let Some(user) = innermost_method(&place, self.methods) {
                    if known.insert(user) {
                        found.insert(user, between.clone());
                    }
                    continue;
                }
                if between.len() == MAX_BETWEEN || self.is_checked(&place, &lookups) {
                    continue;
                }
                if lookups.len() >= MAX_LOOKUPS {
                    stopped = true;
                    continue;
                }
                let Some(Function { shown, use_position }) = self.function_using_at(&place, &mut lookups).await else {
                    continue; // import の行など、関数の外
                };
                if lookups.insert(Lookup::Function(shown.clone())) {
                    let next = self.uses_of(&shown.file_path, use_position).await;
                    queue.push_back((next, [vec![shown], between.clone()].concat()));
                }
            }
        }

        let users = found.into_iter().map(|(method_index, between)| IndirectUse { method_index, between }).collect();
        (users, stopped)
    }

    /// 調べても、新しい関数が見つからない場所か。
    fn is_checked(&self, place: &Place, lookups: &HashSet<Lookup>) -> bool {
        match self.functions.get(place) {
            Some(Some(function)) => lookups.contains(&Lookup::Function(function.shown.clone())),
            Some(None) => true,
            None => false,
        }
    }

    /// その場所で名前を使っている、いちばん内側の関数。
    async fn function_using_at(&mut self, place: &Place, lookups: &mut HashSet<Lookup>) -> Option<Function> {
        let path = &place.file_path;
        if !self.symbols.contains_key(path) {
            let symbols = self.server.document_symbols(path).await.unwrap_or_default();
            self.definitions.extend(collect_definitions(&symbols));
            self.symbols.insert(path.clone(), symbols);
        }
        let symbols = &self.symbols[path];
        let lines = ChangedLines { added: vec![place.line], deleted: vec![] };
        lookups.insert(Lookup::File(path.clone()));
        let constants = changed_constants(symbols, &lines);
        lookups.extend(constants.into_iter().map(|position| Lookup::Constant(path.clone(), position)));

        if let Some(function) = self.functions.get(place) {
            return function.clone();
        }
        let function = if self.definitions.contains(place) {
            None
        } else {
            let arrow_functions = self.server.find_arrow_functions(path, &lines, symbols).await;
            let innermost = LspState::match_lines_to_symbols(path, &lines, symbols, &arrow_functions).pop();
            innermost.map(|f| {
                let (line, character) = f.name_position;
                let shown = FunctionBetween { name: f.name, file_path: f.file_path, line, character };
                Function { shown, use_position: f.use_position }
            })
        };
        self.functions.insert(place.clone(), function.clone());
        function
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::super::tests::{
        answering_server, changed_at, function_symbol, functions_server, location, servers, soon,
    };
    use super::super::{DiffInspection, LspState};

    /// `app.rs` に並ぶ関数 `f0`, `f1`, … を調べ、間接のつながりを「使っている側 > 間 > 使われている側」で返す。
    /// `uses` は (使っている関数, 使われている関数)
    async fn links(changed: &[u32], uses: &[(u32, u32)]) -> Vec<String> {
        links_in(&inspect(vec![server("app.rs", uses)], &[("app.rs", changed)]).await)
    }

    fn server(file_path: &str, uses: &[(u32, u32)]) -> LspState {
        let command = if file_path.ends_with(".rs") { "rust-analyzer" } else { "typescript-language-server" };
        let lines: Vec<_> = uses.iter().map(|(user, used)| (user * 10 + 5, *used)).collect();
        functions_server(command, file_path, &lines)
    }

    async fn inspect(list: Vec<LspState>, changed: &[(&str, &[u32])]) -> DiffInspection {
        let servers = servers(list);
        let inspection = soon(servers.analyze_diff(changed_at(changed), "/repo", |_, _| {})).await;
        servers.stop();
        inspection
    }

    fn links_in(inspection: &DiffInspection) -> Vec<String> {
        let methods = &inspection.methods;
        let label = |i: usize| format!("{}:{}", methods[i].file_path, methods[i].name).replace("app.rs:", "");
        let mut links = Vec::new();
        for (used, method) in methods.iter().enumerate() {
            for user in &method.used_indirectly_by {
                let between = user.between.iter().map(|f| f.name.clone());
                let names = [label(user.method_index)].into_iter().chain(between).chain([label(used)]);
                links.push(names.collect::<Vec<_>>().join(" > "));
            }
        }
        links
    }

    #[tokio::test]
    async fn 変わっていない関数を2つまではさんで_つなぐ() {
        // f4 が f3 を、f3 が f2 を、f2 が f1 を、f1 が f0 を使っている
        let chain = [(1, 0), (2, 1), (3, 2), (4, 3)];
        assert_eq!(links(&[0, 2], &chain).await, ["f2 > f1 > f0"]);
        assert_eq!(links(&[0, 3], &chain).await, ["f3 > f2 > f1 > f0"]);
        assert!(links(&[0, 4], &chain).await.is_empty());
    }

    #[tokio::test]
    async fn 直接使っている組と_途中に変わった関数がある組は_つながない() {
        // f2 は、f0 を直接も、f1 をはさんでも使っている
        assert!(links(&[0, 2], &[(1, 0), (2, 1), (2, 0)]).await.is_empty());
        // f0 から f1、f1 から f2 の線がもうある
        assert!(links(&[0, 1, 2], &[(1, 0), (2, 1)]).await.is_empty());
    }

    #[tokio::test]
    async fn つながり方がいくつもあれば_間の関数が少ないほうを選ぶ() {
        // f0 を使っているのは f1 と f3。どちらが先に返ってきても、f3 だけをはさむほうを選ぶ
        for users in [[(1, 0), (3, 0)], [(3, 0), (1, 0)]] {
            let uses = [&users[..], &[(2, 1), (4, 2), (4, 3)]].concat();
            assert_eq!(links(&[0, 4], &uses).await, ["f4 > f3 > f0"]);
        }
    }

    #[tokio::test]
    async fn 同じ関数をはさむつながりが_いくつもあってもよい() {
        assert_eq!(links(&[0, 2, 3], &[(1, 0), (1, 3), (2, 1)]).await, ["f2 > f1 > f0", "f2 > f1 > f3"]);
    }

    #[tokio::test]
    async fn 輪になっていても止まる() {
        assert!(links(&[0], &[(1, 0), (2, 1), (1, 2), (0, 2)]).await.is_empty());
    }

    #[tokio::test]
    async fn 同じ名前のメソッドの定義からは_たどらない() {
        // f0 が使われている所を聞くと、f1 と f3 の名前の行も返ってくる。f2 は f1 を使っている
        let list = vec![functions_server("rust-analyzer", "app.rs", &[(10, 0), (30, 0), (25, 1), (35, 1)])];
        let inspection = inspect(list, &[("app.rs", &[0, 2, 3])]).await;
        assert!(links_in(&inspection).is_empty());
        assert!(inspection.methods.iter().all(|m| m.used_by.is_empty()));
    }

    #[tokio::test]
    async fn memo_で包んだ関数も_はさめる() {
        // f1 は const f1 = memo(function f1() {…}) の形で、中の名前 (15 文字目) では何も返ってこない
        let inner = json!({ "start": { "line": 10, "character": 15 }, "end": { "line": 18, "character": 1 } });
        let mut f1: Value = serde_json::from_str(&function_symbol("f1", 10, 18)).unwrap();
        f1["kind"] = json!(14);
        f1["children"] = json!([{ "name": "f1", "kind": 12, "range": inner }]);
        let symbols = [function_symbol("f0", 0, 8), f1.to_string(), function_symbol("f2", 20, 28)].join(",");
        let references = format!(
            "*textDocument/references*'\"character\":15'*) result='[]' ;;
            *textDocument/references*'\"line\":10'*) result='[{}]' ;;
            *textDocument/references*) result='[{}]' ;;",
            location("app.ts", 25),
            location("app.ts", 15)
        );
        let list = vec![answering_server("typescript-language-server", &symbols, &references)];
        let inspection = inspect(list, &[("app.ts", &[0, 2])]).await;
        assert_eq!(links_in(&inspection), ["app.ts:f2 > f1 > app.ts:f0"]);
    }

    #[tokio::test]
    async fn 言語が2つあっても_同じ言語の中の関数を指す() {
        let uses = [(1, 0), (2, 1)];
        let list = vec![server("app.rs", &uses), server("app.ts", &uses)];
        let inspection = inspect(list, &[("app.rs", &[0, 2]), ("app.ts", &[0, 2])]).await;
        assert_eq!(links_in(&inspection), ["f2 > f1 > f0", "app.ts:f2 > f1 > app.ts:f0"]);
    }

    #[tokio::test]
    async fn 使っている所が多すぎる関数は_途中でやめて_やめたことを伝える() {
        // f0 を使っている `count` 個の関数のうち、最後の1つを、変わった関数が使っている
        let inspect_used_by = async |count: u32| {
            let users = (1..=count).map(|user| (user, 0));
            let uses: Vec<_> = users.chain([(count + 1, count)]).collect();
            let inspection = inspect(vec![server("app.rs", &uses)], &[("app.rs", &[0, count + 1])]).await;
            (links_in(&inspection).len(), inspection.methods[0].has_unchecked_users)
        };
        // 1つのファイルと 49 個の関数で、上限の 50 になる
        assert_eq!(inspect_used_by(49).await, (1, false));
        assert_eq!(inspect_used_by(50).await, (0, true));
    }

    #[tokio::test]
    async fn 結果を受け取る_const_が多すぎるときも_途中でやめる() {
        // const v = f0(); が、f1 の中に `count` 個並ぶ
        let inspect_constants = async |count: u32| {
            let constants = (0..count).map(|i| {
                let mut constant: Value = serde_json::from_str(&function_symbol("v", 11 + i * 2, 12 + i * 2)).unwrap();
                constant["kind"] = json!(14);
                constant
            });
            let mut f1: Value = serde_json::from_str(&function_symbol("f1", 10, 1000)).unwrap();
            f1["children"] = constants.collect();
            let places: Vec<_> = (0..count).map(|i| location("app.ts", 12 + i * 2)).collect();
            let references = format!("*textDocument/references*) result='[{}]' ;;", places.join(","));
            let symbols = format!("{},{f1}", function_symbol("f0", 0, 8));
            let list = vec![answering_server("typescript-language-server", &symbols, &references)];
            inspect(list, &[("app.ts", &[0])]).await.methods[0].has_unchecked_users
        };
        // 1つのファイルと、1つの関数と、48 個の const で、上限の 50 になる
        assert!(!inspect_constants(48).await);
        assert!(inspect_constants(49).await);
    }
}
