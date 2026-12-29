import type { FileDiff } from "../types";
import type { SearchMatch } from "./diff-search";

/** 差分の中の 1 行 */
export type LineTarget = Pick<SearchMatch, "filePath" | "side" | "line">;

/** 変わった所。変更のまとまり(hunk)ごとに 1 つ */
export interface Change extends LineTarget {
  /** 変更後のファイルでの行番号。消しただけの変更では、消した所の次の行 */
  newLine: number;
}

/** 行が、画面より上か、画面の中か、画面より下か。描いていない行は undefined */
export type Place = "above" | "visible" | "below" | undefined;

/** 変わった所を、上から順に返す。それぞれ、最初に変わった行を指す */
export function listChanges({ file, hunks }: FileDiff): Change[] {
  return hunks.flatMap((hunk): Change[] => {
    const at = hunk.lines.findIndex((line) => line.origin !== " ");
    if (at === -1) return [];
    const { old_lineno, new_lineno } = hunk.lines[at];
    // 最初に変わった行より前は、変わっていない行だけなので、1 行ずつ進む
    const newLine = Math.max(1, hunk.new_start + at);
    return [
      new_lineno !== null
        ? { filePath: file.path, side: "additions", line: new_lineno, newLine }
        : { filePath: file.path, side: "deletions", line: old_lineno!, newLine },
    ];
  });
}

/** 今見ている変更。画面の中になければ、すぐ上の変更にする */
export function changeInView(places: Place[]): number {
  const visible = places.indexOf("visible");
  return visible !== -1 ? visible : Math.max(0, places.lastIndexOf("above"));
}

/**
 * 次(step が 1)か前(-1)の変更。端まで来たら、端の変更を返す。
 * 今の変更が画面の外にあるときは、画面のすぐ下かすぐ上の変更へ移る。
 */
export function stepChange(places: Place[], current: number, step: 1 | -1): number {
  const last = places.length - 1;
  if (places[current] === "visible") return Math.min(last, Math.max(0, current + step));
  if (step === -1) return Math.max(0, places.lastIndexOf("above"));
  const below = places.indexOf("below");
  return below !== -1 ? below : last;
}
