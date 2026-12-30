# CLAUDE.md — Tasuki 開発ガイド

レビュー補助ツール: Claude Code と人間が襷を渡し合いながらゴールに向かう

## プロジェクト構成

- **フロントエンド**: React 19 + TypeScript + Vite 7 (port 1420)
- **デスクトップ**: Tauri v2 (`src-tauri/`)
- **状態管理**: Zustand 5 (`src/store/`)
- **Diff描画**: `@pierre/diffs` (Shadow DOM内でレンダリング)
- **Markdown**: react-markdown + remark-gfm + rehype
- **Mermaid**: beautiful-mermaid
- **シンタックスハイライト**: Shiki
- **ターミナル**: xterm.js 6 + portable-pty (Rust)
- **テスト**: Vitest (unit) + Playwright (e2e)

## コマンド

| 用途 | コマンド |
|------|---------|
| ユニットテスト | `npm test` |
| E2E テスト | `npm run test:e2e` |
| Lint | `npm run lint` |
| ビルド | `npm run build` |
| 開発サーバー | `npm run dev` |

## 実装後の自動チェック (CI / Claude Code で実行可能)

変更を push する前に必ず以下を通すこと:

1. `npm run lint` — ESLint
2. `npm test` — Vitest ユニットテスト
3. `npm run build` — TypeScript コンパイル + Vite ビルド

## 実装後の手動確認チェックリスト

以下は自動テストではカバーしきれない項目。`npm run dev` でアプリを起動し、実装内容に応じて該当する項目を確認すること。

### 1. diff表示 (対応E2E: ux1)

- [ ] アプリ起動後、左サイドバーの「Changed Files」にファイル一覧が表示される
- [ ] サイドバーのファイル名をクリックすると、そのファイルのdiffまでスクロールする
- [ ] ツールバーの「Split」ボタンを押すとside-by-side表示、「Unified」ボタンを押すと上下結合表示に切り替わる
- [ ] ツールバーの「Scroll / Wrap」ボタンで長い行の折り返し/横スクロールが切り替わる
- [ ] 省かれた行の帯(「67 unmodified lines」など)の矢印を押すと、その場で15行ずつ開く
- [ ] ファイル名のバーの「Full file」か `o` キーで、そのファイルの全文がダイアログで開き、一覧で見ていた変更が出る(対応E2E: ux8)
- [ ] 自動生成のファイル(`package-lock.json` など)と、名前だけを変えたファイルも、「Full file」で全文が開く
- [ ] ダイアログの中で行にコメントを付けられ、入力欄のEscapeでは入力欄だけが閉じる
- [ ] 変更から46行以上離れた行にコメントすると、一覧では「Full file · 1 hidden comment」のように件数が出る
- [ ] ダイアログの中でCmd/Ctrl+Fを押すと、変わっていない行も含めて、そのファイルの中を検索できる
- [ ] ダイアログの「Previous」「Next」か `N` / `n` で変更の間を移動でき、Escapeで閉じると、一覧は元の位置のまま
- [ ] ファイルヘッダー(ファイル名部分)をクリックすると、そのファイルのdiffが折りたたまれる
- [ ] 追加行が緑、削除行が赤、変更ファイル/新規ファイル/削除ファイル/リネームのアイコンが正しく表示される

### 2. 行コメント (対応E2E: ux2)

- [ ] diff内の行番号付近にマウスホバーすると「+」ボタンが表示される
- [ ] 「+」ボタンをクリックすると、その行の下にコメント入力フォーム(textarea)が開く
- [ ] 複数行を選択(ドラッグ)してから「+」ボタンを押すと、選択範囲がコメント対象になる(フォームに `L10-L15` のように範囲が表示される)
- [ ] テキストを入力して「Add Comment」ボタンまたは Cmd/Ctrl+Enter で送信すると、diff内にコメントが表示される
- [ ] 「Cancel」ボタンまたは Escape キーでフォームが閉じる
- [ ] 送信後、画面下部の Review Panel にもそのコメントが `ファイル名:L行番号` 付きで表示される

### 3. コメントのコピー (対応E2E: ux3)

