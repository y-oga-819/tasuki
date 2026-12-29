import { create } from "zustand";
import type { DisplayMode, RightPaneMode, DiffLayout } from "../types";

/** 長い行の表示方法(Pierre の設定と同じ値) */
export type DiffOverflow = "scroll" | "wrap";

interface UiState {
  displayMode: DisplayMode;
  setDisplayMode: (mode: DisplayMode) => void;
  rightPaneMode: RightPaneMode;
  setRightPaneMode: (mode: RightPaneMode) => void;
  diffLayout: DiffLayout;
  setDiffLayout: (layout: DiffLayout) => void;
  diffOverflow: DiffOverflow;
  setDiffOverflow: (overflow: DiffOverflow) => void;
  expandUnchanged: boolean;
  setExpandUnchanged: (expand: boolean) => void;
  /** 差分の検索で、折りたたんだファイルを除くか */
  searchSkipsCollapsed: boolean;
  setSearchSkipsCollapsed: (skip: boolean) => void;
  tocOpen: boolean;
  setTocOpen: (open: boolean) => void;
  markdownViewMode: "preview" | "raw";
  setMarkdownViewMode: (mode: "preview" | "raw") => void;
}

export const useUiStore = create<UiState>((set) => ({
  displayMode: "split",
  setDisplayMode: (mode) => set({ displayMode: mode }),
  rightPaneMode: "review",
  setRightPaneMode: (mode) => set({ rightPaneMode: mode }),
  diffLayout: "split",
  setDiffLayout: (layout) => set({ diffLayout: layout }),
  diffOverflow: "scroll",
  setDiffOverflow: (overflow) => set({ diffOverflow: overflow }),
  expandUnchanged: false,
  setExpandUnchanged: (expand) => set({ expandUnchanged: expand }),
  searchSkipsCollapsed: false,
  setSearchSkipsCollapsed: (skip) => set({ searchSkipsCollapsed: skip }),
  tocOpen: false,
  setTocOpen: (open) => set({ tocOpen: open }),
  markdownViewMode: "preview",
  setMarkdownViewMode: (mode) => set({ markdownViewMode: mode }),
}));
