import type { DiffResult, FileDiff } from "../types";

/** 検索で見つけた 1 か所。start と end は、行の中の文字の位置 */
export interface SearchMatch {
  filePath: string;
  side: "additions" | "deletions";
  line: number;
  start: number;
  end: number;
}

interface ShownLine {
  side: SearchMatch["side"];
  line: number;
  text: string;
}

/** 差分に表示される行を、上から順に返す。allLines なら、変わっていない行もすべて返す */
function* shownLines(fileDiff: FileDiff, allLines: boolean): Generator<ShownLine> {
  const newLines = allLines ? (fileDiff.new_content?.split("\n") ?? []) : [];
  let next = 1;

  function* unchangedUntil(end: number): Generator<ShownLine> {
    for (; next <= end; next++) {
      yield { side: "additions", line: next, text: newLines[next - 1] ?? "" };
    }
  }

  for (const hunk of fileDiff.hunks) {
    // 行を消しただけの hunk では、new_start は消した所の 1 つ前の行を指す
    if (allLines) yield* unchangedUntil(hunk.new_lines > 0 ? hunk.new_start - 1 : hunk.new_start);
    for (const { old_lineno, new_lineno, content } of hunk.lines) {
      if (new_lineno !== null) yield { side: "additions", line: new_lineno, text: content };
      else if (old_lineno !== null) yield { side: "deletions", line: old_lineno, text: content };
    }
    next = hunk.new_start + Math.max(hunk.new_lines, 1);
  }
  yield* unchangedUntil(newLines.length);
}

/**
 * 差分のデータから、文字をすべて探す。大文字と小文字は区別しない。
 * skippedFiles にあるパスのファイルは探さない。
 *
 * 画面から探すと、まだ描いていないファイルが漏れる。漏れないように全部を描くと、
 * 大きい差分で画面が固まるので、描いたかどうかに関わらずデータから探す。
 */
export function searchDiff(
  diff: Pick<DiffResult, "files"> | null,
  query: string,
  allLines: boolean,
  skippedFiles: ReadonlySet<string> = new Set(),
): SearchMatch[] {
  const matches: SearchMatch[] = [];
  if (!query) return matches;

  const q = query.toLowerCase();
  for (const fileDiff of diff?.files ?? []) {
    const filePath = fileDiff.file.path;
    if (skippedFiles.has(filePath)) continue;
    for (const { side, line, text } of shownLines(fileDiff, allLines)) {
      const lower = text.toLowerCase();
      for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, at + 1)) {
        matches.push({ filePath, side, line, start: at, end: at + q.length });
      }
    }
  }
  return matches;
}
