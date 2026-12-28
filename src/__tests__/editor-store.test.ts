import { describe, it, expect, beforeEach } from "vitest";
import { useEditorStore } from "../store/editorStore";
import type { CommentFormTarget } from "../store/editorStore";

beforeEach(() => {
  useEditorStore.setState({
    lineSelection: null,
    commentFormTarget: null,
    commentDraft: "",
    parkedCommentForms: {},
    searchQuery: "",
    searchMatches: 0,
  });
});

describe("useEditorStore", () => {
  it("has correct initial state", () => {
    const s = useEditorStore.getState();
    expect(s.lineSelection).toBeNull();
    expect(s.commentFormTarget).toBeNull();
    expect(s.searchQuery).toBe("");
    expect(s.searchMatches).toBe(0);
  });

  it("setLineSelection sets unified selection object", () => {
    const range = { start: 10, end: 15 };
    useEditorStore.getState().setLineSelection(range, "src/foo.ts");
    const s = useEditorStore.getState();
    expect(s.lineSelection).toEqual({ file: "src/foo.ts", range });
  });

  it("setLineSelection returns null when file is not provided", () => {
    useEditorStore.getState().setLineSelection({ start: 1, end: 1 });
    expect(useEditorStore.getState().lineSelection).toBeNull();
  });

  it("setLineSelection clears selection with null", () => {
    useEditorStore.getState().setLineSelection({ start: 5, end: 10 }, "src/foo.ts");
    useEditorStore.getState().setLineSelection(null);
    const s = useEditorStore.getState();
    expect(s.lineSelection).toBeNull();
  });

  it("setSearchQuery persists search state across calls", () => {
    useEditorStore.getState().setSearchQuery("hello");
    expect(useEditorStore.getState().searchQuery).toBe("hello");
    useEditorStore.getState().setSearchQuery("");
    expect(useEditorStore.getState().searchQuery).toBe("");
  });

  it("setSearchMatches updates match count", () => {
    useEditorStore.getState().setSearchMatches(42);
    expect(useEditorStore.getState().searchMatches).toBe(42);
  });

  it("setCommentFormTarget sets and clears target", () => {
    const target: CommentFormTarget = {
      filePath: "src/App.tsx",
      lineNumber: 10,
      side: "additions",
      selectionStart: 10,
      selectionEnd: 15,
    };
    useEditorStore.getState().setCommentFormTarget(target);
    expect(useEditorStore.getState().commentFormTarget).toEqual(target);

    useEditorStore.getState().setCommentFormTarget(null);
    expect(useEditorStore.getState().commentFormTarget).toBeNull();
  });

  describe("差分を切り替えたときのコメントの入力欄", () => {
    const target: CommentFormTarget = {
      filePath: "src/App.tsx",
      lineNumber: 10,
      side: "additions",
      selectionStart: 10,
      selectionEnd: 10,
    };
    const form = () => {
      const { commentFormTarget, commentDraft } = useEditorStore.getState();
      return { target: commentFormTarget, draft: commentDraft };
    };
    const { setCommentFormTarget, setCommentDraft, switchCommentForm } =
      useEditorStore.getState();

    it("別の差分では閉じ、元の差分に戻ると書きかけの文字ごと戻る", () => {
      setCommentFormTarget(target);
      setCommentDraft("書きかけ");
      switchCommentForm("all", "staged");
      expect(form()).toEqual({ target: null, draft: "" });
      switchCommentForm("staged", "all");
      expect(form()).toEqual({ target, draft: "書きかけ" });
    });

    it("差分ごとに別の書きかけを持てる", () => {
      const other = { ...target, lineNumber: 3 };
      setCommentFormTarget(target);
      setCommentDraft("All の書きかけ");
      switchCommentForm("all", "staged");
      setCommentFormTarget(other);
      setCommentDraft("Staged の書きかけ");
      switchCommentForm("staged", "all");
      expect(form()).toEqual({ target, draft: "All の書きかけ" });
      switchCommentForm("all", "staged");
      expect(form()).toEqual({ target: other, draft: "Staged の書きかけ" });
    });

    it("送信か取り消しで閉じた入力欄は、切り替えても戻らない", () => {
      setCommentFormTarget(target);
      setCommentDraft("送信した文字");
      setCommentFormTarget(null);
      switchCommentForm("all", "staged");
      switchCommentForm("staged", "all");
      expect(form()).toEqual({ target: null, draft: "" });
    });

    it("同じ差分を選び直しても、入力欄はそのまま", () => {
      setCommentFormTarget(target);
      setCommentDraft("書きかけ");
      switchCommentForm("all", "all");
      expect(form()).toEqual({ target, draft: "書きかけ" });
    });
  });
});
