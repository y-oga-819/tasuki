# セットアップ

## インストール

ビルド済みのファイルは、まだ配布していません。ソースからビルドします。

```bash
git clone https://github.com/y-oga-819/tasuki.git
cd tasuki
npm install
npm run tauri build
```

実行ファイルの`tasuki`は、`src-tauri/target/release/`にできます。`PATH`の通ったフォルダに置くと、どこからでも`tasuki`で起動できます。

::: tip 前提条件
ソースからのビルドには [Node.js 24+](https://nodejs.org/)、[Rust](https://rustup.rs/)、およびTauri用のプラットフォーム固有の依存関係が必要です。[Tauriの前提条件ガイド](https://v2.tauri.app/start/prerequisites/)を参照してください。
:::

## クイックスタート

### 1. レビューを開始

```bash
cd your-project

tasuki
```

コミットしていない変更がすべて表示されます。ステージした変更だけを見るときは、サイドバーの「Changed Files」の下で **Staged** に切り替えます。

### 2. Diffをナビゲート

- **サイドバー**にステータスアイコン付きの変更ファイル一覧が表示される
- ファイル名をクリックするとそのdiffまでスクロール
- **ツールバー**でSplit/Unifiedを切り替え

### 3. コメントを追加

1. 行にホバー — 行番号の横に`+`ボタンが表示される
2. `+`をクリックしてコメントフォームを開く
3. コメントを入力
4. `Cmd/Ctrl+Enter` または **Add Comment** をクリック

複数行にコメントするときは、`+`からドラッグします。

### 4. コピーして共有

コメントは、右側の **Review** タブに並びます。

- **単一コメント**: コメントのクリップボードアイコンをクリック
- **全コメント**: **Copy All** をクリック

コピーされた形式にはファイルパス、行番号、コードコンテキストが含まれ、Claude Codeにそのまま貼り付けられます。

### 5. 判定

| アクション | 条件 | 効果 |
|-----------|------|------|
| **Approve** | 全コメント解決済み | 画面に出ているファイルを承認する。変更がすべて承認済みなら、コミットできる |
| **Reject** | いつでも可能 | コミットを止め、コメントをファイルに書き出す |

[cmux](https://github.com/manaflow-ai/cmux)で、Claude Codeが動いているペインから起動したときは、結果がClaude Codeに送られ、Tasukiが閉じます。

コミットを止めるには、Claude Codeのhookを入れておきます。方法は[README](https://github.com/y-oga-819/tasuki#コミットゲート)にあります。

## キーボードショートカット

| キー | アクション |
|------|-----------|
| `Cmd/Ctrl+F` | Diff内検索 |
| `j` / `k` | 次 / 前のファイルを選択 |
| `c` | 選択中の行のコメントフォームを開く |
| `Cmd/Ctrl+Enter` | コメント送信 |
| `Escape` | フォーム/モーダルを閉じる |

## ブラウザ開発モード

Tauriアプリをビルドせずにフロントエンドをプレビューできます：

```bash
npm run dev
# http://localhost:1420 を開く
```

Tauri環境外ではモックデータが自動的に提供されるため、gitリポジトリなしでUI変更を開発・テストできます。
