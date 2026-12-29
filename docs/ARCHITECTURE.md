# Tasuki の設計

Tasuki の作りのうち、コードを読むだけでは分かりにくい、決めたこと、その理由、全体の流れを書いています。
使い方は [README](../README.md) と[ユースケース集](USAGE_EXAMPLES.md)にあります。

コマンド、部品、型の一覧は書いていません。コードと食い違いやすいためです。一覧は、次のファイルを見ると分かります。

| 知りたいこと | 見るファイル |
|---|---|
| 画面から呼べる Rust のコマンド | `src-tauri/src/lib.rs` の `generate_handler!` |
| 画面が使う型 | `src/types/index.ts` |
| 画面の状態 | `src/store/` |
| 画面の部品 | `src/components/` |

## 全体の構成

Tauri のアプリです。画面は React、git とファイルとプロセスの扱いは Rust が受け持ちます。

```mermaid
graph LR
    subgraph app[Tasuki]
        UI[画面<br/>React] -->|コマンド| RS[Rust]
        RS -->|イベント| UI
    end
    CC[Claude Code] -->|git commit| HOOK[git の hook]
    HOOK -->|止めたら起動する| app
    HOOK <-->|読み書き| REC[(.git/tasuki/)]
    RS <-->|読み書き| REC
    RS -->|読む| REPO[(リポジトリ)]
    RS <--> LSP[LSPサーバー]
    RS <--> SH[シェル]
    RS -->|cmux で結果を送る| CC
```

画面から Rust を呼ぶ所は `src/utils/tauri-api.ts` に集めています。ブラウザで `npm run dev` を開いたときは、このファイルが見本のデータを返すので、画面だけを Rust なしで動かせます。E2E テストとデモも、この見本のデータを使います。

見本のデータは Rust を通りません。Rust が作る差分の誤りは画面のテストでは見つからないので、Rust のテスト(`src-tauri/tests/` など)で確かめます。

## コミットゲート

Tasuki の中心の機能です。承認していない変更を、Claude Code がコミットできないようにします。

### 決めたこと

- **承認は、ファイルの中身に付けます。** 記録するのは「パスと、中身のハッシュの組」です。コミットを分けても、ブランチを切り替えても、中身が同じなら承認は有効です。中身が変われば、その承認ではコミットできなくなります。
- **承認するのは、画面に出ていた中身です。** 差分を読んでいる間にファイルが変わることがあるので、押したときのファイルではなく、差分に付いていたハッシュ(`content_hash`)を記録します。
- **調べるのは、git がコミットを作る直前です。** Claude Code が打つコマンドの文字からは、何がコミットされるかを正しく決められません。git の `pre-commit` なら、実際に入る中身が分かります。リポジトリにもともとある hook が中身を整形したときは、整形したあとの中身を調べます。
- **hook を使うのは、Claude Code が動かす git だけです。** Claude Code の設定の環境変数で `core.hooksPath` を渡します。人がターミナルで実行した `git commit` は止まりません。
- **読めない記録は「承認していない」とみなします。** 壊れたときに、承認していない変更が通らないようにするためです。

ハッシュは、git が中身に付けるものと同じです。改行の変換などの設定も含めて hook と値をそろえるため、作業ツリーのファイルのハッシュは `git hash-object` で求めます。それ以外の git の読み取りには、`git2` を使います。

### 記録するファイル

すべて `.git/tasuki/` に置きます。worktree では、その worktree の git ディレクトリに分かれます。ブランチを切り替えても、コミットしていない変更と一緒に残ります。

| ファイル | 中身 | 書く側 |
|---|---|---|
| `review.json` | 指摘と返信、判定(`reviewing` / `approved` / `rejected`) | Tasuki、Claude Code、hook |
| `approvals.json` | パスごとの、最後に承認した中身のハッシュ | Tasuki |
| `approval-heads.json` | 承認したときに、HEAD にあった中身のハッシュ | Tasuki |
| `pending-commit.json` | 止めたコミットに入るはずだった中身(tree) | hook |
| `app.lock` | 同じ作業ツリーで、Tasuki を 1 つだけ開くための鍵 | Tasuki |

`approval-heads.json` は、「承認のあとに変わった所だけ」を出すために使います。承認したあとに HEAD の中身が変わったファイルは、承認した中身と比べるのをやめます。ほかの人の変更を取り込んだときに、それが自分の変更に見えてしまうためです。

