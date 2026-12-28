import { create } from "zustand";
import type { SelectedLineRange } from "@pierre/diffs";

/** Target line where the comment form is being shown */
export interface CommentFormTarget {
  filePath: string;
  lineNumber: number;
  side: "deletions" | "additions";
  selectionStart: number;
  selectionEnd: number;
}

/** Unified line selection (file + range as single object) */
export interface LineSelection {
  file: string;
  range: SelectedLineRange;
}

/** 開いているコメントの入力欄 (場所と、書きかけの文字) */
interface CommentForm {
  target: CommentFormTarget;
  draft: string;
}

interface EditorState {
  // Line selection (unified)
  lineSelection: LineSelection | null;
  setLineSelection: (range: SelectedLineRange | null, filePath?: string | null) => void;

  // Comment form
  commentFormTarget: CommentFormTarget | null;
  setCommentFormTarget: (target: CommentFormTarget | null) => void;
  commentDraft: string;
  setCommentDraft: (draft: string) => void;
  /** 表示していない差分 (All / Staged など) で開いたままの入力欄 */
  parkedCommentForms: Partial<Record<string, CommentForm>>;
  /** 差分を切り替えるとき、今の入力欄をしまい、切り替え先の入力欄を戻す */
  switchCommentForm: (from: string, to: string) => void;

  // Diff search state (persists across file switches) [M7]
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  searchMatches: number;
  setSearchMatches: (count: number) => void;
}

export const useEditorStore = create<EditorState>((set) => ({
  lineSelection: null,
  setLineSelection: (range, filePath) =>
    set({
      lineSelection:
        range && filePath ? { file: filePath, range } : null,
    }),
  commentFormTarget: null,
  setCommentFormTarget: (target) => set({ commentFormTarget: target, commentDraft: "" }),
  commentDraft: "",
  setCommentDraft: (draft) => set({ commentDraft: draft }),
  parkedCommentForms: {},
  switchCommentForm: (from, to) =>
    set((state) => {
      if (from === to) return state;
      const { commentFormTarget: target, commentDraft: draft } = state;
      const next = state.parkedCommentForms[to];
      return {
        commentFormTarget: next?.target ?? null,
        commentDraft: next?.draft ?? "",
        parkedCommentForms: {
          ...state.parkedCommentForms,
          [from]: target ? { target, draft } : undefined,
          [to]: undefined,
        },
      };
    }),
  searchQuery: "",
  setSearchQuery: (query) => set({ searchQuery: query }),
  searchMatches: 0,
  setSearchMatches: (count) => set({ searchMatches: count }),
}));
