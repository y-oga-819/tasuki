# コメントと判定

## コメントの追加

### 単一行

1. Diff内の行にホバー
2. 行番号の横の`+`ボタンをクリック
3. コメントを入力
4. **Add Comment** または `Cmd/Ctrl+Enter` で送信

### 複数行の範囲

1. `+`ボタンからドラッグして、行を選択
2. コメントフォームに範囲が表示される（例：`L10-L15`）

### コメントの形式

コメントはプレーンテキストに対応しています。

## Review Panel

**Split**表示モードの右側にある**Review**タブにすべてのコメントが表示されます。未解決のコメントには以下が含まれます：

- ファイルパスと行番号
- コードスニペット
- コメント本文
- 返信
- アクションボタン（コピー、返信、解決、削除）

![左のdiffの8行目に「+」ボタンが出ていて、16行目の下にコメントがある。右の「Review」タブに同じコメントが並び、「Reply」「Resolve」「Approve」「Reject」のボタンがある](../images/review-comment.png)

## コメントの解決

1. 必要に応じて返信を入力
2. **Resolve** をクリック — コメントが**Resolved**の欄に移る
3. **Resolved**を開き、**↩** ボタンで解決を取り消し可能

## コメントのコピー

### 個別コピー

未解決のコメントのクリップボードアイコンをクリック。コピーされるテキスト：

```
src/components/DiffViewer.tsx:L14
> setCommentFormOpen(true);

デバウンスを検討してください。
```

### 一括コピー

Review Panelの **Copy All** をクリック。Markdown形式で出力：

```markdown
## Review Result: Comments

### src/components/DiffViewer.tsx
- L14
  > setCommentFormOpen(true);
  デバウンスを検討してください。

- L26
  > await copyToClipboard(text);
  クリップボードAPIが利用不可の場合の処理が必要です。
```

::: tip
コメントが0件で、ApproveもRejectもしていないとき、**Copy All** ボタンは無効化されます。
:::

## 判定（Verdict）

### Approve

- すべてのコメントの解決が必要
- 画面に出ている中身を、承認したものとして記録（`.git/tasuki/approvals.json`）
- コミットに入るファイルがすべて承認済みで、中身が同じ間は、コミットゲートのhookがコミットを許可

### Reject

- コメントの状態に関係なくいつでも可能
- コミットをブロックし、画面に出ているファイルの承認を取り消す

## コメントの保存

コメントは、書くたびに`.git/tasuki/review.json`に保存されます。アプリを閉じても、Claude Codeがファイルを直しても残ります。コミットすると、解決したコメントだけが消えます。