### 流れ

```mermaid
sequenceDiagram
    participant C as Claude Code
    participant H as git の hook
    participant R as .git/tasuki/
    participant T as Tasuki
    participant U as 人

    C->>H: git commit
    H->>R: 承認の記録を読む
    alt 承認していない中身がある
        H->>R: 入るはずだった中身を残す
        H->>T: 起動する(開いていれば前に出る)
        H-->>C: 止めた理由とファイル名を返す
        T->>U: 入るはずだった変更を表示する
        U->>T: Approve か Reject
        T->>R: 承認と判定を書く
        T-->>C: cmux で結果を送る
        C->>H: もう一度 git commit
    end
    H-->>C: コミットできる
    H->>R: 解決した指摘、判定、止めたコミットの記録を消す
```

`git commit -a` やファイル名を付けたコミットでは、入る中身が一時的な index にしかなく、止めると消えます。hook が `git write-tree` で tree にして残すので、あとから Tasuki が表示できます。

### 指摘と判定が残る期間

- **指摘:** 解決してコミットするまで残ります。ファイルが変わっても消えません。
- **判定:** ファイルの中身が変わると、「まだ判定していない」に戻ります。
- **コミットしたとき:** 解決した指摘と判定が消えます。解決していない指摘は残ります。

指摘と判定は、変わってから 500ms 待って保存されます。Claude Code が `review.json` に返信を書くと、画面に読み込まれます。

## 差分

### 決めたこと

- **差分の行は、git の差分と同じにします。** 画面では計算し直さず、Rust が渡した hunk をそのまま描きます。
- **比べる相手は 2 通りです。** ふだんは HEAD と比べます。「まだ承認していない分だけ」にすると、承認したことのあるファイルは、承認した中身と比べます。
- **`.git/index` には書き込みません。** Claude Code が同じリポジトリで git を動かしていることがあるためです。承認した中身と比べるときの index は、メモリの中だけに作ります。
- **自動生成のファイルと 1MB を超えるファイルは、全文を持ちません。** 差分の行だけを表示します。

### 描く量を減らす工夫

差分は `@pierre/diffs` が Shadow DOM の中に描きます。大きな差分でも重くならないように、2 段階で減らしています。

1. **ファイル:** 先頭の数個のほかは、画面に近づいたときに描きます(`DiffPane.tsx`)。
2. **行:** 描いたファイルの中でも、画面の近くの行だけを DOM に置きます(`diff-virtualizer.ts`)。

画面から離れた行は DOM にありません。そのため、差分の中の検索は DOM ではなく差分のデータを調べ、見つけた行の位置は Pierre に計算させます。

### ファイルが変わったとき

`watcher.rs` がファイルの変更を見張り、画面に知らせます。`.gitignore` で無視しているファイルのように、差分に出ない変更は知らせません。

| 変わったもの | 画面の動き |
|---|---|
| HEAD(コミット、ブランチの切り替え) | すぐに差分を取り直す |
| 作業ツリー | 更新を促すバナーを出す。ウィンドウに戻ったときは自動で取り直す |
| `git add` と、止めたコミットの記録 | 次のコミットに入る中身を調べ直す。コミットが止まったときは、その変更の表示に切り替える |
| `review.json` | 指摘と判定を読み直す |

作業ツリーが変わってもすぐに取り直さないのは、読んでいる途中の差分が、Claude Code の作業中に何度も入れ替わらないようにするためです。取り直す間も今の差分を残すので、書きかけのコメントとスクロールの位置は消えません。

## 画面

表示のしかたは 3 つあります。

- **Diff:** 差分だけを表示します。
- **Split:** 左に差分、右に Docs / Terminal / Review / Inspector のどれかを表示します。
- **Viewer:** 左に文書、右にターミナルを表示します。

状態は Zustand のストアに、役割ごとに分けて持ちます。コメントの入力欄の状態(`editorStore`)を使う部品は、使う値だけを購読します。1 文字打つたびに、差分の全体が描き直されるのを防ぐためです。

右側のタブは、表示しているものだけを描きます。ターミナルはタブを切り替えても中身を失わないように、React の外にある `TerminalManager` が 1 つだけ持ちます。タブやレイアウトが変わると、同じ DOM の要素を新しい場所に移します。

