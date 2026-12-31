import { describe, it, expect, beforeEach, vi } from "vitest";
import { extractChangedFiles, useInspectorStore } from "../store/inspectorStore";
import type { DiffResult, MethodInspectionResult } from "../types";
import { lspAnalyzeDiff } from "../utils/tauri-api";

// 中身は本物のまま、呼ばれた回数を数え、失敗も起こせるようにする
vi.mock("../utils/tauri-api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../utils/tauri-api")>();
  return { ...original, lspAnalyzeDiff: vi.fn(original.lspAnalyzeDiff) };
});

function makeMockDiffResult(files: Array<{
  path: string;
  lines: Array<{ origin: "+" | "-" | " "; old_lineno: number | null; new_lineno: number | null }>;
}>): DiffResult {
  return {
    files: files.map((f) => ({
      file: {
        path: f.path,
        old_path: null,
        status: "modified" as const,
        additions: f.lines.filter((l) => l.origin === "+").length,
        deletions: f.lines.filter((l) => l.origin === "-").length,
        is_binary: false,
        is_generated: false,
      },
      hunks: [
        {
          header: "@@ -1,10 +1,10 @@",
          old_start: 1,
          old_lines: 10,
          new_start: 1,
          new_lines: 10,
          lines: f.lines.map((l) => ({
            origin: l.origin,
            old_lineno: l.old_lineno,
            new_lineno: l.new_lineno,
            content: "mock line content",
          })),
        },
      ],
      old_content: null,
      new_content: null,
    })),
    stats: { files_changed: files.length, additions: 0, deletions: 0 },
  };
}

beforeEach(() => {
  vi.mocked(lspAnalyzeDiff).mockClear();
  useInspectorStore.setState({
    methods: [],
    analyzing: false,
    progress: { done: 0, total: 0 },
    error: null,
    analyzedDiffId: null,
  });
});

