import { create } from "zustand";
import type { DiffResult, DiffSource, PendingCommit, RepoInfo } from "../types";
import { useEditorStore } from "./editorStore";

// ほかのファイルから使えるように、型を公開する
export type { DiffResult };

interface DiffState {
  // 差分
  diffResult: DiffResult | null;
  setDiffResult: (result: DiffResult | null) => void;
  diffSource: DiffSource;
  setDiffSource: (source: DiffSource) => void;
  pendingCommit: PendingCommit | null;
  setPendingCommit: (pending: PendingCommit | null) => void;

  // ファイル
  selectedFile: string | null;
  setSelectedFile: (path: string | null) => void;
  collapsedFiles: Set<string>;
  toggleFileCollapse: (path: string) => void;

  // 読み込み
  isLoading: boolean;
  setIsLoading: (loading: boolean) => void;
  error: string | null;
  setError: (error: string | null) => void;

  // 差分が古いか(ファイルの変更に気づいたが、まだ差分を更新していない)
  isStale: boolean;
  setIsStale: (stale: boolean) => void;

  // リポジトリの情報
  repoPath: string;
  setRepoPath: (path: string) => void;
  repoInfo: RepoInfo | null;
  setRepoInfo: (info: RepoInfo | null) => void;
}

export const useDiffStore = create<DiffState>((set, get) => ({
  // 差分
  diffResult: null,
  setDiffResult: (result) => set({ diffResult: result }),
  diffSource: { type: "uncommitted" },
  setDiffSource: (source) => {
    // 差分が違うと同じ行番号でも別の行を指すので、入力欄は差分ごとに分けて持つ
    useEditorStore
      .getState()
      .switchCommentForm(JSON.stringify(get().diffSource), JSON.stringify(source));
    set({ diffSource: source });
  },
  // コミットが止まったら、入るはずだった中身に切り替える。コミットできたら元に戻す
  pendingCommit: null,
  setPendingCommit: (pending) => {
    const { pendingCommit: previous, diffSource, setDiffSource } = get();
    set({ pendingCommit: pending });
    if (pending && pending.tree !== previous?.tree) {
      setDiffSource({ type: "pending" });
    } else if (!pending && diffSource.type === "pending") {
      setDiffSource({ type: "uncommitted" });
    }
  },

  // ファイル
  selectedFile: null,
  setSelectedFile: (path) => set({ selectedFile: path }),
  collapsedFiles: new Set<string>(),
  toggleFileCollapse: (path) =>
    set((state) => {
      const next = new Set(state.collapsedFiles);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return { collapsedFiles: next };
    }),

  // 読み込み
  isLoading: false,
  setIsLoading: (loading) => set({ isLoading: loading }),
  error: null,
  setError: (error) => set({ error }),

  // 差分が古いか
  isStale: false,
  setIsStale: (stale) => set({ isStale: stale }),

  // リポジトリの情報
  repoPath: "",
  setRepoPath: (path) => set({ repoPath: path }),
  repoInfo: null,
  setRepoInfo: (info) => set({ repoInfo: info }),
}));