## 文書

リポジトリの中のほかに、`~/.claude/designs/` の設計書、`~/.claude/reviews/` のレビュー文書、画面で追加したフォルダの文書を読みます。

- **Markdown:** 文章を見せる HTML の要素だけを表示します。
- **HTML:** 文書のスクリプトも動くので、Tasuki の画面から切り離した枠(sandbox を付けた iframe)の中に表示します。

Tasuki の画面で動かせるスクリプトは、CSP で Tasuki 自身のものだけにしています。文書や差分にスクリプトが紛れていても、画面の中では動かず、ファイルを読む命令などを呼べません。許すものは `vite.config.ts` に書いてあります。何かを止めると、Docs の右上に印が出ます。

## ターミナル

シェルは Rust が `portable-pty` で動かし、画面は xterm.js で描きます。シェルは、ターミナルを初めて表示したときに起動します。シェルが終わったら、Enter で新しいシェルを始められます。

シェルの出力は、文字の途中で切れて届くことがあります。Rust が途中の分を取っておき、次に届いた分とつなげてから画面に送ります。

## Inspector

差分の中の変わった関数を集め、呼び出し元と呼び出し先をLSPサーバーに聞きます。

- **言語ごとに 1 つずつ動かします。** 差分に Rust と TypeScript があれば、両方のサーバーに聞きます。差分からなくなった言語のサーバーも、すぐに使い直せるように動かしたままにします。
- **1 つの言語で失敗しても、ほかの言語の結果は表示します。** サーバーが入っていない言語は、エラーとして並べます。
- **`rust-analyzer` は、プロジェクトの読み込みが終わるのを待ちます。** 途中で聞くと、呼び出し元が 0 件と返ってくるためです。60 秒たっても終わらなければ、エラーにします。
- **ファイルが変わったら、中身を渡し直します。** LSPサーバーは、一度渡したファイルをディスクから読み直しません。
- **落ちたら、失敗として表示します。** 落ちたまま続けると、「変わった関数はない」という結果に見えてしまうためです。画面の「Retry」で起動し直せます。

<<<<<<< HEAD
解析には時間がかかるので、関数を 1 つ調べ終わるたびに、進み具合を画面に知らせます。
=======
### 表示モード

アプリは 2 つの表示モードを持つ：

| モード | 説明 | ユースケース |
|--------|------|-------------|
| `diff` | 差分ビューアのみ全画面表示 | コード変更のレビューに集中 |
| `split` | 左ペイン(Diff) + 右ペイン(Docs/Terminal/Review切替)（デフォルト） | 設計書を参照しながらレビュー、ターミナルでClaude Codeを開いてdiffを見ながら調査、レビューコメント一覧の確認 |

Split モードでは右ペインの内容を `Docs` / `Terminal` / `Review` タブで切り替える（`leftPaneMode` で管理）。

差分ビューアは `split`（左右分割）と `unified`（統合表示）の 2 レイアウトに対応（Pierre の `diffStyle` と同一命名）。

### 状態管理 (`store/index.ts`)

Zustand による単一ストアで全アプリ状態を管理する。

```
TasukiState
├── 表示設定
│   ├── displayMode: "diff" | "split"
│   ├── leftPaneMode: "docs" | "terminal" | "review"
│   ├── diffLayout: "split" | "unified"
│   ├── diffOverflow: "scroll" | "wrap"           # 長い行の折り返し/横スクロール
│   ├── tocOpen: boolean                           # 目次パネルの開閉
│   └── markdownViewMode: "preview" | "raw"        # Markdown 表示モード
│
├── 差分データ
│   ├── diffResult: DiffResult | null
│   └── diffSource: DiffSource（取得対象の指定）
│
├── ファイル選択
│   ├── selectedFile: string | null      # 選択中の差分ファイル
│   ├── selectedDoc: string | null       # 選択中のドキュメント
│   ├── docFiles: string[]               # ドキュメント一覧
│   ├── docContent: string | null        # ドキュメント内容
│   ├── collapsedFiles: Set<string>      # 折りたたみ中のファイル
│   ├── designDocs: string[]             # 設計書一覧（~/.claude/designs/）
│   └── docSource: "repo" | "design"     # ドキュメントソースの切替
│
├── Pierre diff 状態
│   ├── selectedLineRange: SelectedLineRange | null  # Pierre の行選択状態
│   ├── selectedLineFile: string | null              # 選択中のファイル
│   └── commentFormTarget: CommentFormTarget | null  # コメントフォーム対象
│
├── レビューコメント
│   ├── comments: ReviewComment[]        # コード行コメント
│   ├── docComments: DocComment[]        # ドキュメントセクションコメント
│   └── verdict: "approve" | "request_changes" | null
│
├── コミットゲート
│   └── gateStatus: "none" | "approved" | "rejected" | "invalidated"
│
├── レビュー永続化
│   └── reviewRestoreMode: "full" | "checklist" | "none"
│
└── ステータス
    ├── isLoading: boolean
    ├── error: string | null
    ├── repoPath: string
    └── repoInfo: RepoInfo | null        # リポジトリ名・ブランチ名
```