describe("useInspectorStore", () => {
  it("最初は、何も調べていない状態になっている", () => {
    const s = useInspectorStore.getState();
    expect(s.methods).toEqual([]);
    expect(s.analyzing).toBe(false);
    expect(s.progress).toEqual({ done: 0, total: 0 });
    expect(s.error).toBeNull();
  });

  it("analyzeAll で調べると、変わった関数が入り、調べ終わった状態になる", async () => {
    const diffResult = makeMockDiffResult([
      {
        path: "src/app.ts",
        lines: [
          { origin: "+", old_lineno: null, new_lineno: 5 },
          { origin: "+", old_lineno: null, new_lineno: 6 },
        ],
      },
    ]);

    // lspAnalyzeDiff のモックが返す結果が入る
    await useInspectorStore.getState().analyzeAll(diffResult);

    const s = useInspectorStore.getState();
    expect(s.analyzing).toBe(false);
    expect(s.methods.length).toBeGreaterThan(0);
    // 画面のカードに使う項目も足されている
    for (const m of s.methods) {
      expect(m.definitionHtml).toBeNull();
      expect(m.collapsed).toBe(false);
      expect(m.name).toBeTruthy();
      expect(m.file_path).toBeTruthy();
    }
  });

  it("差分が空なら、analyzeAll は何も入れない", async () => {
    const diffResult: DiffResult = {
      files: [],
      stats: { files_changed: 0, additions: 0, deletions: 0 },
    };

    await useInspectorStore.getState().analyzeAll(diffResult);

    const s = useInspectorStore.getState();
    expect(s.analyzing).toBe(false);
    expect(s.methods).toEqual([]);
    expect(s.error).toBeNull();
  });

  it("失敗したあとは、同じ差分でも retry で調べ直せる", async () => {
    const diffResult = makeMockDiffResult([
      { path: "src/app.ts", lines: [{ origin: "+", old_lineno: null, new_lineno: 5 }] },
    ]);
    vi.mocked(lspAnalyzeDiff).mockRejectedValueOnce("LSP error: rust-analyzer stopped");
    await useInspectorStore.getState().analyzeAll(diffResult);
    expect(useInspectorStore.getState().error).toContain("stopped");

    await useInspectorStore.getState().retry(diffResult);
    expect(useInspectorStore.getState().error).toBeNull();
    expect(useInspectorStore.getState().methods.length).toBeGreaterThan(0);
  });

  it("調べられない言語があったら、ほかの言語の結果と、理由の両方を出す", async () => {
    const { methods } = await lspAnalyzeDiff([]);
    vi.mocked(lspAnalyzeDiff).mockResolvedValueOnce({ methods, errors: ["gopls was not found", "rust-analyzer stopped"] });
    const diffResult = makeMockDiffResult([
      { path: "src/app.ts", lines: [{ origin: "+", old_lineno: null, new_lineno: 5 }] },
    ]);

    await useInspectorStore.getState().analyzeAll(diffResult);

    expect(useInspectorStore.getState().methods).toHaveLength(methods.length);
    expect(useInspectorStore.getState().error).toBe("gopls was not found\nrust-analyzer stopped");
  });

  it("toggleCollapse で、関数のカードを開け閉めする", async () => {
    // 関数を 1 つ入れておく
    const method: MethodInspectionResult = {
      name: "foo",
      file_path: "test.ts",
      start_line: 1,
      end_line: 5,
      changed_lines: [3],
      change_type: "added",
      definition_code: "function foo() {}",
      callers: [],
      callees: [],
      hover_info: null,
      used_by: [],
      used_indirectly_by: [],
      has_unchecked_users: false,
    };
    useInspectorStore.setState({
      methods: [{ ...method, definitionHtml: null, collapsed: false, unfolded: false }],
    });

    useInspectorStore.getState().toggleCollapse(0);
    expect(useInspectorStore.getState().methods[0].collapsed).toBe(true);

    useInspectorStore.getState().toggleCollapse(0);
    expect(useInspectorStore.getState().methods[0].collapsed).toBe(false);
  });

  it("toggleCollapse は、範囲の外の番号では何もしない", () => {
    useInspectorStore.setState({ methods: [] });
    // 例外が出ないことを確かめる
    useInspectorStore.getState().toggleCollapse(99);
    expect(useInspectorStore.getState().methods).toEqual([]);
  });

  it("setDefinitionHtml で、指定した関数の HTML だけを変える", () => {
    const method: MethodInspectionResult = {
      name: "bar",
      file_path: "test.ts",
      start_line: 10,
      end_line: 20,
      changed_lines: [15],
      change_type: "modified",
      definition_code: "function bar() {}",
      callers: [],
      callees: [],
      hover_info: null,
      used_by: [],
      used_indirectly_by: [],
      has_unchecked_users: false,
    };
    useInspectorStore.setState({
      methods: [{ ...method, definitionHtml: null, collapsed: false, unfolded: false }],
    });

    useInspectorStore.getState().setDefinitionHtml(0, "<pre>highlighted</pre>");
    expect(useInspectorStore.getState().methods[0].definitionHtml).toBe("<pre>highlighted</pre>");
  });

  it("updateMethodCallers で、呼び出し元と呼び出し先を変える", () => {
    const method: MethodInspectionResult = {
      name: "baz",
      file_path: "test.ts",
      start_line: 1,
      end_line: 5,
      changed_lines: [2],
      change_type: "deleted",
      definition_code: "function baz() {}",
      callers: [],
      callees: [],
      hover_info: null,
      used_by: [],
      used_indirectly_by: [],
      has_unchecked_users: false,
    };
    useInspectorStore.setState({
      methods: [{ ...method, definitionHtml: null, collapsed: false, unfolded: false }],
    });

    const newCallers = [
      { name: "caller1", kind: "function", file_path: "a.ts", line: 1, character: 0, code_snippet: "", call_lines: [] },
    ];
    const newCallees = [
      { name: "callee1", kind: "function", file_path: "b.ts", line: 5, character: 0, code_snippet: "", call_lines: [] },
    ];

    useInspectorStore.getState().updateMethodCallers(0, newCallers, newCallees);

    const m = useInspectorStore.getState().methods[0];
    expect(m.callers).toEqual(newCallers);
    expect(m.callees).toEqual(newCallees);
  });

  it("updateProgress で、進み具合を変える", () => {
    useInspectorStore.getState().updateProgress({ done: 3, total: 10 });
    expect(useInspectorStore.getState().progress).toEqual({ done: 3, total: 10 });
  });

  it("reset で、最初の状態に戻る", async () => {
    // 状態を変えておく
    const method: MethodInspectionResult = {
      name: "x",
      file_path: "x.ts",
      start_line: 1,
      end_line: 2,
      changed_lines: [1],
      change_type: "added",
      definition_code: "",
      callers: [],
      callees: [],
      hover_info: null,
      used_by: [],
      used_indirectly_by: [],
      has_unchecked_users: false,
    };
    useInspectorStore.setState({
      methods: [{ ...method, definitionHtml: null, collapsed: false, unfolded: false }],
      analyzing: false,
      progress: { done: 5, total: 10 },
      error: "some error",
    });

    useInspectorStore.getState().reset();

    const s = useInspectorStore.getState();
    expect(s.methods).toEqual([]);
    expect(s.analyzing).toBe(false);
    expect(s.progress).toEqual({ done: 0, total: 0 });
    expect(s.error).toBeNull();
  });
});

