import { describe, it, expect } from "vitest";
import {
  canOpenFullFile,
  getCodeSnippet,
  getContentCacheKey,
  formatLineRef,
  toLineRange,
  getFileName,
  getFileDir,
  getStatusColor,
  getStatusLabel,
  generateGitPatch,
  hasChangedLines,
  isNearDiff,
  toPierreDiff,
  withReadableHunk,
} from "../utils/diff-utils";
import type { DiffHunk, FileDiff, LineRange } from "../types";

// --- getCodeSnippet ---------------------------------------------------------

function makeFileDiff(overrides: Partial<FileDiff> = {}): FileDiff {
  return {
    file: {
      path: "src/foo.ts",
      old_path: null,
      status: "modified",
      additions: 2,
      deletions: 1,
      is_binary: false,
      is_generated: false,
    },
    hunks: [],
    old_content: null,
    new_content: null,
    ...overrides,
  };
}

/** 変更後の行の範囲 */
const added = (line_start: number, line_end: number): LineRange => ({
  line_start,
  start_side: "additions",
  line_end,
  end_side: "additions",
});

describe("getCodeSnippet", () => {
  it("new_content から 1 行を取り出す(行番号は 1 から)", () => {
    const diff = makeFileDiff({ new_content: "line1\nline2\nline3" });
    expect(getCodeSnippet(diff, added(2, 2))).toBe("line2");
  });

  it("new_content から複数行を取り出す", () => {
    const diff = makeFileDiff({
      new_content: "a\nb\nc\nd\ne",
    });
    expect(getCodeSnippet(diff, added(2, 4))).toBe("b\nc\nd");
  });

  it("new_content の最初の行を取り出す", () => {
    const diff = makeFileDiff({ new_content: "first\nsecond" });
    expect(getCodeSnippet(diff, added(1, 1))).toBe("first");
  });

  it("new_content の最後の行を取り出す", () => {
    const diff = makeFileDiff({ new_content: "a\nb\nc" });
    expect(getCodeSnippet(diff, added(3, 3))).toBe("c");
  });

  it("new_content の範囲外の行では、空文字列を返す", () => {
    const diff = makeFileDiff({ new_content: "a\nb" });
    expect(getCodeSnippet(diff, added(5, 5))).toBe("");
  });

  it("new_content が null なら、hunk から取り出す", () => {
    const diff = makeFileDiff({
      new_content: null,
      hunks: [
        {
          header: "@@ -1,3 +1,3 @@",
          old_start: 1,
          old_lines: 3,
          new_start: 1,
          new_lines: 3,
          lines: [
            { origin: " ", old_lineno: 1, new_lineno: 1, content: "unchanged" },
            { origin: "-", old_lineno: 2, new_lineno: null, content: "old line" },
            { origin: "+", old_lineno: null, new_lineno: 2, content: "new line" },
            { origin: " ", old_lineno: 3, new_lineno: 3, content: "end" },
          ],
        },
      ],
    });
    // 消した行(new_lineno=null)は飛ばし、変更後の行だけを取り出す
    expect(getCodeSnippet(diff, added(1, 3))).toBe("unchanged\nnew line\nend");
  });

  it("hunk から取り出すとき、消した行(new_lineno=null)を飛ばす", () => {
    const diff = makeFileDiff({
      new_content: null,
      hunks: [
        {
          header: "@@ -1,2 +0,0 @@",
          old_start: 1,
          old_lines: 2,
          new_start: 0,
          new_lines: 0,
          lines: [
            { origin: "-", old_lineno: 1, new_lineno: null, content: "deleted1" },
            { origin: "-", old_lineno: 2, new_lineno: null, content: "deleted2" },
          ],
        },
      ],
    });
    // すべて消した行(new_lineno=null)なので、どれも当てはまらない
    expect(getCodeSnippet(diff, added(1, 2))).toBe("");
  });

  it("new_content が null で hunk も空なら、空文字列を返す", () => {
    const diff = makeFileDiff({ new_content: null, hunks: [] });
    expect(getCodeSnippet(diff, added(1, 1))).toBe("");
  });

  it("複数の hunk にまたがる行を取り出す", () => {
    const diff = makeFileDiff({
      new_content: null,
      hunks: [
        {
          header: "@@ -1,2 +1,2 @@",
          old_start: 1,
          old_lines: 2,
          new_start: 1,
          new_lines: 2,
          lines: [
            { origin: " ", old_lineno: 1, new_lineno: 1, content: "first" },
            { origin: " ", old_lineno: 2, new_lineno: 2, content: "second" },
          ],
        },
        {
          header: "@@ -10,2 +10,2 @@",
          old_start: 10,
          old_lines: 2,
          new_start: 10,
          new_lines: 2,
          lines: [
            { origin: " ", old_lineno: 10, new_lineno: 10, content: "tenth" },
            { origin: " ", old_lineno: 11, new_lineno: 11, content: "eleventh" },
          ],
        },
      ],
    });
    expect(getCodeSnippet(diff, added(10, 11))).toBe("tenth\neleventh");
  });

  it("行末の改行を cleanLastNewline で取り除く", () => {
    const diff = makeFileDiff({
      new_content: null,
      hunks: [
        {
          header: "@@ -1,1 +1,1 @@",
          old_start: 1,
          old_lines: 1,
          new_start: 1,
          new_lines: 1,
          lines: [
            { origin: "+", old_lineno: null, new_lineno: 1, content: "content with newline\n" },
          ],
        },
      ],
    });
    // cleanLastNewline が末尾の \n を取り除く
    expect(getCodeSnippet(diff, added(1, 1))).toBe("content with newline");
  });
});

