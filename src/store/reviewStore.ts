import { create } from "zustand";
import type {
  ReviewComment,
  ReviewThread,
  DocComment,
  GateStatus,
  ReviewStatus,
} from "../types";
import type { SendResult } from "../utils/claude-code-input";

/** 毎回新しい配列を作って描き直しが起きないように、空の配列を使い回す */
const EMPTY_THREADS: ReviewThread[] = [];

export interface Undelivered {
  message: string;
  reason: Exclude<SendResult, "sent">;
}

interface ReviewState {
  // レビューのスレッド(ファイルのパスごと)
  threads: Map<string, ReviewThread[]>;
  addThread: (filePath: string, root: ReviewComment) => void;
  addReply: (threadId: string, body: string, author?: "human" | "claude") => void;
  resolveThread: (threadId: string) => void;
  /** 承認したファイルに残っている指摘を、まとめて解決にする */
  resolveFiles: (filePaths: string[]) => void;
  /** 承認を取り消したときに、その承認で解決にした指摘を戻す */
  reopenLastResolved: () => void;
  /** 最後に resolveFiles を呼んだ時刻 */
  lastResolvedAt: number | null;
  unresolveThread: (threadId: string) => void;
  removeThread: (threadId: string) => void;
  getFileThreads: (filePath: string) => ReviewThread[];
  /** すべてのスレッドを、1つの配列で返す */
  getAllThreads: () => ReviewThread[];
  /** すべてのスレッドを入れ替える(保存した状態の復元に使う) */
  setThreads: (threads: ReviewThread[]) => void;

  // ドキュメントへのコメント(スレッドにせず、1つの配列で持つ)
  docComments: DocComment[];
  addDocComment: (comment: DocComment) => void;
  removeDocComment: (id: string) => void;
  resolveDocComment: (id: string) => void;
  unresolveDocComment: (id: string) => void;
  setDocComments: (comments: DocComment[]) => void;

  /** コミットしたあとに、まだ解決していない指摘だけを残し、判定を消す */
  keepUnresolved: () => void;

  // レビューの状態
  status: ReviewStatus;
  setStatus: (status: ReviewStatus) => void;
  /** Claude Code に送れなかった判定。判定を変えるか、送れると消える */
  undelivered: Undelivered | null;
  setUndelivered: (undelivered: Undelivered | null) => void;

  // コミットゲート
  gateStatus: GateStatus;
  setGateStatus: (status: GateStatus) => void;
}

/** 指定したスレッドを書き換えた、新しい Map を作る */
function updateThreadInMap(
  threads: Map<string, ReviewThread[]>,
  threadId: string,
  updater: (thread: ReviewThread) => ReviewThread | null,
): Map<string, ReviewThread[]> {
  const next = new Map(threads);
  for (const [filePath, fileThreads] of next) {
    const idx = fileThreads.findIndex((t) => t.root.id === threadId);
    if (idx === -1) continue;

    const updated = updater(fileThreads[idx]);
    if (updated === null) {
      // スレッドを消す
      const filtered = fileThreads.filter((_, i) => i !== idx);
      if (filtered.length === 0) {
        next.delete(filePath);
      } else {
        next.set(filePath, filtered);
      }
    } else {
      const copy = [...fileThreads];
      copy[idx] = updated;
      next.set(filePath, copy);
    }
    return next;
  }
  return threads; // 見つからなければ、何も変えない
}

/** スレッドの配列を、Map<ファイルのパス, スレッドの配列> に変える */
function threadsToMap(threads: ReviewThread[]): Map<string, ReviewThread[]> {
  const map = new Map<string, ReviewThread[]>();
  for (const thread of threads) {
    const filePath = thread.root.file_path;
    const existing = map.get(filePath) ?? [];
    existing.push(thread);
    map.set(filePath, existing);
  }
  return map;
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  // レビューのスレッド
  threads: new Map(),

  addThread: (filePath, root) =>
    set((state) => {
      const next = new Map(state.threads);
      const existing = next.get(filePath) ?? [];
      const thread: ReviewThread = {
        root,
        replies: [],
        resolved: false,
        resolved_at: null,
      };
      next.set(filePath, [...existing, thread]);
      return { threads: next };
    }),

  addReply: (threadId, body, author = "human") =>
    set((state) => ({
      threads: updateThreadInMap(state.threads, threadId, (thread) => ({
        ...thread,
        replies: [
          ...thread.replies,
          {
            ...thread.root,
            id: crypto.randomUUID(),
            code_snippet: "",
            body,
            type: "comment" as const,
            created_at: Date.now(),
            author,
          },
        ],
      })),
    })),

  resolveThread: (threadId) =>
    set((state) => ({
      threads: updateThreadInMap(state.threads, threadId, (thread) => ({
        ...thread,
        resolved: true,
        resolved_at: Date.now(),
      })),
    })),

  resolveFiles: (filePaths) =>
    set((state) => {
      const now = Date.now();
      const threads = state.getAllThreads().map((t) =>
        !t.resolved && filePaths.includes(t.root.file_path)
          ? { ...t, resolved: true, resolved_at: now }
          : t,
      );
      return { threads: threadsToMap(threads), lastResolvedAt: now };
    }),

  reopenLastResolved: () =>
    set((state) => {
      const threads = state.getAllThreads().map((t) =>
        t.resolved && t.resolved_at === state.lastResolvedAt
          ? { ...t, resolved: false, resolved_at: null }
          : t,
      );
      return { threads: threadsToMap(threads), lastResolvedAt: null };
    }),

  lastResolvedAt: null,

  unresolveThread: (threadId) =>
    set((state) => ({
      threads: updateThreadInMap(state.threads, threadId, (thread) => ({
        ...thread,
        resolved: false,
        resolved_at: null,
      })),
    })),

  removeThread: (threadId) =>
    set((state) => ({
      threads: updateThreadInMap(state.threads, threadId, () => null),
    })),

  getFileThreads: (filePath) => {
    return get().threads.get(filePath) ?? EMPTY_THREADS;
  },

  getAllThreads: () => {
    const all: ReviewThread[] = [];
    for (const fileThreads of get().threads.values()) {
      all.push(...fileThreads);
    }
    return all;
  },

  setThreads: (threads) =>
    set({ threads: threadsToMap(threads) }),

  // ドキュメントへのコメント
  docComments: [],
  addDocComment: (comment) =>
    set((state) => ({ docComments: [...state.docComments, comment] })),
  removeDocComment: (id) =>
    set((state) => ({
      docComments: state.docComments.filter((c) => c.id !== id),
    })),
  resolveDocComment: (id) =>
    set((state) => ({
      docComments: state.docComments.map((c) =>
        c.id === id ? { ...c, resolved: true, resolved_at: Date.now() } : c,
      ),
    })),
  unresolveDocComment: (id) =>
    set((state) => ({
      docComments: state.docComments.map((c) =>
        c.id === id ? { ...c, resolved: false, resolved_at: null } : c,
      ),
    })),
  setDocComments: (docComments) => set({ docComments }),

  keepUnresolved: () =>
    set((state) => ({
      threads: threadsToMap(state.getAllThreads().filter((t) => !t.resolved)),
      docComments: state.docComments.filter((c) => !c.resolved),
      status: "reviewing",
      undelivered: null,
      gateStatus: "none",
    })),

  // レビューの状態
  status: "reviewing",
  setStatus: (status) => set((state) => (state.status === status ? state : { status, undelivered: null })),
  undelivered: null,
  setUndelivered: (undelivered) => set({ undelivered }),

  // コミットゲート
  gateStatus: "none",
  setGateStatus: (status) => set({ gateStatus: status }),
}));
