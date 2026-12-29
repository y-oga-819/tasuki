import { describe, it, expect } from "vitest";
import { addLineHighlights, previewRange } from "../utils/code-preview";

describe("previewRange", () => {
  it("呼び出し元は、呼んでいる行を highlight して前後10行を出す", () => {
    expect(previewRange({ line: 20, call_lines: [74, 80] }, 200)).toEqual({
      start: 64,
      end: 91,
      highlights: [74, 80],
    });
  });

  it("呼んでいる行がなければ、関数の先頭の行を highlight する", () => {
    expect(previewRange({ line: 20, call_lines: [] }, 200).highlights).toEqual([20]);
  });

  it("ファイルの先頭と末尾をはみ出さない", () => {
    expect(previewRange({ line: 3, call_lines: [] }, 8)).toMatchObject({ start: 0, end: 8 });
  });
});

describe("addLineHighlights", () => {
  it("指定した行だけに印を付ける", () => {
    const line = '<span class="line">';
    const marked = '<span class="line" data-highlight="true">';
    expect(addLineHighlights(line + line + line, [0, 2])).toBe(marked + line + marked);
  });
});
