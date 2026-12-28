# Comments & Verdicts

## Adding Comments

### Single Line

1. Hover over a line in the diff
2. Click the `+` button next to its number
3. Write your comment
4. Submit with **Add Comment** or `Cmd/Ctrl+Enter`

### Multi-Line Range

1. Drag from the `+` button to select lines
2. The comment form shows the range (e.g., `L10-L15`)

### Comment Types

Comments support plain text.

## Review Panel

The **Review** tab on the right in **Split** display mode shows all comments. Each unresolved comment displays:

- File path and line number
- Code snippet
- Comment body
- Replies
- Action buttons (copy, reply, resolve, delete)

## Resolving Comments

1. Optionally type a reply
2. Click **Resolve** — the comment moves to **Resolved**
3. Open **Resolved** and click **↩** to reopen it if needed

## Copying Comments

### Single Comment

Click the clipboard icon on any unresolved comment. The copied text looks like this:

```
src/components/DiffViewer.tsx:L14
> setCommentFormOpen(true);

Consider debouncing this.
```

### All Comments

Click **Copy All** in the Review Panel. The output uses Markdown:

```markdown
## Review Result: Comments

### src/components/DiffViewer.tsx
- L14
  > setCommentFormOpen(true);
  Consider debouncing this.

- L26
  > await copyToClipboard(text);
  Handle clipboard API unavailability.
```

::: tip
The **Copy All** button is disabled when there are no comments and no verdict.
:::

## Verdicts

### Approve

- Requires all comments to be resolved
- Records the content on screen as approved (`.git/tasuki/approvals.json`)
- The commit gate hook allows commits once every changed file is approved and still has that content

### Reject

- Available at any time, regardless of comment status
- Blocks the commit, and withdraws approval of the files on screen
- Writes the comments to `/tmp/tasuki/{repo}/{branch}/review.json`