### カスタム Hooks

| Hook | 役割 |
|------|------|
| `useDiff` | `diffSource` の変更を監視し、対応する API を呼んで差分データを取得・ストアに保存 |
| `useFileWatcher` | Tauri の `files-changed` イベントをリッスンし、コールバックを実行 |
| `useReviewPersistence` | HEAD SHA + diff ハッシュに基づくレビューセッションの保存・復元。500ms デバウンスの自動保存 |

### Tauri API ブリッジ (`utils/tauri-api.ts`)

フロントエンドからバックエンドへの全呼び出しをこのモジュールに集約。`__TAURI__` グローバルの有無で Tauri 環境かどうかを判定し、非 Tauri 環境ではモックデータを返すフォールバックを提供する（ブラウザ単体での開発に対応）。

### イベントバス (`utils/tauri-events.ts`)

Tauri 環境とブラウザ環境で統一的なイベントバスを提供する。Tauri では `@tauri-apps/api/event` をラップし、ブラウザでは `EventTarget` ベースの実装を使用する。ファイル変更通知やターミナル出力などのイベント伝達に使用。

### ファイルアイコン (`utils/file-icons.tsx`)

ファイルの変更ステータス（added / deleted / modified / renamed）に応じた SVG アイコンを返すユーティリティ。FileSidebar で使用。

### レビュー出力フォーマット (`utils/format-review.ts`)

「Copy All」ボタン押下時に、全コメントを構造化テキストに変換する。

出力例：
```
## Review Result: Request Changes

### src/components/DiffViewer.tsx
- L42-L45
  > const handleClick = () => {
  >   setSelected(true);
  > };
  この処理はメモ化した方がよいのでは？

### docs/design.md
- アーキテクチャ: バックエンドの説明を追加してほしい

### Summary
Please address the above comments and request re-review.
```

## 5. データモデル

### 差分データ

Rust 側と TypeScript 側で同一構造の型を定義し、Tauri IPC の JSON シリアライズで透過的に変換される。

```
DiffResult
├── stats: DiffStats
│   ├── files_changed: number
│   ├── additions: number
│   └── deletions: number
└── files: FileDiff[]
    ├── file: DiffFile
    │   ├── path: string
    │   ├── old_path: string | null      # リネーム時のみ
    │   ├── status: "added" | "deleted" | "modified" | "renamed" | ...
    │   ├── additions: number
    │   ├── deletions: number
    │   ├── is_binary: boolean
    │   └── is_generated: boolean        # lock ファイル等
    ├── hunks: DiffHunk[]
    │   ├── header: string               # @@ -10,5 +12,8 @@
    │   ├── old_start / old_lines: number
    │   ├── new_start / new_lines: number
    │   └── lines: DiffLine[]
    │       ├── origin: "+" | "-" | " "
    │       ├── old_lineno / new_lineno: number | null
    │       └── content: string
    ├── old_content: string | null       # 変更前の全ファイル内容
    └── new_content: string | null       # 変更後の全ファイル内容
```

### レビューコメント

```
ReviewComment                          DocComment
├── id: string (UUID)                  ├── id: string (UUID)
├── file_path: string                  ├── file_path: string
├── line_start: number                 ├── section: string
├── start_side: 変更前か変更後か       ├── body: string
├── line_end: number                   ├── type: comment | suggestion | ...
├── end_side: 変更前か変更後か         ├── created_at: number
├── code_snippet: string               ├── author: "human" | "claude"
├── body: string                       ├── resolved: boolean
├── type: comment | suggestion | ...   ├── resolved_at: number | null
├── created_at: number                 └── resolution_memo: string | null
├── parent_id: string | null
├── author: "human" | "claude"
├── resolved: boolean
├── resolved_at: number | null
└── resolution_memo: string | null
```