// --- 変更前の行を含む範囲 -----------------------------------------------------

describe("変更前の行を含む範囲", () => {
  // 1 行目に import が増えて、変更前の 3 行目と変更後の 3 行目が違うコードになっている
  const diff = makeFileDiff({
    old_content: "a\nb\nremoved1\nremoved2\nc\nd",
    new_content: "import\na\nb\nadded\nc\nd",
    hunks: [
      {
        header: "@@ -0,0 +1,1 @@",
        old_start: 0,
        old_lines: 0,
        new_start: 1,
        new_lines: 1,
        lines: [{ origin: "+", old_lineno: null, new_lineno: 1, content: "import\n" }],
      },
      {
        header: "@@ -3,2 +4,1 @@",
        old_start: 3,
        old_lines: 2,
        new_start: 4,
        new_lines: 1,
        lines: [
          { origin: "-", old_lineno: 3, new_lineno: null, content: "removed1\n" },
          { origin: "-", old_lineno: 4, new_lineno: null, content: "removed2\n" },
          { origin: "+", old_lineno: null, new_lineno: 4, content: "added\n" },
        ],
      },
    ],
  });

  it("消した行を選ぶと、変更前のコードを取り出す", () => {
    const range = toLineRange(diff, { start: 3, end: 4, side: "deletions" });
    expect(getCodeSnippet(diff, range)).toBe("removed1\nremoved2");
    expect(formatLineRef(range)).toBe("L3-4 (old)");
  });

  it("差分の外にある変わっていない行も、変更前の行番号で取り出す", () => {
    const range = toLineRange(diff, { start: 5, end: 6, side: "deletions" });
    expect(getCodeSnippet(diff, range)).toBe("c\nd");
  });

  it("消した行から足した行まで選ぶと、間の行に差分の記号を付ける", () => {
    const range = toLineRange(diff, { start: 4, end: 4, side: "deletions", endSide: "additions" });
    expect(getCodeSnippet(diff, range)).toBe("-removed2\n+added");
    expect(formatLineRef(range)).toBe("L4 (old)-L4");
  });

  it("下から上へ選んでも、同じ範囲になる", () => {
    const down = toLineRange(diff, { start: 3, end: 5, side: "deletions", endSide: "additions" });
    const up = toLineRange(diff, { start: 5, end: 3, side: "additions", endSide: "deletions" });
    expect(up).toEqual(down);
    expect(getCodeSnippet(diff, up)).toBe("-removed1\n-removed2\n+added\n c");
    expect(toLineRange(diff, { start: 5, end: 2, side: "additions" })).toEqual(added(2, 5));
  });
});

// --- formatLineRef ----------------------------------------------------------

