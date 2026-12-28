import type { ReviewComment, ReviewThread, DocComment } from "../types";
import type { ReviewStatus } from "../store/reviewStore";
import { formatLineRef } from "./diff-utils";

/** Copy All でコピーする、レビュー全体の文章を作る */
export function formatReviewPrompt(
  threads: ReviewThread[],
  docComments: DocComment[],
  status: ReviewStatus,
): string {
  const parts: string[] = [];

  // 状態を入れた見出し
  const statusLabel =
    status === "approved"
      ? "Approve"
      : status === "rejected"
        ? "Request Changes"
        : "Comments";
  parts.push(`## Review Result: ${statusLabel}\n`);

  // スレッドをファイルごとにまとめる
  const byFile = new Map<string, ReviewThread[]>();
  for (const thread of threads) {
    const filePath = thread.root.file_path;
    const existing = byFile.get(filePath) || [];
    existing.push(thread);
    byFile.set(filePath, existing);
  }

  // コードへのスレッド
  for (const [filePath, fileThreads] of byFile) {
    parts.push(`### ${filePath}`);
    for (const thread of fileThreads) {
      const c = thread.root;
      parts.push(`- ${formatLineRef(c.line_start, c.line_end)}`);
      if (c.code_snippet) {
        const snippetLines = c.code_snippet
          .split("\n")
          .map((line) => `  > ${line}`)
          .join("\n");
        parts.push(snippetLines);
      }
      parts.push(`  ${c.body}`);
      // 返信も入れる
      for (const reply of thread.replies) {
        parts.push(`  ↳ ${reply.body} — ${reply.author}`);
      }
      if (thread.resolved) {
        parts.push(`  ✓ Resolved`);
      }
      parts.push("");
    }
  }

  // ドキュメントへのコメント
  if (docComments.length > 0) {
    const docByFile = new Map<string, DocComment[]>();
    for (const comment of docComments) {
      const existing = docByFile.get(comment.file_path) || [];
      existing.push(comment);
      docByFile.set(comment.file_path, existing);
    }

    for (const [filePath, fileComments] of docByFile) {
      parts.push(`### ${filePath}`);
      for (const c of fileComments) {
        if (c.section) {
          parts.push(`- ${c.section}: ${c.body}`);
        } else {
          parts.push(`- ${c.body}`);
        }
      }
      parts.push("");
    }
  }

  // まとめ
  if (status === "approved") {
    parts.push("### Summary");
    parts.push("LGTM. Changes look good.");
  } else if (status === "rejected") {
    parts.push("### Summary");
    parts.push("Please address the above comments and request re-review.");
  }

  return parts.join("\n");
}

/** スレッドの最初のコメント 1 件を、コピー用の文章にする */
export function formatSingleComment(comment: ReviewComment): string {
  const parts = [`${comment.file_path}:${formatLineRef(comment.line_start, comment.line_end)}`];

  if (comment.code_snippet) {
    const snippetLines = comment.code_snippet
      .split("\n")
      .map((line) => `> ${line}`);
    parts.push(...snippetLines);
  }

  parts.push("", comment.body);

  return parts.join("\n");
}