describe("差分が新しくなったとき", () => {
  /** src/app.ts に1行足した差分。取り直した差分のように、呼ぶたびに別のオブジェクトを返す */
  const diffWith = (content: string): DiffResult => {
    const diffResult = makeMockDiffResult([
      { path: "src/app.ts", lines: [{ origin: "+", old_lineno: null, new_lineno: 5 }] },
    ]);
    diffResult.files[0].hunks[0].lines[0].content = content;
    return diffResult;
  };

  it("変わったファイルが同じでも、中身が変わったら調べ直す", async () => {
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    await useInspectorStore.getState().analyzeAll(diffWith("return 2;"));

    expect(lspAnalyzeDiff).toHaveBeenCalledTimes(2);
  });

  it("中身が同じなら調べ直さない", async () => {
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));

    expect(lspAnalyzeDiff).toHaveBeenCalledTimes(1);
  });

  it("調べ直すあいだは前の結果を残し、閉じたカードは閉じたままにする", async () => {
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    const before = useInspectorStore.getState().methods.length;
    useInspectorStore.getState().toggleCollapse(1);

    const analysis = useInspectorStore.getState().analyzeAll(diffWith("return 2;"));
    expect(useInspectorStore.getState().analyzing).toBe(true);
    expect(useInspectorStore.getState().methods).toHaveLength(before);

    await analysis;
    const { methods } = useInspectorStore.getState();
    expect(methods.map((m) => m.collapsed)).toEqual(methods.map((_, i) => i === 1));
  });

  it("図で開いた組の関数は、調べ直しても、開いたままにする", async () => {
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    useInspectorStore.getState().setUnfolded([1, 2], true);
    useInspectorStore.getState().setUnfolded([2], false);

    await useInspectorStore.getState().analyzeAll(diffWith("return 2;"));
    const { methods } = useInspectorStore.getState();
    expect(methods.map((m) => m.unfolded)).toEqual(methods.map((_, i) => i === 1));
  });

  it("同じファイルに同じ名前の関数があっても、開いた組だけを、開いたままにする", async () => {
    const { methods } = await lspAnalyzeDiff([]);
    const result = { methods: [10, 20].map((start_line) => ({ ...methods[0], name: "new", start_line })), errors: [] };
    vi.mocked(lspAnalyzeDiff).mockResolvedValueOnce(result).mockResolvedValueOnce(result);

    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    useInspectorStore.getState().setUnfolded([1], true);
    await useInspectorStore.getState().analyzeAll(diffWith("return 2;"));
    expect(useInspectorStore.getState().methods.map((m) => m.unfolded)).toEqual([false, true]);
  });

  it("失敗したら前の結果を消し、同じ差分を続けて調べない", async () => {
    await useInspectorStore.getState().analyzeAll(diffWith("return 1;"));
    vi.mocked(lspAnalyzeDiff).mockRejectedValueOnce(new Error("no server"));

    await useInspectorStore.getState().analyzeAll(diffWith("return 2;"));
    await useInspectorStore.getState().analyzeAll(diffWith("return 2;"));

    expect(lspAnalyzeDiff).toHaveBeenCalledTimes(2);
    expect(useInspectorStore.getState().error).toBe("no server");
    expect(useInspectorStore.getState().methods).toEqual([]);
  });
});