- [ ] Review Panel 内のコメント横のコピーボタン(クリップボードアイコン)をクリックする
- [ ] クリップボードにコピーされた内容にファイルパス、行番号(`ファイル名:L12`)、コードスニペット、コメント本文が含まれる
- [ ] テキストエディタに貼り付けて、フォーマットが `ファイル名:L行番号 > コードスニペット コメント本文` の形式になっている

### 4. 全コメント一括コピー (対応E2E: ux4)

- [ ] コメントが0件のとき、Review Panel の「Copy All」ボタンが disabled(押せない状態)になっている
- [ ] コメントを1件以上追加すると「Copy All」ボタンが enabled になる
- [ ] 「Copy All」をクリックし、クリップボードの内容に `## Review Result:` ヘッダーと全コメントが含まれる

### 5. ドキュメント並列表示 (対応E2E: ux5)

- [ ] ツールバーの「Split」タブがデフォルトで選択状態になっている
- [ ] 画面が左右に分割され、左にdiff、右にMarkdownドキュメントが表示される
- [ ] サイドバーの「Documents」セクションからドキュメント名(例: `architecture.md`)をクリックすると、右ペインにその内容が表示される
- [ ] Markdownの見出し・リスト・コードブロックが正しくレンダリングされる
- [ ] Mermaidの図がある場合、SVGとして描画される(architecture.mdにサンプルあり)
- [ ] Mermaidの図にマウスホバーすると拡大ボタン(↔アイコン)が表示される
- [ ] 拡大ボタンをクリックするとフルスクリーンのズームモーダルが開く
- [ ] ズームモーダル内で +/- ボタンやマウスホイールで拡大縮小できる
- [ ] ズームモーダル内でドラッグでパン(移動)できる
- [ ] パーセンテージ表示をクリックするとズームがリセットされる
- [ ] Escapeキーまたは背景クリックでモーダルが閉じる
- [ ] 左右の境界線をドラッグして、ペインの幅を変更できる
- [ ] 大画面でも右ペインの幅が最大900pxに制限される（diffが主役になる）

### 5b. Viewerモード (対応E2E: ux6)

- [ ] ツールバーの「Viewer」タブをクリックすると3ペインレイアウト（サイドバー | Markdown | ターミナル）に切り替わる
- [ ] Viewerモードではdiff関連のツールバーコントロール（Split/Unified, Scroll/Wrap, 統計）が非表示になる
- [ ] サイドバーの「Changed Files」セクションが非表示になる
- [ ] サイドバーの「Documents」「Design Docs」セクションは表示される
- [ ] サイドバーの「Add Folder」ボタンが表示される
- [ ] ドキュメントをクリックすると左ペイン（メイン領域）にMarkdownが表示される
- [ ] 右ペイン（ターミナル）の幅が最大900pxに制限される（Markdownが主役になる）
- [ ] 左右の境界線をドラッグしてペインの幅を変更できる

### 5c. 外部フォルダ閲覧 (Tauri環境のみ)

- [ ] 「Add Folder」ボタンをクリックするとフォルダ選択ダイアログが開く
- [ ] フォルダを選択すると、サイドバーにそのフォルダ名のセクションが追加される
- [ ] 追加されたフォルダ内の `.md` ファイルがツリー表示される
- [ ] 外部フォルダのMarkdownファイルをクリックするとその内容がプレビューされる
- [ ] フォルダセクションの「✕」ボタンでフォルダを除去できる
- [ ] 複数のフォルダを追加でき、それぞれ独立したセクションになる

### 6. コメントの解決/Approve/Reject

- [ ] コメントの「Resolve」ボタンを押すと、そのコメントだけが「Resolved」の欄に移る
- [ ] 「Approve」ボタンを押すと、画面に出ているファイルに残っているコメントが「Resolved」の欄に移る
- [ ] まだ返事のないコメントの数が「Approve」ボタンの横に出る
- [ ] もう一度「Approve」ボタンを押すと、承認が取り消され、コメントが未解決に戻る
- [ ] 解決済みコメントの「↩」ボタンで解決を取り消せる
- [ ] コメントの「…」メニューからコメントを削除できる
- [ ] 承認したファイルにコメントすると、そのファイルの承認が外れる
- [ ] 「Reject」ボタンは未解決コメントがあっても押せる

