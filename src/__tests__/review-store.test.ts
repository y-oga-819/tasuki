import { describe, it, expect, beforeEach, vi } from "vitest";
import { useReviewStore } from "../store/reviewStore";
import type { ReviewComment, DocComment } from "../types";

function makeComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: "c1",
    file_path: "src/App.tsx",
    line_start: 10,
    start_side: "additions",
    line_end: 10,
    end_side: "additions",
    code_snippet: "const x = 1;",
    body: "Fix this.",
    type: "comment",
    created_at: 1700000000,
    author: "human",
    ...overrides,
  };
}

function makeDocComment(overrides: Partial<DocComment> = {}): DocComment {
  return {
    id: "d1",
    file_path: "docs/architecture.md",
    section: "Overview",
    body: "Needs more detail.",
    type: "comment",
    created_at: 1700000000,
    author: "human",
    resolved: false,
    resolved_at: null,
    ...overrides,
  };
}

beforeEach(() => {
  useReviewStore.setState({
    threads: new Map(),
    docComments: [],
    status: "reviewing",
    gateStatus: "none",
  });
});

describe("useReviewStore - スレッド", () => {
  it("addThread で、ファイルにスレッドを作る", () => {
    const root = makeComment();
    useReviewStore.getState().addThread("src/App.tsx", root);
    const threads = useReviewStore.getState().getFileThreads("src/App.tsx");
    expect(threads).toHaveLength(1);
    expect(threads[0].root.id).toBe("c1");
    expect(threads[0].replies).toHaveLength(0);
    expect(threads[0].resolved).toBe(false);
  });

  it("addThread は、スレッドをファイルごとにまとめる", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addThread("src/utils.ts", makeComment({ id: "c2", file_path: "src/utils.ts" }));
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c3" }));

    expect(useReviewStore.getState().getFileThreads("src/App.tsx")).toHaveLength(2);
    expect(useReviewStore.getState().getFileThreads("src/utils.ts")).toHaveLength(1);
  });

  it("getFileThreads は、スレッドのないファイルに空の配列を返す", () => {
    const threads = useReviewStore.getState().getFileThreads("nonexistent.ts");
    expect(threads).toHaveLength(0);
  });

  it("getAllThreads は、すべてのスレッドを1つの配列で返す", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addThread("src/utils.ts", makeComment({ id: "c2", file_path: "src/utils.ts" }));
    const all = useReviewStore.getState().getAllThreads();
    expect(all).toHaveLength(2);
  });

  it("removeThread で、指定した id のスレッドを消す", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c2" }));
    useReviewStore.getState().removeThread("c1");
    expect(useReviewStore.getState().getFileThreads("src/App.tsx")).toHaveLength(1);
    expect(useReviewStore.getState().getFileThreads("src/App.tsx")[0].root.id).toBe("c2");
  });

  it("removeThread で最後のスレッドを消すと、ファイルの項目も消える", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().removeThread("c1");
    expect(useReviewStore.getState().threads.has("src/App.tsx")).toBe(false);
  });

  it("removeThread は、存在しない id では何もしない", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().removeThread("nonexistent");
    expect(useReviewStore.getState().getFileThreads("src/App.tsx")).toHaveLength(1);
  });

  it("resolveThread で、resolved が true になり、resolved_at が入る", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().resolveThread("c1");

    const thread = useReviewStore.getState().getFileThreads("src/App.tsx")[0];
    expect(thread.resolved).toBe(true);
    expect(thread.resolved_at).toBeTypeOf("number");
  });

  it("resolveFiles で、そのファイルの指摘だけが解決になり、取り消すと戻る", () => {
    const store = useReviewStore.getState;
    store().addThread("src/App.tsx", makeComment({ id: "c1" }));
    store().addThread("src/App.tsx", makeComment({ id: "c2" }));
    store().addThread("src/other.ts", makeComment({ id: "c3", file_path: "src/other.ts" }));
    const resolved = () => store().getAllThreads().filter((t) => t.resolved).map((t) => t.root.id);

    // 先に 1 件ずつ解決にした指摘は、承認を取り消しても戻さない
    vi.spyOn(Date, "now").mockReturnValueOnce(1);
    store().resolveThread("c1");
    expect(resolved()).toEqual(["c1"]);

    store().resolveFiles(["src/App.tsx"]);
    expect(resolved()).toEqual(["c1", "c2"]);
    store().reopenLastResolved();
    expect(resolved()).toEqual(["c1"]);
  });

  it("unresolveThread で、resolved が false に戻る", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().resolveThread("c1");
    useReviewStore.getState().unresolveThread("c1");

    const thread = useReviewStore.getState().getFileThreads("src/App.tsx")[0];
    expect(thread.resolved).toBe(false);
    expect(thread.resolved_at).toBeNull();
  });

  it("addReply で、スレッドに返信を足す", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addReply("c1", "Fixed it.");

    const thread = useReviewStore.getState().getFileThreads("src/App.tsx")[0];
    expect(thread.replies).toHaveLength(1);
    expect(thread.replies[0].body).toBe("Fixed it.");
    expect(thread.replies[0].author).toBe("human");
  });

  it("addReply で、書いた人を指定できる", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addReply("c1", "Auto-fixed.", "claude");

    const reply = useReviewStore.getState().getFileThreads("src/App.tsx")[0].replies[0];
    expect(reply.author).toBe("claude");
  });

  it("addReply は、存在しないスレッドでは何もしない", () => {
    useReviewStore.getState().addThread("src/App.tsx", makeComment({ id: "c1" }));
    useReviewStore.getState().addReply("nonexistent", "Hello");
    const thread = useReviewStore.getState().getFileThreads("src/App.tsx")[0];
    expect(thread.replies).toHaveLength(0);
  });

  it("setThreads で、すべてのスレッドを渡した配列に入れ替える", () => {
    const threads = [
      { root: makeComment({ id: "c1" }), replies: [], resolved: false, resolved_at: null },
      { root: makeComment({ id: "c2", file_path: "src/utils.ts" }), replies: [], resolved: true, resolved_at: 123 },
    ];
    useReviewStore.getState().setThreads(threads);

    expect(useReviewStore.getState().getFileThreads("src/App.tsx")).toHaveLength(1);
    expect(useReviewStore.getState().getFileThreads("src/utils.ts")).toHaveLength(1);
    expect(useReviewStore.getState().getFileThreads("src/utils.ts")[0].resolved).toBe(true);
  });
});