describe("formatLineRef", () => {
  it("開始行と終了行が同じなら、Lx を返す", () => {
    expect(formatLineRef(added(1, 1))).toBe("L1");
    expect(formatLineRef(added(42, 42))).toBe("L42");
  });

  it("開始行と終了行が違えば、Lx-y を返す", () => {
    expect(formatLineRef(added(10, 15))).toBe("L10-15");
    expect(formatLineRef(added(1, 100))).toBe("L1-100");
  });
});

// --- getFileName / getFileDir -----------------------------------------------

describe("getFileName", () => {
  it("パスの最後の部分を返す", () => {
    expect(getFileName("src/components/App.tsx")).toBe("App.tsx");
  });

  it("フォルダを含まないパスは、そのまま返す", () => {
    expect(getFileName("README.md")).toBe("README.md");
  });

  it("スラッシュで終わるパスでは、空文字列を返す", () => {
    expect(getFileName("src/components/")).toBe("");
  });

  it("深い階層のパスでも、ファイル名を返す", () => {
    expect(getFileName("a/b/c/d/e/f.ts")).toBe("f.ts");
  });
});

describe("getFileDir", () => {
  it("ファイルのあるフォルダを返す", () => {
    expect(getFileDir("src/components/App.tsx")).toBe("src/components");
  });

  it("フォルダを含まないパスでは、空文字列を返す", () => {
    expect(getFileDir("README.md")).toBe("");
  });

  it("スラッシュで終わるパスでは、最後のスラッシュを除いて返す", () => {
    expect(getFileDir("src/components/")).toBe("src/components");
  });

  it("深い階層のパスでも、フォルダを返す", () => {
    expect(getFileDir("a/b/c/d/e/f.ts")).toBe("a/b/c/d/e");
  });
});

// --- getStatusColor / getStatusLabel ----------------------------------------

describe("getStatusColor", () => {
  it("決まった状態には、それぞれの色を返す", () => {
    expect(getStatusColor("added")).toBe("var(--color-added)");
    expect(getStatusColor("deleted")).toBe("var(--color-deleted)");
    expect(getStatusColor("modified")).toBe("var(--color-modified)");
    expect(getStatusColor("renamed")).toBe("var(--color-renamed)");
    expect(getStatusColor("copied")).toBe("var(--color-text-secondary)");
  });

  it("知らない状態には、既定の色を返す", () => {
    expect(getStatusColor("xyz")).toBe("var(--color-text-secondary)");
    expect(getStatusColor("")).toBe("var(--color-text-secondary)");
  });
});

describe("getStatusLabel", () => {
  it("決まった状態には、それぞれの記号を返す", () => {
    expect(getStatusLabel("added")).toBe("A");
    expect(getStatusLabel("deleted")).toBe("D");
    expect(getStatusLabel("modified")).toBe("M");
    expect(getStatusLabel("renamed")).toBe("R");
    expect(getStatusLabel("copied")).toBe("C");
  });

  it("知らない状態には、?を返す", () => {
    expect(getStatusLabel("xyz")).toBe("?");
    expect(getStatusLabel("")).toBe("?");
  });
});

// --- generateGitPatch -------------------------------------------------------

