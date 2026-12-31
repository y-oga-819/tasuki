import { create } from "zustand";
import type { DiffResult, MethodInspectionResult, CallHierarchyCall, InspectorProgress } from "../types";
import { changedLines } from "../utils/changed-lines";
import { lspAnalyzeDiff, type ChangedFileInfo } from "../utils/tauri-api";

/** バックエンドの結果に、画面のカードの状態を足したもの */
export interface MethodCard extends MethodInspectionResult {
  definitionHtml: string | null;
  collapsed: boolean;
  /** 図で、この関数の入った組を開いているか */
  unfolded: boolean;
}

interface InspectorState {
  methods: MethodCard[];
  analyzing: boolean;
  progress: InspectorProgress;
  error: string | null;
  /** 最後に調べた差分の中身。同じ中身を何度も調べないために持つ */
  analyzedDiffId: string | null;

  analyzeAll: (diffResult: DiffResult) => Promise<void>;
  /** 失敗したあとに、同じ差分をもう一度調べる */
  retry: (diffResult: DiffResult) => Promise<void>;
  updateMethodCallers: (index: number, callers: CallHierarchyCall[], callees: CallHierarchyCall[]) => void;
  updateProgress: (progress: InspectorProgress) => void;
  toggleCollapse: (index: number) => void;
  setUnfolded: (indexes: number[], unfolded: boolean) => void;
  setDefinitionHtml: (index: number, html: string) => void;
  reset: () => void;
}

/** 差分の中身を表す文字列。変わった行が同じなら、同じ文字列になる */
function diffResultId(diffResult: DiffResult): string {
  return JSON.stringify(diffResult.files.map((f) => [f.file.path, f.file.status, f.hunks]));
}

/**
 * 行がずれても同じカードと分かるように、ファイルと関数の名前で表す。
 * 1つのファイルに同じ名前の関数がいくつもあるときは (Rust の impl ごとの new など)、何番目かを付けて分ける。
 */
export function cardNames(methods: MethodInspectionResult[]): string[] {
  const counts = new Map<string, number>();
  return methods.map(({ file_path, name }) => {
    const key = `${file_path}:${name}`;
    const nth = (counts.get(key) ?? 0) + 1;
    counts.set(key, nth);
    return `${key}:${nth}`;
  });
}

/**
 * 変わった行を、新しいファイルの行番号 (0始まり) で取り出す。
 * 消えた行は新しいファイルにないので、すぐ次に来る行の番号で表す。
 */
export function extractChangedFiles(diffResult: DiffResult): ChangedFileInfo[] {
  return diffResult.files
    // 消えたファイルは、もう読めないので調べられない
    .filter((fileDiff) => fileDiff.file.status !== "deleted")
    .map((fileDiff) => {
      const lines = changedLines(fileDiff);
      return {
        file_path: fileDiff.file.path,
        added_lines: lines.filter((l) => l.added).map((l) => l.line),
        deleted_lines: [...new Set(lines.filter((l) => !l.added).map((l) => l.line))],
      };
    })
    .filter((f) => f.added_lines.length > 0 || f.deleted_lines.length > 0);
}

export const useInspectorStore = create<InspectorState>((set, get) => ({
  methods: [],
  analyzing: false,
  progress: { done: 0, total: 0 },
  error: null,
  analyzedDiffId: null,

  analyzeAll: async (diffResult: DiffResult) => {
    const id = diffResultId(diffResult);
    if (get().analyzedDiffId === id) return;
    // 調べ直すあいだも、前の結果を残す。AI がファイルを直すたびに、画面が空になるのを防ぐ
    set({ analyzing: true, error: null, progress: { done: 0, total: 0 }, analyzedDiffId: id });

    try {
      const changedFiles = extractChangedFiles(diffResult);
      if (changedFiles.length === 0) {
        set({ methods: [], analyzing: false });
        return;
      }
      const { methods, errors } = await lspAnalyzeDiff(changedFiles);
      const before = get().methods;
      const beforeOf = new Map(cardNames(before).map((name, i) => [name, before[i]]));
      const names = cardNames(methods);
      const cards: MethodCard[] = methods.map((r, i) => ({
        ...r,
        definitionHtml: null,
        collapsed: beforeOf.get(names[i])?.collapsed ?? false,
        unfolded: beforeOf.get(names[i])?.unfolded ?? false,
      }));
      // 言語によっては調べられないことがある。調べられた分は出し、理由も一緒に見せる
      set({ methods: cards, analyzing: false, error: errors.join("\n") || null });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // analyzedDiffId は残す。消すと、画面が同じ差分をすぐ調べ直し、失敗をくり返す
      set({ methods: [], analyzing: false, error: message });
    }
  },

  retry: (diffResult) => {
    set({ analyzedDiffId: null });
    return get().analyzeAll(diffResult);
  },

  updateMethodCallers: (index, callers, callees) => {
    const methods = [...get().methods];
    if (methods[index]) {
      methods[index] = { ...methods[index], callers, callees };
      set({ methods });
    }
  },

  updateProgress: (progress) => set({ progress }),

  toggleCollapse: (index) => {
    const methods = [...get().methods];
    if (methods[index]) {
      methods[index] = { ...methods[index], collapsed: !methods[index].collapsed };
      set({ methods });
    }
  },

  setUnfolded: (indexes, unfolded) => {
    set({ methods: get().methods.map((m, i) => (indexes.includes(i) ? { ...m, unfolded } : m)) });
  },

  setDefinitionHtml: (index, html) => {
    const methods = [...get().methods];
    if (methods[index]) {
      methods[index] = { ...methods[index], definitionHtml: html };
      set({ methods });
    }
  },

  reset: () => set({ methods: [], analyzing: false, progress: { done: 0, total: 0 }, error: null, analyzedDiffId: null }),
}));
