import { cleanLastNewline, processFile, type FileDiffMetadata } from "@pierre/diffs";
import type { FileDiff } from "../types";

/** ファイルの差分から、指定した行のコードを取り出す */
export function getCodeSnippet(
  fileDiff: FileDiff,
  lineStart: number,
  lineEnd: number,
): string {
  // new_content があれば、そこから取り出す
  if (fileDiff.new_content != null) {
    const allLines = fileDiff.new_content.split("\n");
    // lineStart と lineEnd は 1 から数える
    return allLines.slice(lineStart - 1, lineEnd).join("\n");
  }

  // new_content がなければ、hunk の行から取り出す。
  // new_lineno で変更後の行を選び、消した行(new_lineno=null)は飛ばす
  const lines: string[] = [];
  for (const hunk of fileDiff.hunks) {
    for (const line of hunk.lines) {
      const lineNo = line.new_lineno;
      if (lineNo != null && lineNo >= lineStart && lineNo <= lineEnd) {
        lines.push(cleanLastNewline(line.content));
      }
    }
  }
  return lines.join("\n");
}

/**
 * @pierre/diffs に渡す `cacheKey` を、ファイル名と中身から作る。
 *
 * Pierre は同じキーが来ると前に描いた結果を使い回すので、中身が変わったら
 * キーも変える必要がある。変えないと、更新しても古いコードが表示され続ける。
 * ハッシュは cyrb53 (53 ビット。改ざんを防ぐ用途には使えない)。
 */
export function getContentCacheKey(
  side: "old" | "new" | "patch",
  name: string,
  contents: string,
): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < contents.length; i++) {
    const code = contents.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${side}:${name}:${hash.toString(36)}`;
}

/** 行の表記を作る(例: "L10"、"L10-15") */
export function formatLineRef(lineStart: number, lineEnd: number): string {
  return lineStart === lineEnd
    ? `L${lineStart}`
    : `L${lineStart}-${lineEnd}`;
}

/** パスからファイル名を取り出す */
export function getFileName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1];
}

/** パスからフォルダの部分を取り出す */
export function getFileDir(path: string): string {
  const parts = path.split("/");
  return parts.slice(0, -1).join("/");
}

/** 状態ごとの色と記号 */
const STATUS_MAP: Record<string, { color: string; label: string }> = {
  added:    { color: "var(--color-added)",    label: "A" },
  deleted:  { color: "var(--color-deleted)",  label: "D" },
  modified: { color: "var(--color-modified)", label: "M" },
  renamed:  { color: "var(--color-renamed)",  label: "R" },
  copied:   { color: "var(--color-text-secondary)", label: "C" },
};

/** 状態の色を返す */
export function getStatusColor(status: string): string {
  return STATUS_MAP[status]?.color ?? "var(--color-text-secondary)";
}

/** 状態の記号を返す */
export function getStatusLabel(status: string): string {
  return STATUS_MAP[status]?.label ?? "?";
}

/** 行の数。最後の改行のあとは、行に数えない */
function countLines(contents: string): number {
  return contents.split("\n").length - (contents === "" || contents.endsWith("\n") ? 1 : 0);
}

/**
 * git の差分を、Pierre が描ける形にする。
 *
 * Pierre に全文だけを渡すと差分が計算し直され、前後に出る行が git と変わる。
 * 検索やコメントは git の差分を見ているので、画面にも同じ差分を出す。
 */
export function toPierreDiff(fileDiff: FileDiff): FileDiffMetadata {
  const { path, old_path } = fileDiff.file;
  const oldContents = fileDiff.old_content ?? "";
  const newContents = fileDiff.new_content ?? "";
  // 差分を取ってから全文を読むまでにファイルが短くなると、差分の行が全文にない。
  // そのときと、全文がないときは、差分の行だけを出す
  const oldCount = countLines(oldContents);
  const newCount = countLines(newContents);
  const hasContents =
    (fileDiff.old_content !== null || fileDiff.new_content !== null) &&
    fileDiff.hunks.every(
      (hunk) =>
        hunk.old_start + hunk.old_lines - 1 <= oldCount &&
        hunk.new_start + hunk.new_lines - 1 <= newCount,
    );

  const oldName = old_path || path;
  const patch = generateGitPatch(fileDiff);
  const pierreDiff = processFile(
    patch,
    hasContents
      ? {
          oldFile: { name: oldName, contents: oldContents },
          newFile: { name: path, contents: newContents },
          cacheKey: [
            getContentCacheKey("old", oldName, oldContents),
            getContentCacheKey("new", path, newContents),
            getContentCacheKey("patch", path, patch),
          ].join("|"),
        }
      : {},
  );
  if (!pierreDiff) throw new Error(`Failed to parse the diff: ${path}`);
  return pierreDiff;
}

/** 差分のデータから、git 形式の patch を作る */
export function generateGitPatch(fileDiff: FileDiff): string {
  const lines: string[] = [];
  const oldPath = fileDiff.file.old_path || fileDiff.file.path;
  const newPath = fileDiff.file.path;

  if (fileDiff.file.status === "added") {
    lines.push(`diff --git a/${newPath} b/${newPath}`);
    lines.push("new file mode 100644");
    lines.push("--- /dev/null");
    lines.push(`+++ b/${newPath}`);
  } else if (fileDiff.file.status === "deleted") {
    lines.push(`diff --git a/${oldPath} b/${oldPath}`);
    lines.push("deleted file mode 100644");
    lines.push(`--- a/${oldPath}`);
    lines.push("+++ /dev/null");
  } else if (fileDiff.file.status === "renamed") {
    lines.push(`diff --git a/${oldPath} b/${newPath}`);
    lines.push(`rename from ${oldPath}`);
    lines.push(`rename to ${newPath}`);
    lines.push(`--- a/${oldPath}`);
    lines.push(`+++ b/${newPath}`);
  } else {
    lines.push(`diff --git a/${oldPath} b/${newPath}`);
    lines.push(`--- a/${oldPath}`);
    lines.push(`+++ b/${newPath}`);
  }

  for (const hunk of fileDiff.hunks) {
    lines.push(hunk.header);
    for (const line of hunk.lines) {
      lines.push(`${line.origin}${cleanLastNewline(line.content)}`);
    }
  }

  return lines.join("\n");
}