describe("analyzeAll に渡した差分から、変わったファイルを取り出す", () => {
  it("変わった行のないファイルは除く", async () => {
    const diffResult = makeMockDiffResult([
      {
        path: "src/unchanged.ts",
        lines: [
          { origin: " ", old_lineno: 1, new_lineno: 1 },
          { origin: " ", old_lineno: 2, new_lineno: 2 },
        ],
      },
    ]);

    await useInspectorStore.getState().analyzeAll(diffResult);

    // 変わった行がないので、何も調べずに終わる
    const s = useInspectorStore.getState();
    expect(s.analyzing).toBe(false);
    expect(s.methods).toEqual([]);
  });

  it("足した行と消した行が混ざっていても、エラーにならない", async () => {
    const diffResult = makeMockDiffResult([
      {
        path: "src/mixed.ts",
        lines: [
          { origin: "+", old_lineno: null, new_lineno: 10 },
          { origin: "-", old_lineno: 5, new_lineno: null },
          { origin: " ", old_lineno: 6, new_lineno: 11 },
          { origin: "+", old_lineno: null, new_lineno: 12 },
        ],
      },
    ]);

    // 取り出した行が lspAnalyzeDiff に渡る。
    // モックはいつも同じ結果を返すので、ここではエラーにならないことだけを確かめる
    await useInspectorStore.getState().analyzeAll(diffResult);

    const s = useInspectorStore.getState();
    expect(s.analyzing).toBe(false);
    expect(s.error).toBeNull();
  });
});

describe("extractChangedFiles", () => {
  it("消えた行を、新しいファイルで次に来る行の番号で表す", () => {
    const diffResult = makeMockDiffResult([
      {
        path: "src/app.ts",
        lines: [
          { origin: " ", old_lineno: 40, new_lineno: 10 },
          { origin: "-", old_lineno: 41, new_lineno: null },
          { origin: "-", old_lineno: 42, new_lineno: null },
          { origin: "+", old_lineno: null, new_lineno: 11 },
          { origin: " ", old_lineno: 43, new_lineno: 12 },
          { origin: "-", old_lineno: 44, new_lineno: null },
        ],
      },
    ]);

    // 0始まりなので、新しい11行目は10
    expect(extractChangedFiles(diffResult)).toEqual([
      { file_path: "src/app.ts", added_lines: [10], deleted_lines: [10, 12] },
    ]);
  });

  it("消えたファイルは、もう読めないので渡さない", () => {
    const diffResult = makeMockDiffResult([
      { path: "src/old.ts", lines: [{ origin: "-", old_lineno: 1, new_lineno: null }] },
      { path: "src/app.ts", lines: [{ origin: "+", old_lineno: null, new_lineno: 1 }] },
    ]);
    diffResult.files[0].file.status = "deleted";

    expect(extractChangedFiles(diffResult).map((f) => f.file_path)).toEqual(["src/app.ts"]);
  });
});
