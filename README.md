# Tasuki（襷）

[![CI](https://github.com/y-oga-819/tasuki/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/y-oga-819/tasuki/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/y-oga-819/tasuki)](https://github.com/y-oga-819/tasuki/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Claude Code と人間が襷を渡し合いながらゴールに向かうための、レビュー補助ツールです。Claude Code が書いた変更を設計書と並べて読み、コメントと承認を Claude Code に返します。

[ドキュメント](https://y-oga-819.github.io/tasuki/ja/) | [デモ](https://y-oga-819.github.io/tasuki/ja/demo)

```
Claude Code が変更する → Tasuki で差分と設計書を見る → Approve / Reject
        ↑                                                      │
        └────────────── cmux で結果を送る ←────────────────────┘
```

## 主な機能

- **差分**: Split / Unified、折り返し、差分の中の検索（Cmd/Ctrl+F）。次のコミットに入る変更だけ、まだ承認していない変更だけにも絞れる
- **コメント**: 行や範囲に付け、返信し、解決できる。Copy All でレビュー全体を `ファイル:L行番号` の形でコピーできる
- **Approve / Reject**: Approve すると、そのファイルに残っているコメントがまとめて解決になる。[cmux](https://github.com/manaflow-ai/cmux) の中で起動すると、結果が Claude Code に自動で送られる
- **コミットゲート**: 承認していない変更を、Claude Code がコミットできないようにする
- **設計書**: リポジトリの Markdown と HTML、`~/.claude/designs/{リポジトリ名}/` の設計書、追加したフォルダの文書を表示する。Mermaid の図と目次も出る
- **Inspector**: 変わった関数の、呼び出し元と呼び出し先を表示する。TypeScript、Rust、Python、Go、PHP に対応し、それぞれのLSPサーバーが必要
- **ターミナル**: 差分や設計書の横で使える
- **変更の検知**: ファイルが変わると知らせ、ウィンドウに戻ると差分を更新する

## 使い方

レビューしたいリポジトリの中で起動します。`tasuki` は、ビルドすると `src-tauri/target/release/` にできる実行ファイルです。

```bash
cd your-project
tasuki
```

コミットしていない変更がすべて表示されます。

画面の使い方は[ユースケース集](docs/USAGE_EXAMPLES.md)にあります。

## コミットゲート

Claude Code が動かした git がコミットを作る直前に、コミットされる中身を調べます。承認していないファイルや、承認したあとに中身が変わったファイルがあると、コミットを止めて Tasuki を開き、Claude Code にファイル名を伝えます。自分でターミナルから実行した `git commit` は止まりません。

承認はファイルの中身に付きます。コミットを分けても、失敗してやり直しても、ブランチを切り替えても、中身が同じなら承認し直す必要はありません。

### セットアップ

1. hook をコピーします。hook は `jq` を使います。

   ```bash
   mkdir -p ~/.claude/hooks
   cp -R hooks/tasuki-git-hooks hooks/tasuki-commit-gate.sh ~/.claude/hooks/
   ```

   `tasuki` を `PATH` の通ったフォルダに置いていないと、コミットは止まりますが、Tasuki は開きません。コミットのときに Tasuki を開く設定を自分で足していたら、二重に起動しないように外します。

2. `~/.claude/settings.json` に次を足します。

   ```json
   {
     "env": {
       "GIT_CONFIG_COUNT": "1",
       "GIT_CONFIG_KEY_0": "core.hooksPath",
       "GIT_CONFIG_VALUE_0": "~/.claude/hooks/tasuki-git-hooks"
     },
     "hooks": {
       "PreToolUse": [
         {
           "matcher": "Bash",
           "hooks": [
             { "type": "command", "command": "~/.claude/hooks/tasuki-commit-gate.sh" }
           ]
         }
       ]
     }
   }
   ```

`env` は、Claude Code が動かす git にだけ、`tasuki-git-hooks` の hook を使わせます。リポジトリにもともとある hook（husky なども）は、先に動きます。hook がファイルを整形したときは、整形したあとの中身を調べます。`tasuki-commit-gate.sh` は、`--no-verify` のように検査を飛ばすコミットを止めます。

Tasuki を更新したときは、アプリをビルドし直してから、1 をもう一度行います。コミットゲートをやめるときは、`settings.json` に足した部分を消し、Claude Code を起動し直します。

## 開発

Node.js 24 以上、Rust 1.95 以上と、[Tauri に必要なライブラリ](https://v2.tauri.app/ja/start/prerequisites/)を使います。

```bash
npm install
npm run tauri dev     # アプリを起動する
npm run dev           # 画面だけをブラウザで開く（見本のデータを使う）
npm run tauri build   # アプリをビルドする

npm test              # 単体テスト（Vitest）
npm run test:e2e      # E2E テスト（Playwright）
npm run lint          # ESLint
npm run build         # 型の検査と、画面のビルド
```

使っている技術と設計は [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)、変更の送り方は [CONTRIBUTING.md](CONTRIBUTING.md) にあります。

## ライセンス

[MIT](LICENSE)

ターミナルの字には [JetBrains Mono](https://www.jetbrains.com/lp/mono/) を使っています（[SIL Open Font License](public/fonts/JetBrainsMono-OFL.txt)）。
