import { describe, expect, it } from "vitest";
import type { DiffHunk, DiffResult, FileDiff } from "../types";
import { searchDiff } from "../utils/diff-search";

const fileDiff = (path: string, hunks: DiffHunk[], newContent: string | null = null): FileDiff => ({
  file: {
    path,
    old_path: null,
    status: "modified",
    additions: 1,
    deletions: 1,
    is_binary: false,
    is_generated: false,
  },
  hunks,
  old_content: null,
  new_content: newContent,
});

const diff = (...files: FileDiff[]): DiffResult => ({
  files,
  stats: { files_changed: files.length, additions: 1, deletions: 1 },
});

/** 4 行目の「old value」を「new value」に変えた hunk */
const changedHunk: DiffHunk = {
  header: "@@ -3,2 +3,2 @@",
  old_start: 3,
  old_lines: 2,
  new_start: 3,
  new_lines: 2,
  lines: [
    { origin: " ", old_lineno: 3, new_lineno: 3, content: "before value\n" },
    { origin: "-", old_lineno: 4, new_lineno: null, content: "old value\n" },
    { origin: "+", old_lineno: null, new_lineno: 4, content: "new value\n" },
  ],
};

describe("searchDiff", () => {
  it("消した行と足した行から、上から順に、大文字と小文字を区別せずに探す", () => {
    expect(searchDiff(diff(fileDiff("a.ts", [changedHunk])), "VALUE", false)).toEqual([
      { filePath: "a.ts", side: "additions", line: 3, start: 7, end: 12 },
      { filePath: "a.ts", side: "deletions", line: 4, start: 4, end: 9 },
      { filePath: "a.ts", side: "additions", line: 4, start: 4, end: 9 },
    ]);
  });

  it("すべてのファイルから探し、1 行にいくつあっても見つける", () => {
    const hunk: DiffHunk = {
      ...changedHunk,
      lines: [{ origin: "+", old_lineno: null, new_lineno: 3, content: "a, a" }],
    };
    const matches = searchDiff(diff(fileDiff("a.ts", [hunk]), fileDiff("b.ts", [hunk])), "a", false);
    expect(matches.map((m) => [m.filePath, m.start])).toEqual([
      ["a.ts", 0],
      ["a.ts", 3],
      ["b.ts", 0],
      ["b.ts", 3],
    ]);
  });

  it("除くファイルを渡すと、そのファイルでは探さない", () => {
    const target = diff(fileDiff("a.ts", [changedHunk]), fileDiff("b.ts", [changedHunk]));
    const matches = searchDiff(target, "old", false, new Set(["a.ts"]));
    expect(matches.map((m) => m.filePath)).toEqual(["b.ts"]);
  });

  it("差分に出ていない行は、すべての行を表示しているときだけ探す", () => {
    const content = "first value\nsecond\nbefore value\nnew value\nlast value\n";
    const target = diff(fileDiff("a.ts", [changedHunk], content));
    const lines = (allLines: boolean) =>
      searchDiff(target, "value", allLines).map((m) => `${m.side}:${m.line}`);

    expect(lines(false)).toEqual(["additions:3", "deletions:4", "additions:4"]);
    expect(lines(true)).toEqual([
      "additions:1",
      "additions:3",
      "deletions:4",
      "additions:4",
      "additions:5",
    ]);
  });

  it("行を消しただけの hunk があっても、前後の行を 1 回ずつ探す", () => {
    const deleted: DiffHunk = {
      header: "@@ -3 +2,0 @@",
      old_start: 3,
      old_lines: 1,
      new_start: 2,
      new_lines: 0,
      lines: [{ origin: "-", old_lineno: 3, new_lineno: null, content: "x3" }],
    };
    const matches = searchDiff(diff(fileDiff("a.ts", [deleted], "x1\nx2\nx4\n")), "x", true);
    expect(matches.map((m) => `${m.side}:${m.line}`)).toEqual([
      "additions:1",
      "additions:2",
      "deletions:3",
      "additions:3",
    ]);
  });

  it("検索する文字が空のときと、差分がないときは、何も見つけない", () => {
    expect(searchDiff(diff(fileDiff("a.ts", [changedHunk])), "", false)).toEqual([]);
    expect(searchDiff(null, "value", false)).toEqual([]);
  });
});
