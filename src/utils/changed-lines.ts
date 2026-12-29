import type { DiffFile, DiffResult, FileDiff } from "../types";

interface ChangedLine {
  added: boolean;
  /** 新しいファイルの行番号 (0始まり)。消えた行は、すぐ次に来る行の番号で表す */
  line: number;
}

/** 変わった行を、差分に出てくる順に取り出す */
export function changedLines(fileDiff: FileDiff): ChangedLine[] {
  return fileDiff.hunks.flatMap((hunk) => {
    // 新しい側が0行のとき、new_start は「この行のあと」を指す
    let nextLine = hunk.new_lines === 0 ? hunk.new_start : hunk.new_start - 1;
    const changed: ChangedLine[] = [];
    for (const { origin, new_lineno } of hunk.lines) {
      if (origin === "-") {
        changed.push({ added: false, line: nextLine });
        continue;
      }
      if (new_lineno === null) continue;
      if (origin === "+") changed.push({ added: true, line: new_lineno - 1 });
      nextLine = new_lineno;
    }
    return changed;
  });
}

/** 関数のカードに出ない変更。ファイルごとにまとめる */
export interface OtherChange {
  path: string;
  status: DiffFile["status"];
  additions: number;
  deletions: number;
}

interface FunctionRange {
  file_path: string;
  start_line: number;
  end_line: number;
}

/** 変わった行のうち、functions のどれにも入らないものを集める */
export function findOtherChanges(diffResult: DiffResult, functions: FunctionRange[]): OtherChange[] {
  return diffResult.files.flatMap((fileDiff) => {
    const { path, status } = fileDiff.file;
    const changed = changedLines(fileDiff);
    const addedLines = new Set(changed.filter((c) => c.added).map((c) => c.line));
    const ranges = functions.filter((f) => f.file_path === path);
    const outside = changed.filter(
      ({ added, line }) =>
        !ranges.some(
          (f) =>
            line >= f.start_line &&
            line <= f.end_line &&
            // 関数のすぐ上で消えた行は、外の変更。1行目を書き換えたときは、中の変更
            (added || line > f.start_line || addedLines.has(line)),
        ),
    );
    // 名前だけの変更やバイナリは、変わった行がなくても知らせる
    if (changed.length > 0 && outside.length === 0) return [];
    const additions = outside.filter((c) => c.added).length;
    return [{ path, status, additions, deletions: outside.length - additions }];
  });
}