### コミットゲート

```
CommitGateData
├── version: number                  # スキーマバージョン（現在: 3）
├── status: "reviewing" | "approved" | "rejected"
├── timestamp: string                # RFC 3339
├── threads: [...]                   # コードへの指摘と返信
└── doc_threads: [...]               # ドキュメントへの指摘
```

ゲートファイルの保存先: `.git/tasuki/review.json`（worktree では、その worktree の git ディレクトリの中）

指摘と判定は、変わるたびに保存されます。ファイルの中身が変わると、`status` だけが `reviewing`（まだ判定していない）に戻ります。コミットできると、`post-commit` の hook と画面が、解決した指摘と判定を消します。まだ解決していない指摘は残ります。

### 止めたコミット

コミットを止めた hook は、入るはずだった中身を `.git/tasuki/pending-commit.json` に残して、`tasuki` を起動します。`git commit -a` やファイル名を付けたコミットでは、入る中身が一時的な index にしかないため、`git write-tree` で tree にしています。コミットできると消えます。記録がなければ、画面の Staged は今の stage を出します。

```
{"head": "止めたときの HEAD", "tree": "入るはずだった中身の tree"}
```

アプリは作業ツリーごとに 1 つだけ開きます（`.git/tasuki/app.lock`）。すでに開いていれば、記録が書かれたことに `watcher.rs` が気づき、ウィンドウを前に出します。

### その他の型

| 型 | 説明 |
|----|------|
| `DiffSource` | 差分取得元の指定（pending / uncommitted）。pending と uncommitted には `unapproved` を重ねられる |
| `DisplayMode` | 表示モード（diff / split） |
| `LeftPaneMode` | 右ペイン内容（docs / terminal / review） |
| `DiffLayout` | diff レイアウト（split / unified） |
| `ReviewVerdict` | レビュー判定（approve / request_changes / null） |
| `ReviewRestoreMode` | 復元モード（full: 完全復元 / checklist: チェックリスト / none） |
| `RepoInfo` | リポジトリ情報（repo_name, branch_name, is_worktree） |
| `GateStatus` | ゲート状態（none / approved / rejected / invalidated） |
| `CommitInfo` | コミット情報（id, short_id, message, author, time） |

## 6. データフロー

### 起動シーケンス

```
1. main.rs → lib::run()
2. Tauri Builder 初期化
   - プラグイン登録（clipboard, shell, dialog）
   - AppState（repo_path + watcher_handle）を Managed State に
   - PtyState を Managed State に
   - コマンドハンドラ登録
3. WebView 起動 → React アプリロード
4. App.tsx の useEffect:
   a. getRepoInfo() → repoInfo 設定（リポジトリ名、ブランチ名）
   b. getRepoPath() → repoPath 設定
   c. listDocs() → docFiles 設定、最初のドキュメントを選択
   d. listDesignDocs() → designDocs 設定
5. useDiff hook: diffSource に基づいて差分を取得
6. useFileWatcher: start_watching() でファイル監視開始
7. useReviewPersistence: HEAD SHA + diff ハッシュでセッション復元を試行
```

### レビューフロー

```
1. ユーザーがファイルを選択（FileSidebar）
   → setSelectedFile() → MainContent が対象ファイルの差分を描画

2. ユーザーが行番号をクリック/範囲選択（DiffViewer）
   → コメント入力フォーム表示

3. コメント投稿
   → addComment() → store に追加
   → ReviewPanel に反映、FileSidebar のバッジ更新

4. 判定ボタン押下（Approve / Request Changes）
   → setVerdict()

5. 「Copy All」ボタン押下
   → formatReviewPrompt() で構造化テキスト生成
   → copyToClipboard() でクリップボードにコピー
   → Claude Code にペーストしてフィードバック完了
```

### ファイル変更検知フロー

```
1. watcher.rs: ファイル変更を検知（500ms デバウンス）
2. 差分に出ない変更（.gitignore で無視しているファイルなど）を除く
3. Tauri emit("files-changed", paths)
4. useFileWatcher hook がイベントを受信
5. useDiff の refetch() を呼び出し
6. 最新の差分データで UI を更新
```

