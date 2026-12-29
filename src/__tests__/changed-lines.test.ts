import { describe, expect, it } from "vitest";
import type { DiffFile, DiffHunk, DiffResult } from "../types";
import { findOtherChanges } from "../utils/changed-lines";

/** body は「+」「-」「 」の並び。新しいファイルの newStart 行目 (1始まり) から始まる */
function hunk(newStart: number, body: string): DiffHunk {
  let next = newStart;
  const lines = [...body].map((c) => {
    const origin = c as "+" | "-" | " ";
    return { origin, old_lineno: null, new_lineno: origin === "-" ? null : next++, content: "" };
  });
  return {
    header: "",
    old_start: 1,
    old_lines: 0,
    new_start: newStart,
    new_lines: next - newStart,
    lines,
  };
}

function diff(path: string, hunks: DiffHunk[], status: DiffFile["status"] = "modified"): DiffResult {
  const file = { path, old_path: null, status, additions: 0, deletions: 0, is_binary: false, is_generated: false };
  return {
    files: [{ file, hunks, old_content: null, new_content: null }],
    stats: { files_changed: 1, additions: 0, deletions: 0 },
  };
}

// 画面の 5〜8 行目
const save = { file_path: "a.ts", start_line: 4, end_line: 7 };

describe("findOtherChanges", () => {
  it("関数の外で変わった行だけを数える", () => {
    // 1〜2行目に import を足し、6行目を書き換えた
    const result = diff("a.ts", [hunk(1, "++ "), hunk(5, " -+ ")]);
    expect(findOtherChanges(result, [save])).toEqual([
      { path: "a.ts", status: "modified", additions: 2, deletions: 0 },
    ]);
  });

  it("変更が全部関数の中にあるファイルは、出さない", () => {
    expect(findOtherChanges(diff("a.ts", [hunk(5, " -+ ")]), [save])).toEqual([]);
  });

  it("関数の1行目の書き換えは中、すぐ上で消えた行は外として扱う", () => {
    expect(findOtherChanges(diff("a.ts", [hunk(5, "-+ ")]), [save])).toEqual([]);
    expect(findOtherChanges(diff("a.ts", [hunk(5, "--  ")]), [save])).toEqual([
      { path: "a.ts", status: "modified", additions: 0, deletions: 2 },
    ]);
  });

  it("同じ行番号でも、別のファイルの関数とは比べない", () => {
    expect(findOtherChanges(diff("b.css", [hunk(5, "+")]), [save])).toHaveLength(1);
  });

  it("消えたファイルと、名前だけ変わったファイルも出す", () => {
    const deleted = hunk(0, "---");
    expect(findOtherChanges(diff("old.ts", [deleted], "deleted"), [])).toEqual([
      { path: "old.ts", status: "deleted", additions: 0, deletions: 3 },
    ]);
    expect(findOtherChanges(diff("new.ts", [], "renamed"), [])).toEqual([
      { path: "new.ts", status: "renamed", additions: 0, deletions: 0 },
    ]);
  });
});
