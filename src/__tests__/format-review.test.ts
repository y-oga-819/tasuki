import { describe, it, expect } from "vitest";
import { formatSingleComment, formatReviewPrompt } from "../utils/format-review";
import { getStatusColor, getStatusLabel } from "../utils/diff-utils";
import type { ReviewComment, ReviewThread, DocComment } from "../types";

function makeComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: "c1",
    file_path: "src/App.tsx",
    line_start: 10,
    start_side: "additions",
    line_end: 10,
    end_side: "additions",
    code_snippet: "const x = 1;",
    body: "This should be a constant.",
    type: "comment",
    created_at: 1700000000,
    author: "human",
    ...overrides,
  };
}

function makeThread(overrides: Partial<ReviewThread> = {}, rootOverrides: Partial<ReviewComment> = {}): ReviewThread {
  return {
    root: makeComment(rootOverrides),
    replies: [],
    resolved: false,
    resolved_at: null,
    ...overrides,
  };
}

function makeDocComment(overrides: Partial<DocComment> = {}): DocComment {
  return {
    id: "d1",
    file_path: "docs/architecture.md",
    section: "Overview",
    body: "This section needs more detail.",
    type: "comment",
    created_at: 1700000000,
    author: "human",
    resolved: false,
    resolved_at: null,
    ...overrides,
  };
}

describe("getStatusColor と getStatusLabel", () => {
  it("決まった状態には、色と記号の両方がある", () => {
    // 同じ状態に、色と記号の両方があることを確かめる
    for (const status of ["added", "deleted", "modified", "renamed"]) {
      expect(getStatusColor(status)).toMatch(/^var\(--color-/);
      expect(getStatusLabel(status)).toMatch(/^[A-Z]$/);
    }
  });

  it("知らない状態には、既定の値を返す", () => {
    expect(getStatusColor("unknown")).toBe("var(--color-text-secondary)");
    expect(getStatusLabel("unknown")).toBe("?");
  });
});

describe("formatSingleComment", () => {
  it("行番号、コード、本文を含む形にする", () => {
    const result = formatSingleComment(makeComment());
    expect(result).toBe(
      "src/App.tsx:L10\n> const x = 1;\n\nThis should be a constant.",
    );
  });

  it("複数行の範囲は、L10-15 の形にする", () => {
    const result = formatSingleComment(makeComment({ line_start: 10, line_end: 15 }));
    expect(result).toContain("src/App.tsx:L10-15");
  });

  it("変更前の行には、(old) を付ける", () => {
    const old = { start_side: "deletions", end_side: "deletions" } as const;
    expect(formatSingleComment(makeComment(old))).toContain("src/App.tsx:L10 (old)\n");
    expect(formatReviewPrompt([makeThread({}, old)], [], "reviewing")).toContain("- L10 (old)\n");
  });

  it("code_snippet が空なら、コードの引用を省く", () => {
    const result = formatSingleComment(makeComment({ code_snippet: "" }));
    expect(result).toBe("src/App.tsx:L10\n\nThis should be a constant.");
  });
});

describe("formatReviewPrompt", () => {
  it("スレッド1つを整形する", () => {
    const result = formatReviewPrompt([makeThread()], [], "reviewing");
    expect(result).toContain("## Review Result: Comments");
    expect(result).toContain("### src/App.tsx");
    expect(result).toContain("- L10");
    expect(result).toContain("  > const x = 1;");
    expect(result).toContain("  This should be a constant.");
  });

  it("複数のスレッドを、ファイルごとにまとめる", () => {
    const threads = [
      makeThread({}, { id: "c1", file_path: "src/App.tsx", body: "Comment 1" }),
      makeThread({}, { id: "c2", file_path: "src/utils.ts", body: "Comment 2" }),
      makeThread({}, { id: "c3", file_path: "src/App.tsx", body: "Comment 3" }),
    ];
    const result = formatReviewPrompt(threads, [], "reviewing");

    const appIdx = result.indexOf("### src/App.tsx");
    const utilsIdx = result.indexOf("### src/utils.ts");
    expect(appIdx).toBeGreaterThan(-1);
    expect(utilsIdx).toBeGreaterThan(-1);
    expect(result).toContain("Comment 1");
    expect(result).toContain("Comment 2");
    expect(result).toContain("Comment 3");
  });

  it("スレッドの返信を含める", () => {
    const thread = makeThread({
      replies: [
        makeComment({ id: "r1", body: "Fixed it.", author: "claude" }),
      ],
    });
    const result = formatReviewPrompt([thread], [], "reviewing");
    expect(result).toContain("↳ Fixed it. — claude");
  });

  it("解決済みのスレッドに、印を付ける", () => {
    const thread = makeThread({ resolved: true, resolved_at: 123 });
    const result = formatReviewPrompt([thread], [], "reviewing");
    expect(result).toContain("✓ Resolved");
  });

  it("docComments を含める", () => {
    const docComment = makeDocComment();
    const result = formatReviewPrompt([], [docComment], "reviewing");
    expect(result).toContain("### docs/architecture.md");
    expect(result).toContain("Overview: This section needs more detail.");
  });

  it("status=approved では、見出しが Approve になり、LGTM のまとめが付く", () => {
    const result = formatReviewPrompt([makeThread()], [], "approved");
    expect(result).toContain("## Review Result: Approve");
    expect(result).toContain("### Summary");
    expect(result).toContain("LGTM");
  });

  it("status=rejected では、見出しが Request Changes になる", () => {
    const result = formatReviewPrompt([makeThread()], [], "rejected");
    expect(result).toContain("## Review Result: Request Changes");
    expect(result).toContain("### Summary");
    expect(result).toContain("Please address the above comments");
  });

  it("status=null では、見出しが Comments になり、まとめは付かない", () => {
    const result = formatReviewPrompt([makeThread()], [], "reviewing");
    expect(result).toContain("## Review Result: Comments");
    expect(result).not.toContain("### Summary");
  });
});