describe("useReviewStore - ドキュメントへのコメント", () => {
  it("addDocComment で、コメントを足す", () => {
    useReviewStore.getState().addDocComment(makeDocComment());
    expect(useReviewStore.getState().docComments).toHaveLength(1);
    expect(useReviewStore.getState().docComments[0].id).toBe("d1");
  });

  it("removeDocComment で、指定した id のコメントを消す", () => {
    useReviewStore.getState().addDocComment(makeDocComment({ id: "d1" }));
    useReviewStore.getState().addDocComment(makeDocComment({ id: "d2" }));
    useReviewStore.getState().removeDocComment("d1");
    expect(useReviewStore.getState().docComments).toHaveLength(1);
    expect(useReviewStore.getState().docComments[0].id).toBe("d2");
  });

  it("resolveDocComment で、resolved が true になり、resolved_at が入る", () => {
    useReviewStore.getState().addDocComment(makeDocComment({ id: "d1" }));
    useReviewStore.getState().resolveDocComment("d1");

    const resolved = useReviewStore.getState().docComments[0];
    expect(resolved.resolved).toBe(true);
    expect(resolved.resolved_at).toBeTypeOf("number");
  });

  it("unresolveDocComment で、resolved が false に戻る", () => {
    useReviewStore.getState().addDocComment(makeDocComment({ id: "d1" }));
    useReviewStore.getState().resolveDocComment("d1");
    useReviewStore.getState().unresolveDocComment("d1");

    const comment = useReviewStore.getState().docComments[0];
    expect(comment.resolved).toBe(false);
    expect(comment.resolved_at).toBeNull();
  });

  it("setDocComments で、コメントの配列をすべて入れ替える", () => {
    const docComments = [makeDocComment({ id: "d1" }), makeDocComment({ id: "d2" })];
    useReviewStore.getState().setDocComments(docComments);
    expect(useReviewStore.getState().docComments).toHaveLength(2);
  });
});

describe("useReviewStore - レビューの状態と gate", () => {
  it("setStatus で、レビューの状態を変える", () => {
    useReviewStore.getState().setStatus("approved");
    expect(useReviewStore.getState().status).toBe("approved");

    useReviewStore.getState().setStatus("rejected");
    expect(useReviewStore.getState().status).toBe("rejected");

    useReviewStore.getState().setStatus("reviewing");
    expect(useReviewStore.getState().status).toBe("reviewing");
  });

  it("setGateStatus で、gate の状態を変える", () => {
    useReviewStore.getState().setGateStatus("approved");
    expect(useReviewStore.getState().gateStatus).toBe("approved");
  });
});
