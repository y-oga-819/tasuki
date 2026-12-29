import { create } from "zustand";
import type { DiffResult, MethodInspectionResult, CallHierarchyCall, InspectorProgress } from "../types";
import { lspAnalyzeDiff, type ChangedFileInfo } from "../utils/tauri-api";

/** UI card state extending the backend result */
export interface MethodCard extends MethodInspectionResult {
  definitionHtml: string | null;
  collapsed: boolean;
}

interface InspectorState {
  methods: MethodCard[];
  analyzing: boolean;
  progress: InspectorProgress;
  error: string | null;
  /** Tracks which DiffResult has been analyzed to prevent re-execution loops. */
  analyzedDiffId: string | null;

  analyzeAll: (diffResult: DiffResult) => Promise<void>;
  updateMethodCallers: (index: number, callers: CallHierarchyCall[], callees: CallHierarchyCall[]) => void;
  updateProgress: (progress: InspectorProgress) => void;
  toggleCollapse: (index: number) => void;
  setDefinitionHtml: (index: number, html: string) => void;
  reset: () => void;
}

/** Generate a stable identity for a DiffResult to detect re-analysis of the same diff. */
function diffResultId(diffResult: DiffResult): string {
  return diffResult.files.map((f) => f.file.path).sort().join("\0");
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
      const addedLines: number[] = [];
      const deletedLines = new Set<number>();

      for (const hunk of fileDiff.hunks) {
        // 新しい側が0行のとき、new_start は「この行のあと」を指す
        let nextLine = hunk.new_lines === 0 ? hunk.new_start : hunk.new_start - 1;
        for (const line of hunk.lines) {
          if (line.origin === "-") {
            deletedLines.add(nextLine);
            continue;
          }
          if (line.new_lineno === null) continue;
          if (line.origin === "+") addedLines.push(line.new_lineno - 1);
          nextLine = line.new_lineno;
        }
      }

      return {
        file_path: fileDiff.file.path,
        added_lines: addedLines,
        deleted_lines: [...deletedLines],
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
    set({ analyzing: true, error: null, methods: [], progress: { done: 0, total: 0 }, analyzedDiffId: id });

    try {
      const changedFiles = extractChangedFiles(diffResult);
      if (changedFiles.length === 0) {
        set({ analyzing: false });
        return;
      }
      const results = await lspAnalyzeDiff(changedFiles);
      const cards: MethodCard[] = results.map((r) => ({
        ...r,
        definitionHtml: null,
        collapsed: false,
      }));
      set({ methods: cards, analyzing: false });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      // Reset analyzedDiffId so retry is possible after failure
      set({ analyzing: false, error: message, analyzedDiffId: null });
    }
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

  setDefinitionHtml: (index, html) => {
    const methods = [...get().methods];
    if (methods[index]) {
      methods[index] = { ...methods[index], definitionHtml: html };
      set({ methods });
    }
  },

  reset: () => set({ methods: [], analyzing: false, progress: { done: 0, total: 0 }, error: null, analyzedDiffId: null }),
}));
