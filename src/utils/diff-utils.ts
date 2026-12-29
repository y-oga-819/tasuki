import {
  cleanLastNewline,
  processFile,
  type FileDiffMetadata,
  type SelectedLineRange,
} from "@pierre/diffs";
import type { DiffHunk, DiffLine, FileDiff, LineRange, LineSide } from "../types";

/** ファイル全体の行を、上から順に並べる。全文がないときは、差分に出ている行だけになる */
function allLines(fileDiff: FileDiff): DiffLine[] {
  const newLines = fileDiff.new_content?.split("\n") ?? [];
  const lines: DiffLine[] = [];
  let oldLineno = 1;
  let newLineno = 1;
  const addUnchangedBefore = (end: number) => {
    for (; newLineno < end && newLineno <= newLines.length; oldLineno++, newLineno++) {
      const content = newLines[newLineno - 1];
      lines.push({ origin: " ", old_lineno: oldLineno, new_lineno: newLineno, content });
    }
  };
  for (const hunk of fileDiff.hunks) {
    // 片側が 0 行のとき、start は「この行のあと」を指す
    const oldStart = hunk.old_start + (hunk.old_lines === 0 ? 1 : 0);
    const newStart = hunk.new_start + (hunk.new_lines === 0 ? 1 : 0);
    addUnchangedBefore(newStart);
    lines.push(...hunk.lines);
    oldLineno = oldStart + hunk.old_lines;
    newLineno = newStart + hunk.new_lines;
  }
  addUnchangedBefore(Infinity);
  return lines;
}

const lineNumber = (line: DiffLine, side: LineSide) =>
  side === "deletions" ? line.old_lineno : line.new_lineno;

const findLine = (lines: DiffLine[], number: number, side: LineSide) =>
  lines.findIndex((line) => lineNumber(line, side) === number);

/** Pierre で選んだ範囲を、上から下の順にする。下から上へ選ぶと、start が下の行になっている */
export function toLineRange(fileDiff: FileDiff, selected: SelectedLineRange): LineRange {
  const start_side = selected.side ?? "additions";
  const end_side = selected.endSide ?? start_side;
  let isUpward = selected.start > selected.end;
  if (start_side !== end_side) {
    // 変更前と変更後の行番号は比べられないので、並んでいる順で比べる
    const lines = allLines(fileDiff);
    isUpward = findLine(lines, selected.start, start_side) > findLine(lines, selected.end, end_side);
  }
  return isUpward
    ? { line_start: selected.end, start_side: end_side, line_end: selected.start, end_side: start_side }
    : { line_start: selected.start, start_side, line_end: selected.end, end_side };
}

/**
 * ファイルの差分から、指定した範囲のコードを取り出す。
 * 変更前と変更後にまたがるときは、どちらの行か分かるように、差分と同じ記号を行の頭に付ける。
 */
export function getCodeSnippet(fileDiff: FileDiff, range: LineRange): string {
  const { line_start, start_side, line_end, end_side } = range;
  const lines = allLines(fileDiff);
  if (start_side !== end_side) {
    return lines
      .slice(findLine(lines, line_start, start_side), findLine(lines, line_end, end_side) + 1)
      .map((line) => line.origin + cleanLastNewline(line.content))
      .join("\n");
  }
  return lines
    .filter((line) => {
      const number = lineNumber(line, start_side);
      return number !== null && number >= line_start && number <= line_end;
    })
    .map((line) => cleanLastNewline(line.content))
    .join("\n");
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

/** 行の表記を作る(例: "L10"、"L10-15")。変更前の行には (old) を付ける(例: "L12 (old)") */
export function formatLineRef({ line_start, start_side, line_end, end_side }: LineRange): string {
  const old = (side: LineSide) => (side === "deletions" ? " (old)" : "");
  if (start_side !== end_side) {
    return `L${line_start}${old(start_side)}-L${line_end}${old(end_side)}`;
  }
  return `L${line_start}${line_start === line_end ? "" : `-${line_end}`}${old(end_side)}`;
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
    hasFullContents(fileDiff) &&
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

/** コメントの付いた行を一覧で開くのは、変更からこの行数まで(帯の矢印を 3 回押した分) */
const NEAR_DIFF_LINES = 45;

/** 差分に出ている行か、そのすぐ近くの行か。全文がなければ省いた行を開けないので、出ている行だけにする */
export function isNearDiff(fileDiff: FileDiff, line: number, side: LineSide): boolean {
  const margin = hasFullContents(fileDiff) ? NEAR_DIFF_LINES : 0;
  return fileDiff.hunks.some((hunk) => {
    const [start, count] =
      side === "deletions" ? [hunk.old_start, hunk.old_lines] : [hunk.new_start, hunk.new_lines];
    return line >= start - margin && line < start + count + margin;
  });
}

/** 差分に、変更前か変更後の全文が入っているか。自動生成のファイルと 1MB を超えるファイルには入っていない */
export const hasFullContents = ({ old_content, new_content }: FileDiff): boolean =>
  old_content !== null || new_content !== null;

/** 全文を通して読めるファイルか。全文が入っていなくても、中身のハッシュがあれば、開いたときに読める */
export function canOpenFullFile(fileDiff: FileDiff): boolean {
  if (fileDiff.file.is_binary) return false;
  if (!hasFullContents(fileDiff)) return Boolean(fileDiff.file.content_hash);
  return Boolean(fileDiff.old_content || fileDiff.new_content);
}

/** 変わった行があるか。名前だけを変えたファイルには、ない */
export const hasChangedLines = ({ hunks }: FileDiff): boolean =>
  hunks.some((hunk) => hunk.lines.some((line) => line.origin !== " "));

/**
 * 全文を出せる形にする。Pierre は、hunk が 1 つもないと何も描かない。
 * 名前だけを変えたファイルも読めるように、変わっていない 1 行目だけの hunk を足す。
 */
export function withReadableHunk(fileDiff: FileDiff): FileDiff {
  if (fileDiff.hunks.length > 0 || !fileDiff.new_content) return fileDiff;
  const content = fileDiff.new_content.split("\n", 1)[0];
  const hunk: DiffHunk = {
    header: "@@ -1,1 +1,1 @@",
    old_start: 1,
    old_lines: 1,
    new_start: 1,
    new_lines: 1,
    lines: [{ origin: " ", old_lineno: 1, new_lineno: 1, content }],
  };
  return { ...fileDiff, hunks: [hunk] };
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
