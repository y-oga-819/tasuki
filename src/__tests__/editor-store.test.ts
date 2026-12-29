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
  it("初期状態が正しい", () => {
    const s = useEditorStore.getState();
    expect(s.lineSelection).toBeNull();
    expect(s.commentFormTarget).toBeNull();
    expect(s.searchQuery).toBe("");
    expect(s.searchMatches).toBe(0);
  });

  it("setLineSelection で、ファイルと範囲を1つにまとめて入れる", () => {
    const range = { start: 10, end: 15 };
    useEditorStore.getState().setLineSelection(range, "src/foo.ts");
    const s = useEditorStore.getState();
    expect(s.lineSelection).toEqual({ file: "src/foo.ts", range });
  });

  it("setLineSelection にファイルを渡さないと、選択は null になる", () => {
    useEditorStore.getState().setLineSelection({ start: 1, end: 1 });
    expect(useEditorStore.getState().lineSelection).toBeNull();
  });

  it("setLineSelection に null を渡すと、選択が消える", () => {
    useEditorStore.getState().setLineSelection({ start: 5, end: 10 }, "src/foo.ts");
    useEditorStore.getState().setLineSelection(null);
    const s = useEditorStore.getState();
    expect(s.lineSelection).toBeNull();
  });

  it("setSearchQuery で、検索する文字を入れたり消したりする", () => {
    useEditorStore.getState().setSearchQuery("hello");
    expect(useEditorStore.getState().searchQuery).toBe("hello");
    useEditorStore.getState().setSearchQuery("");
    expect(useEditorStore.getState().searchQuery).toBe("");
  });

  it("setSearchMatches で、一致した件数を変える", () => {
    useEditorStore.getState().setSearchMatches(42);
    expect(useEditorStore.getState().searchMatches).toBe(42);
  });

  it("setCommentFormTarget で、入力欄の位置を入れたり消したりする", () => {
    const target: CommentFormTarget = {
      filePath: "src/App.tsx",
      range: { line_start: 10, start_side: "additions", line_end: 15, end_side: "additions" },
    };
    useEditorStore.getState().setCommentFormTarget(target);
    expect(useEditorStore.getState().commentFormTarget).toEqual(target);

    useEditorStore.getState().setCommentFormTarget(null);
    expect(useEditorStore.getState().commentFormTarget).toBeNull();
  });

  describe("差分を切り替えたときのコメントの入力欄", () => {
    const target: CommentFormTarget = {
      filePath: "src/App.tsx",
      range: { line_start: 10, start_side: "additions", line_end: 10, end_side: "additions" },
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
      switchCommentForm("all", "unapproved");
      expect(form()).toEqual({ target: null, draft: "" });
      switchCommentForm("unapproved", "all");
      expect(form()).toEqual({ target, draft: "書きかけ" });
    });

    it("差分ごとに別の書きかけを持てる", () => {
      const other = { ...target, range: { ...target.range, line_start: 3 } };
      setCommentFormTarget(target);
      setCommentDraft("All の書きかけ");
      switchCommentForm("all", "unapproved");
      setCommentFormTarget(other);
      setCommentDraft("Unapproved の書きかけ");
      switchCommentForm("unapproved", "all");
      expect(form()).toEqual({ target, draft: "All の書きかけ" });
      switchCommentForm("all", "unapproved");
      expect(form()).toEqual({ target: other, draft: "Unapproved の書きかけ" });
    });

    it("送信か取り消しで閉じた入力欄は、切り替えても戻らない", () => {
      setCommentFormTarget(target);
      setCommentDraft("送信した文字");
      setCommentFormTarget(null);
      switchCommentForm("all", "unapproved");
      switchCommentForm("unapproved", "all");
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
