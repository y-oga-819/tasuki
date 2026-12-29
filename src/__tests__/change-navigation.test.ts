import { describe, it, expect } from "vitest";
import { changeInView, listChanges, stepChange } from "../utils/change-navigation";
import type { DiffLine, FileDiff } from "../types";

const same = (old_lineno: number, new_lineno: number): DiffLine => ({
  origin: " ",
  old_lineno,
  new_lineno,
  content: "same\n",
});
const added = (new_lineno: number): DiffLine => ({
  origin: "+",
  old_lineno: null,
  new_lineno,
  content: "added\n",
});
const deleted = (old_lineno: number): DiffLine => ({
  origin: "-",
  old_lineno,
  new_lineno: null,
  content: "deleted\n",
});

/** 2 行目に 1 行足し、10 行目を消したファイル */
const fileDiff: FileDiff = {
  file: {
    path: "src/foo.ts",
    old_path: null,
    status: "modified",
    additions: 1,
    deletions: 1,
    is_binary: false,
    is_generated: false,
  },
  hunks: [
    {
      header: "@@ -1,2 +1,3 @@",
      old_start: 1,
      old_lines: 2,
      new_start: 1,
      new_lines: 3,
      lines: [same(1, 1), added(2), same(2, 3)],
    },
    {
      header: "@@ -9,3 +10,2 @@",
      old_start: 9,
      old_lines: 3,
      new_start: 10,
      new_lines: 2,
      lines: [same(9, 10), deleted(10), same(11, 11)],
    },
  ],
  old_content: "old",
  new_content: "new",
};

describe("listChanges", () => {
  it("まとまりごとに、最初に変わった行を返す", () => {
    expect(listChanges(fileDiff)).toEqual([
      { filePath: "src/foo.ts", side: "additions", line: 2, newLine: 2 },
      { filePath: "src/foo.ts", side: "deletions", line: 10, newLine: 11 },
    ]);
  });

  it("全部を消したファイルでも、行番号は 1 から始まる", () => {
    const hunk = {
      header: "@@ -1 +0,0 @@",
      old_start: 1,
      old_lines: 1,
      new_start: 0,
      new_lines: 0,
      lines: [deleted(1)],
    };
    expect(listChanges({ ...fileDiff, hunks: [hunk] })).toMatchObject([
      { side: "deletions", line: 1, newLine: 1 },
    ]);
  });
});

describe("changeInView", () => {
  it("画面の中の、最初の変更を選ぶ", () => {
    expect(changeInView(["above", "visible", "visible", "below"])).toBe(1);
  });

  it("画面の中になければ、すぐ上の変更を選ぶ。上にもなければ、最初の変更にする", () => {
    expect(changeInView(["above", "above", "below"])).toBe(1);
    expect(changeInView(["below", "below"])).toBe(0);
    expect(changeInView([undefined, undefined])).toBe(0);
  });
});

describe("stepChange", () => {
  it("今の変更が見えていれば、隣の変更へ移る。端では動かない", () => {
    const places = ["visible", "visible", "below"] as const;
    expect(stepChange([...places], 0, 1)).toBe(1);
    expect(stepChange([...places], 1, -1)).toBe(0);
    expect(stepChange([...places], 0, -1)).toBe(0);
    expect(stepChange(["above", "visible"], 1, 1)).toBe(1);
  });

  it("スクロールして今の変更が見えなくなっていれば、画面のすぐ外の変更へ移る", () => {
    expect(stepChange(["above", "above", "visible", "below"], 0, 1)).toBe(3);
    expect(stepChange(["above", "above", "visible", "below"], 0, -1)).toBe(1);
  });

  it("進む先に変更がなければ、端の変更へ戻る", () => {
    expect(stepChange(["above", "above"], 0, 1)).toBe(1);
    expect(stepChange(["below", "below"], 1, -1)).toBe(0);
  });
});
