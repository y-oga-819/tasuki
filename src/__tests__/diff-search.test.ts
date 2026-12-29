import { describe, expect, it } from "vitest";
import type { FileDiff } from "../types";
import { fileContainsText, findInPieces } from "../utils/diff-search";

const fileDiff = (over: Partial<FileDiff>): FileDiff => ({
  file: {
    path: "a.ts",
    old_path: null,
    status: "modified",
    additions: 1,
    deletions: 0,
    is_binary: false,
    is_generated: false,
  },
  hunks: [],
  old_content: null,
  new_content: null,
  ...over,
});

describe("fileContainsText", () => {
  it("変更前と変更後の中身から、大文字と小文字を区別せずに探す", () => {
    const fd = fileDiff({ old_content: "let Before = 1;", new_content: "let after = 1;" });
    expect(fileContainsText(fd, "before")).toBe(true);
    expect(fileContainsText(fd, "AFTER")).toBe(true);
    expect(fileContainsText(fd, "missing")).toBe(false);
  });

  it("中身がなければ、差分の行から探す", () => {
    const fd = fileDiff({
      hunks: [
        {
          header: "@@ -1 +1 @@",
          old_start: 1,
          old_lines: 0,
          new_start: 1,
          new_lines: 1,
          lines: [{ origin: "+", old_lineno: null, new_lineno: 1, content: "added line" }],
        },
      ],
    });
    expect(fileContainsText(fd, "added")).toBe(true);
  });

  it("検索する文字が空なら、どのファイルも含まない", () => {
    expect(fileContainsText(fileDiff({ new_content: "a" }), "")).toBe(false);
  });
});

describe("findInPieces", () => {
  it("断片をまたぐ文字を見つける", () => {
    expect(findInPieces(["const", " foo", " = 1"], "Const Foo")).toEqual([
      { start: { piece: 0, offset: 0 }, end: { piece: 1, offset: 4 } },
    ]);
  });

  it("断片の終わりで終わるときは、次の断片にかからない", () => {
    expect(findInPieces(["", "ab", "cd"], "ab")).toEqual([
      { start: { piece: 1, offset: 0 }, end: { piece: 1, offset: 2 } },
    ]);
  });

  it("1 行にいくつもあれば、すべて見つける", () => {
    expect(findInPieces(["a-a", "-a"], "a").map((m) => m.start)).toEqual([
      { piece: 0, offset: 0 },
      { piece: 0, offset: 2 },
      { piece: 1, offset: 1 },
    ]);
  });

  it("見つからないときと、検索する文字が空のときは、何も返さない", () => {
    expect(findInPieces(["abc"], "x")).toEqual([]);
    expect(findInPieces(["abc"], "")).toEqual([]);
  });
});
