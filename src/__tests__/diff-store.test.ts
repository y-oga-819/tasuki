import { describe, it, expect, beforeEach } from "vitest";
import { useDiffStore } from "../store/diffStore";
import type { DiffResult } from "../store/diffStore";

beforeEach(() => {
  useDiffStore.setState({
    diffResult: null,
    diffSource: { type: "uncommitted" },
    pendingCommit: null,
    selectedFile: null,
    collapsedFiles: new Set<string>(),
    isLoading: false,
    error: null,
    repoPath: "",
    repoInfo: null,
  });
});

const mockDiffResult: DiffResult = {
  files: [],
  stats: { files_changed: 0, additions: 0, deletions: 0 },
};

describe("useDiffStore", () => {
  it("初期状態が正しい", () => {
    const s = useDiffStore.getState();
    expect(s.diffResult).toBeNull();
    expect(s.diffSource).toEqual({ type: "uncommitted" });
    expect(s.selectedFile).toBeNull();
    expect(s.isLoading).toBe(false);
    expect(s.error).toBeNull();
    expect(s.repoPath).toBe("");
    expect(s.repoInfo).toBeNull();
  });

  it("setDiffResult で差分を入れる", () => {
    useDiffStore.getState().setDiffResult(mockDiffResult);
    expect(useDiffStore.getState().diffResult).toEqual(mockDiffResult);
  });

  it("setDiffSource で差分の種類を変える", () => {
    useDiffStore.getState().setDiffSource({ type: "uncommitted", unapproved: true });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "uncommitted", unapproved: true });
  });

  it("setSelectedFile で選択中のファイルを変える", () => {
    useDiffStore.getState().setSelectedFile("src/App.tsx");
    expect(useDiffStore.getState().selectedFile).toBe("src/App.tsx");
  });

  it("toggleFileCollapse で、閉じたファイルの集まりに足したり外したりする", () => {
    const path = "src/App.tsx";
    useDiffStore.getState().toggleFileCollapse(path);
    expect(useDiffStore.getState().collapsedFiles.has(path)).toBe(true);

    useDiffStore.getState().toggleFileCollapse(path);
    expect(useDiffStore.getState().collapsedFiles.has(path)).toBe(false);
  });

  it("toggleFileCollapse は、元の Set を書き換えずに新しい Set を作る", () => {
    const path = "src/App.tsx";
    const before = useDiffStore.getState().collapsedFiles;
    useDiffStore.getState().toggleFileCollapse(path);
    const after = useDiffStore.getState().collapsedFiles;
    expect(before).not.toBe(after);
  });

  it("setIsLoading と setError で、読み込みの状態を変える", () => {
    useDiffStore.getState().setIsLoading(true);
    expect(useDiffStore.getState().isLoading).toBe(true);

    useDiffStore.getState().setError("Something went wrong");
    expect(useDiffStore.getState().error).toBe("Something went wrong");
  });

  it("setRepoPath と setRepoInfo で、リポジトリの情報を入れる", () => {
    useDiffStore.getState().setRepoPath("/home/user/project");
    expect(useDiffStore.getState().repoPath).toBe("/home/user/project");

    const info = { repo_name: "test", branch_name: "main", is_worktree: false };
    useDiffStore.getState().setRepoInfo(info);
    expect(useDiffStore.getState().repoInfo).toEqual(info);
  });

  it("setDiffResult に null を渡すと、前の差分が消える", () => {
    useDiffStore.getState().setDiffResult(mockDiffResult);
    useDiffStore.getState().setDiffResult(null);
    expect(useDiffStore.getState().diffResult).toBeNull();
  });

  it("setError に null を渡すと、前のエラーが消える", () => {
    useDiffStore.getState().setError("failure");
    useDiffStore.getState().setError(null);
    expect(useDiffStore.getState().error).toBeNull();
  });

  it("toggleFileCollapse は、複数のファイルを別々に扱う", () => {
    useDiffStore.getState().toggleFileCollapse("a.ts");
    useDiffStore.getState().toggleFileCollapse("b.ts");
    const collapsed = useDiffStore.getState().collapsedFiles;
    expect(collapsed.has("a.ts")).toBe(true);
    expect(collapsed.has("b.ts")).toBe(true);

    useDiffStore.getState().toggleFileCollapse("a.ts");
    const after = useDiffStore.getState().collapsedFiles;
    expect(after.has("a.ts")).toBe(false);
    expect(after.has("b.ts")).toBe(true);
  });

  it("setSelectedFile に null を渡すと、選択が外れる", () => {
    useDiffStore.getState().setSelectedFile("src/App.tsx");
    useDiffStore.getState().setSelectedFile(null);
    expect(useDiffStore.getState().selectedFile).toBeNull();
  });

  it("setDiffSource は、どの種類の差分も受け付ける", () => {
    const sources = [
      { type: "uncommitted" as const },
      { type: "uncommitted" as const, unapproved: true as const },
      { type: "pending" as const },
      { type: "commit" as const, ref: "abc123" },
      { type: "range" as const, from: "abc", to: "def" },
    ];
    for (const source of sources) {
      useDiffStore.getState().setDiffSource(source);
      expect(useDiffStore.getState().diffSource).toEqual(source);
    }
  });

  it("コミットが止まると入るはずだった中身に切り替え、コミットできると元に戻す", () => {
    const { setPendingCommit } = useDiffStore.getState();
    setPendingCommit({ tree: "1", blocked: false, left_out: 0 });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "uncommitted" });
    setPendingCommit({ tree: "1", blocked: true, left_out: 0 });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "pending" });
    setPendingCommit({ tree: "1", blocked: false, left_out: 0 });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "uncommitted" });
  });

  it("別のコミットが止まるまでは、自分で選んだ表示を変えない", () => {
    const { setPendingCommit, setDiffSource } = useDiffStore.getState();
    setPendingCommit({ tree: "1", blocked: true, left_out: 0 });
    setDiffSource({ type: "uncommitted" });
    setPendingCommit({ tree: "1", blocked: true, left_out: 2 });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "uncommitted" });
    setPendingCommit({ tree: "2", blocked: true, left_out: 0 });
    expect(useDiffStore.getState().diffSource).toEqual({ type: "pending" });
  });

  it("今の stage を見ているときに stage が変わると、差分は変えずに更新を促す", () => {
    const { setPendingCommit, setDiffSource } = useDiffStore.getState();
    setPendingCommit({ tree: "1", blocked: false, left_out: 0 });
    setDiffSource({ type: "pending" });
    setPendingCommit({ tree: "1", blocked: false, left_out: 1 });
    expect(useDiffStore.getState().isStale).toBe(false);
    setPendingCommit({ tree: "2", blocked: false, left_out: 0 });
    expect(useDiffStore.getState().isStale).toBe(true);
    expect(useDiffStore.getState().diffSource).toEqual({ type: "pending" });
  });
});
