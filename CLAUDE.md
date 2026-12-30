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

## 手で確かめる項目

画面の動きを変えたら、[docs/MANUAL_CHECKS.md](docs/MANUAL_CHECKS.md) の当てはまる項目を確かめる。動きが変わった項目は、そこも直す。

## コードと PR の書き方

- コードのコメント、テスト名、コミットは日本語で書く
- 1本の PR に、レビューする人の判断は1つにする。処理と画面は、別の PR に分ける。つながっているなら、GitHub の Stacked PR で積む(下の「PR を積む」)
- 機械的な変更(名前の変更、削除、整形など)は、中身の変更と混ざると見づらいときに、別の PR にする。行数の制限はない。数行なら、同じ PR でコミットを分ける
  - その PR で書いたコードの名前や整形は、別の PR にせず、その PR の中で直す
  - 今あるコードを先にきれいにすると改修が見やすくなるなら、きれいにする PR を先に出し、その上に改修を積む。改修のあとで見えた整理は、最後に1本積む
  - きれいにするのは、その改修で触る所だけにする
  - 依存の更新は、いつも別の PR にする
- 行数は、本体のコードだけで数える。テスト、文書、lock ファイル、見本データは除く。200行を超えたら、出す前に分けられないかを見直す。分けないなら、理由を PR に書く
- テストなども含めた全部で500行を超えたときも、理由を PR に書く
- 作業の途中で見つけた別の問題は、その PR に足さない。別の PR にするか、報告だけにする

### PR を積む

base を下の PR のブランチにするだけでは、Stacked PR にならない。上の PR を先にマージすると、main ではなく下の PR のブランチに入ってしまう。PR を作ったら、続けて登録する。

1. `gh stack` が使える環境では、それで登録する。使えない環境(Claude のクラウドなど)では、REST で、番号を下から順に渡す

   ```bash
   echo '{"pull_requests":[<下の番号>,<上の番号>]}' | gh api -X POST repos/y-oga-819/tasuki/stacks --input -
   # あとから上に足すとき。<stack の番号> は、登録したときに返る number
   echo '{"pull_requests":[<足す番号>]}' | gh api -X POST repos/y-oga-819/tasuki/stacks/<stack の番号>/add --input -
   ```

2. PR の画面の題名の下に「1/2」のような印が出ているのを確かめる
3. 下から順にマージする。登録したあとは、base を手で変えない

## PR に写真を貼る

見た目が変わる PR だけ、変わった所の写真を、PR の説明の「スクリーンショット」の下に貼る。次の PR では撮らない。

- 計算、Rust のコマンド、テスト、文書だけの変更
- 見た目を変えない書き直し
- 積んだ PR のうち、まだ画面に出ない部品を足す段。画面に出る段でまとめて撮る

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