## 7. ディレクトリ構造

```
tasuki/
├── docs/                          # ドキュメント
│   ├── ARCHITECTURE.md            # 本ドキュメント
│   ├── USAGE_EXAMPLES.md          # ユースケースサンプル集
│   ├── FRONTEND_RENDERING_FLOW.md # フロントエンド描画フロー詳細
│   └── REVIEW_PERSISTENCE_DESIGN.md      # レビュー永続化設計書
│
├── src/                           # フロントエンド（React + TypeScript）
│   ├── main.tsx                   # React エントリーポイント
│   ├── App.tsx                    # ルートコンポーネント
│   ├── components/
│   │   ├── Toolbar.tsx            # ヘッダーバー
│   │   ├── FileSidebar.tsx        # ファイル一覧サイドバー
│   │   ├── MainContent.tsx        # メインコンテンツ切替
│   │   ├── DiffViewer.tsx         # 差分表示
│   │   ├── DiffSearchBar.tsx      # diff 内検索バー
│   │   ├── MarkdownViewer.tsx     # Markdown 表示（TOC + Mermaid）
│   │   ├── ReviewPanel.tsx        # レビューコメント管理
│   │   ├── ResizablePane.tsx      # リサイズ可能な分割ペイン
│   │   ├── Terminal.tsx           # xterm.js ターミナルエミュレータ
│   │   └── ErrorBoundary.tsx      # エラーバウンダリ
│   ├── hooks/
│   │   ├── useDiff.ts             # 差分データ取得 hook
│   │   ├── useFileWatcher.ts      # ファイル変更監視 hook
│   │   └── useReviewPersistence.ts # レビュー永続化 hook
│   ├── store/
│   │   └── index.ts               # Zustand ストア
│   ├── types/
│   │   └── index.ts               # TypeScript 型定義
│   ├── utils/
│   │   ├── tauri-api.ts           # Tauri バックエンド API ブリッジ
│   │   ├── tauri-events.ts        # イベントバス（Tauri / ブラウザ統一）
│   │   ├── format-review.ts       # レビュー出力フォーマッタ
│   │   ├── diff-utils.ts          # 差分ユーティリティ
│   │   └── file-icons.tsx         # ファイル変更ステータスアイコン
│   ├── styles/
│   │   └── index.css              # グローバルスタイル
│   ├── __fixtures__/              # テスト用モックデータ
│   │   ├── mock-diff-data.ts
│   │   ├── mock-doc-data.ts
│   │   └── mock-repo-data.ts
│   └── __tests__/                 # ユニットテスト（Vitest）
│       ├── format-review.test.ts
│       └── store.test.ts
│
├── e2e/                           # E2E テスト（Playwright）
│   ├── playwright.config.ts
│   ├── fixtures/                  # E2E 用フィクスチャ
│   └── tests/
│       ├── ux1-diff-review.spec.ts
│       ├── ux2-line-comment.spec.ts
│       ├── ux3-copy-comment.spec.ts
│       ├── ux4-copy-all.spec.ts
│       └── ux5-docs-alongside.spec.ts
│
├── src-tauri/                     # バックエンド（Rust）
│   ├── Cargo.toml                 # Rust 依存関係
│   ├── build.rs                   # ビルドスクリプト
│   ├── tauri.conf.json            # Tauri 設定
│   ├── src/
│   │   ├── main.rs                # エントリーポイント
│   │   ├── lib.rs                 # CLI パース + アプリ初期化
│   │   ├── commands.rs            # Tauri コマンドハンドラ
│   │   ├── git.rs                 # Git 操作
│   │   ├── watcher.rs             # ファイル監視
│   │   ├── pty.rs                 # PTY（疑似端末）管理
│   │   └── error.rs               # エラー型
│   ├── tests/
│   │   └── git_integration.rs     # Git 統合テスト
│   └── capabilities/              # Tauri セキュリティ権限
│
├── index.html                     # HTML エントリーポイント
├── package.json                   # npm 依存関係
├── vite.config.ts                 # Vite 設定（Vitest 設定含む）
├── tsconfig.json                  # TypeScript 設定
└── eslint.config.js               # ESLint 設定
```
>>>>>>> origin/main