### 7. その他のUI操作

- [ ] ツールバーの「Terminal」タブでターミナル画面に切り替わる(Tauri環境のみ)
- [ ] ターミナル画面では右側にドキュメントが並列表示される
- [ ] Cmd/Ctrl+F でdiff内検索バーが開く
- [ ] サイドバーの「Design Docs」セクションがあれば、設計ドキュメントを表示できる

### 8. Tauri環境固有 (npm run tauri dev)

- [ ] コピーボタンでクリップボードにコピーできる(Tauri clipboard API経由)
- [ ] ファイル変更を検知してdiffが自動更新される(ファイルウォッチャー)
- [ ] レビューセッションがアプリ再起動後も復元される(.git/tasuki/review.jsonに保存)

## PR に写真を貼る

画面が変わる PR では、変わった所の写真を、PR の説明の「スクリーンショット」の下に貼る。
撮る手順を `shots/<PR の番号>` というブランチに push すると、`screenshots.yml` が直す前と直したあとを撮って貼る。撮影用の PR は作らない。

1. main から `shots/123` を作り、`e2e/tests/shot.spec.ts` だけを足して push する

   ```ts
   import { test, waitForAppReady } from "../fixtures/setup";

   test("Inspector", async ({ page }) => {
     await page.setViewportSize({ width: 1500, height: 900 });
     await page.goto("/");
     await waitForAppReady(page);
     await page.getByRole("tab", { name: "Inspector" }).click();
     await page.screenshot({ path: `${process.env.SHOTS_DIR}/1_Inspector.png` });
   });
   ```

2. Screenshots の workflow が終わったら、写真を見て、見せたい所が写っているか確かめる。Claude の環境からは貼った写真を開けないので、Shoot の job のログから取り出す

   ```bash
   gh api repos/y-oga-819/tasuki/actions/jobs/<Shoot の job の ID>/logs | awk '$2 == "SHOT" { print $4 > ($3 ".b64") }'
   for f in *.b64; do base64 -d "$f" > "${f%.b64}"; done
   ```

- ファイル名は `<1〜9の番号>_<画面の名前>.png`。画面ごとに「直す前」「直したあと」の順に並ぶ。5画面(10枚)まで
- 同じ手順を両方の版で動かす。直す前にない画面は、直したあとだけが貼られる。画面ごとに `test` を分けておくと、ほかの画面の直す前は撮れる
- PR を直したあとに撮り直すときは、同じ workflow をもう一度動かす(Re-run all jobs)。写真だけが入れ替わる
- 撮る手順のブランチは、PR にもマージもしない
- Mac のアプリでしか出ない画面は、この方法では撮れない

## 注意事項

- Vitest は `environment: "node"` で動作する。ブラウザ API (`window`, `document` 等) を参照するコードにはガード (`typeof window !== "undefined"`) を入れること
- `src/store/index.ts` の `__zustandStore` 公開は DEV モード + ブラウザ環境のみ
- diff描画は `@pierre/diffs` が Shadow DOM 内で行う。Playwright からは CSS セレクタで pierce 可能だが、hover イベントは Shadow DOM に阻まれるため、E2E テストでは `openCommentForm()` でストア経由で操作する
- E2E テストは `localhost:1420` の開発サーバーに接続する。`reuseExistingServer: true` なので事前に `npm run dev` を起動しておくと速い
- Tauri 環境外（`npm run dev` のブラウザ開発時）では `tauri-api.ts` がモックデータを返す。新しいコマンドを追加した場合は `mockInvoke` にもケースを追加すること
- 指摘と判定は `.git/tasuki/review.json` に、承認した中身は `.git/tasuki/approvals.json` に書き込まれる
- 設計書は `~/.claude/designs/{repo-name}/` から読み取られる。パストラバーサル防止のバリデーションあり
- PR に人のコメントが付いたら、会話で答えるだけで済ませず、必ず PR の同じ場所に「**Claudeより**」で始めて返信する。「LGTM」だけのコメントには返信しなくてよい