describe("generateGitPatch", () => {
  it("変更したファイルの patch を作る", () => {
    const diff = makeFileDiff({
      hunks: [
        {
          header: "@@ -1,3 +1,4 @@",
          old_start: 1,
          old_lines: 3,
          new_start: 1,
          new_lines: 4,
          lines: [
            { origin: " ", old_lineno: 1, new_lineno: 1, content: "unchanged" },
            { origin: "-", old_lineno: 2, new_lineno: null, content: "old" },
            { origin: "+", old_lineno: null, new_lineno: 2, content: "new" },
            { origin: "+", old_lineno: null, new_lineno: 3, content: "extra" },
            { origin: " ", old_lineno: 3, new_lineno: 4, content: "end" },
          ],
        },
      ],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("diff --git a/src/foo.ts b/src/foo.ts");
    expect(patch).toContain("--- a/src/foo.ts");
    expect(patch).toContain("+++ b/src/foo.ts");
    expect(patch).toContain("@@ -1,3 +1,4 @@");
    expect(patch).toContain(" unchanged");
    expect(patch).toContain("-old");
    expect(patch).toContain("+new");
    expect(patch).toContain("+extra");
    expect(patch).toContain(" end");
  });

  it("追加したファイルの patch を作る", () => {
    const diff = makeFileDiff({
      file: {
        path: "src/new-file.ts",
        old_path: null,
        status: "added",
        additions: 2,
        deletions: 0,
        is_binary: false,
        is_generated: false,
      },
      hunks: [
        {
          header: "@@ -0,0 +1,2 @@",
          old_start: 0,
          old_lines: 0,
          new_start: 1,
          new_lines: 2,
          lines: [
            { origin: "+", old_lineno: null, new_lineno: 1, content: "line1" },
            { origin: "+", old_lineno: null, new_lineno: 2, content: "line2" },
          ],
        },
      ],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("diff --git a/src/new-file.ts b/src/new-file.ts");
    expect(patch).toContain("new file mode 100644");
    expect(patch).toContain("--- /dev/null");
    expect(patch).toContain("+++ b/src/new-file.ts");
    expect(patch).toContain("+line1");
    expect(patch).toContain("+line2");
  });

  it("消したファイルの patch を作る", () => {
    const diff = makeFileDiff({
      file: {
        path: "src/old.ts",
        old_path: null,
        status: "deleted",
        additions: 0,
        deletions: 3,
        is_binary: false,
        is_generated: false,
      },
      hunks: [
        {
          header: "@@ -1,3 +0,0 @@",
          old_start: 1,
          old_lines: 3,
          new_start: 0,
          new_lines: 0,
          lines: [
            { origin: "-", old_lineno: 1, new_lineno: null, content: "a" },
            { origin: "-", old_lineno: 2, new_lineno: null, content: "b" },
            { origin: "-", old_lineno: 3, new_lineno: null, content: "c" },
          ],
        },
      ],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("diff --git a/src/old.ts b/src/old.ts");
    expect(patch).toContain("deleted file mode 100644");
    expect(patch).toContain("--- a/src/old.ts");
    expect(patch).toContain("+++ /dev/null");
    expect(patch).toContain("-a");
    expect(patch).toContain("-b");
    expect(patch).toContain("-c");
  });

  it("名前を変えたファイルの patch を作る", () => {
    const diff = makeFileDiff({
      file: {
        path: "src/clipboard.ts",
        old_path: "src/copy-utils.ts",
        status: "renamed",
        additions: 1,
        deletions: 1,
        is_binary: false,
        is_generated: false,
      },
      hunks: [
        {
          header: "@@ -1,1 +1,1 @@",
          old_start: 1,
          old_lines: 1,
          new_start: 1,
          new_lines: 1,
          lines: [
            { origin: "-", old_lineno: 1, new_lineno: null, content: "old name" },
            { origin: "+", old_lineno: null, new_lineno: 1, content: "new name" },
          ],
        },
      ],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("diff --git a/src/copy-utils.ts b/src/clipboard.ts");
    expect(patch).toContain("rename from src/copy-utils.ts");
    expect(patch).toContain("rename to src/clipboard.ts");
    expect(patch).toContain("--- a/src/copy-utils.ts");
    expect(patch).toContain("+++ b/src/clipboard.ts");
  });

  it("old_path が null なら、path を変更前のパスとして使う", () => {
    const diff = makeFileDiff({
      file: {
        path: "src/foo.ts",
        old_path: null,
        status: "modified",
        additions: 1,
        deletions: 0,
        is_binary: false,
        is_generated: false,
      },
      hunks: [],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("diff --git a/src/foo.ts b/src/foo.ts");
    expect(patch).toContain("--- a/src/foo.ts");
  });

  it("複数の hunk を含む patch を作る", () => {
    const diff = makeFileDiff({
      hunks: [
        {
          header: "@@ -1,2 +1,2 @@",
          old_start: 1,
          old_lines: 2,
          new_start: 1,
          new_lines: 2,
          lines: [
            { origin: "-", old_lineno: 1, new_lineno: null, content: "old1" },
            { origin: "+", old_lineno: null, new_lineno: 1, content: "new1" },
          ],
        },
        {
          header: "@@ -10,2 +10,2 @@",
          old_start: 10,
          old_lines: 2,
          new_start: 10,
          new_lines: 2,
          lines: [
            { origin: "-", old_lineno: 10, new_lineno: null, content: "old10" },
            { origin: "+", old_lineno: null, new_lineno: 10, content: "new10" },
          ],
        },
      ],
    });
    const patch = generateGitPatch(diff);
    expect(patch).toContain("@@ -1,2 +1,2 @@");
    expect(patch).toContain("@@ -10,2 +10,2 @@");
    expect(patch).toContain("-old1");
    expect(patch).toContain("+new1");
    expect(patch).toContain("-old10");
    expect(patch).toContain("+new10");
  });

  it("hunk が空でも、ヘッダーは作る", () => {
    const diff = makeFileDiff({ hunks: [] });
    const patch = generateGitPatch(diff);
    // ヘッダーだけがあり、hunk の中身はない
    expect(patch).toContain("diff --git");
    expect(patch).toContain("---");
    expect(patch).toContain("+++");
  });
});

// --- getContentCacheKey -----------------------------------------------------

describe("getContentCacheKey", () => {
  it("ファイル名と中身が同じなら、同じキーになる", () => {
    expect(getContentCacheKey("new", "src/a.ts", "const a = 1;")).toBe(
      getContentCacheKey("new", "src/a.ts", "const a = 1;"),
    );
  });

  it("中身が 1 文字でも変わると、別のキーになる", () => {
    expect(getContentCacheKey("new", "src/a.ts", "const a = 1;")).not.toBe(
      getContentCacheKey("new", "src/a.ts", "const a = 2;"),
    );
  });

  it("変更前と変更後、ファイル名の違いで、別のキーになる", () => {
    const keys = [
      getContentCacheKey("old", "src/a.ts", "x"),
      getContentCacheKey("new", "src/a.ts", "x"),
      getContentCacheKey("new", "src/b.ts", "x"),
    ];
    expect(new Set(keys).size).toBe(3);
  });
});

// --- toPierreDiff -----------------------------------------------------------

describe("toPierreDiff", () => {
  /** 5 行目を消して、最後に空の行を足した差分 */
  const hunk: DiffHunk = {
    header: "@@ -5,2 +5,2 @@",
    old_start: 5,
    old_lines: 2,
    new_start: 5,
    new_lines: 2,
    lines: [
      { origin: "-", old_lineno: 5, new_lineno: null, content: "5\n" },
      { origin: " ", old_lineno: 6, new_lineno: 5, content: "6\n" },
      { origin: "+", old_lineno: null, new_lineno: 6, content: "\n" },
    ],
  };
  const oldContent = "1\n2\n3\n4\n5\n6\n";
  const newContent = "1\n2\n3\n4\n6\n\n";

  it("git の差分の行だけを差分にし、ほかの行は全文から開けるようにする", () => {
    const diff = toPierreDiff(
      makeFileDiff({ hunks: [hunk], old_content: oldContent, new_content: newContent }),
    );
    expect(diff.isPartial).toBe(false);
    expect(diff.hunks).toHaveLength(1);
    expect(diff.hunks[0]).toMatchObject({ additionStart: 5, additionCount: 2, collapsedBefore: 4 });
    expect(diff.additionLines).toEqual(["1\n", "2\n", "3\n", "4\n", "6\n", "\n"]);
  });

  it("全文がないときと、差分の行が全文にないときは、差分の行だけにする", () => {
    for (const new_content of [null, "1\n2\n"]) {
      const old_content = new_content && oldContent;
      const diff = toPierreDiff(makeFileDiff({ hunks: [hunk], old_content, new_content }));
      expect(diff.isPartial).toBe(true);
      expect(diff.additionLines).toEqual(["6\n", "\n"]);
    }
  });

  it("中身か差分が変わったら、描いた結果を使い回さないようにキーも変える", () => {
    const key = (overrides: Partial<FileDiff>) =>
      toPierreDiff(
        makeFileDiff({ old_content: oldContent, new_content: newContent, ...overrides }),
      ).cacheKey;
    expect(key({})).toBe(key({}));
    expect(key({})).not.toBe(key({ new_content: "b\n" }));
    expect(key({})).not.toBe(key({ hunks: [hunk] }));
  });
});

// --- withReadableHunk -------------------------------------------------------

describe("withReadableHunk", () => {
  it("名前だけを変えたファイルを、すべての行を開ける形にする", () => {
    const contents = "a\nb\nc\n";
    const renamed = makeFileDiff({ old_content: contents, new_content: contents });
    renamed.file = { ...renamed.file, old_path: "src/old.ts", status: "renamed" };
    expect(toPierreDiff(renamed).unifiedLineCount).toBe(0);

    const readable = withReadableHunk(renamed);
    expect(hasChangedLines(readable)).toBe(false);
    const pierreDiff = toPierreDiff(readable);
    expect(pierreDiff.unifiedLineCount).toBe(3);
    expect(pierreDiff.hunks.map((hunk) => hunk.hunkContent.map(({ type }) => type))).toEqual([["context"]]);
  });

  it("変わった行があるファイルは、そのまま返す", () => {
    const hunk: DiffHunk = {
      header: "@@ -1,1 +1,1 @@",
      old_start: 1,
      old_lines: 1,
      new_start: 1,
      new_lines: 1,
      lines: [
        { origin: "-", old_lineno: 1, new_lineno: null, content: "a" },
        { origin: "+", old_lineno: null, new_lineno: 1, content: "b" },
      ],
    };
    const fileDiff = makeFileDiff({ hunks: [hunk], old_content: "a", new_content: "b" });
    expect(withReadableHunk(fileDiff)).toBe(fileDiff);
    expect(hasChangedLines(fileDiff)).toBe(true);
  });
});

// --- canOpenFullFile --------------------------------------------------------

describe("canOpenFullFile", () => {
  it("全文があるか、あとから読めるファイルを開ける", () => {
    const hunk: DiffHunk = {
      header: "@@ -1 +1 @@",
      old_start: 1,
      old_lines: 1,
      new_start: 1,
      new_lines: 1,
      lines: [],
    };
    const loaded = makeFileDiff({ hunks: [hunk], old_content: "a", new_content: "b" });
    expect(canOpenFullFile(loaded)).toBe(true);
    expect(canOpenFullFile({ ...loaded, old_content: null })).toBe(true);
    expect(canOpenFullFile({ ...loaded, old_content: null, new_content: null })).toBe(false);
    const file = { ...loaded.file, content_hash: "111" };
    expect(canOpenFullFile({ ...loaded, file, old_content: null, new_content: null })).toBe(true);
    // 名前だけを変えたファイルは開ける。中身が空のファイルは、読むものがない
    expect(canOpenFullFile({ ...loaded, hunks: [] })).toBe(true);
    expect(canOpenFullFile({ ...loaded, hunks: [], old_content: "", new_content: "" })).toBe(false);
    expect(canOpenFullFile({ ...loaded, file: { ...loaded.file, is_binary: true } })).toBe(false);
  });
});

// --- isNearDiff -------------------------------------------------------------

describe("isNearDiff", () => {
  it("差分の行から 45 行以内かを、変更前と変更後の行番号で別々に調べる", () => {
    const hunk: DiffHunk = {
      header: "@@ -100,2 +200,3 @@",
      old_start: 100,
      old_lines: 2,
      new_start: 200,
      new_lines: 3,
      lines: [],
    };
    const fileDiff = makeFileDiff({ hunks: [hunk], old_content: "a", new_content: "b" });
    const near = (side: "additions" | "deletions", diff = fileDiff) =>
      [54, 55, 100, 146, 147, 154, 155, 202, 247, 248].filter((line) => isNearDiff(diff, line, side));
    expect(near("deletions")).toEqual([55, 100, 146]);
    expect(near("additions")).toEqual([155, 202, 247]);

    // 全文がなければ、差分に出ている行だけ
    const partial = { ...fileDiff, old_content: null, new_content: null };
    expect(near("deletions", partial)).toEqual([100]);
    expect(near("additions", partial)).toEqual([202]);
  });
});
