import type { FileDiffOptions } from "@pierre/diffs";

/** 差分の一覧でも、1 つのファイルを読むダイアログでも同じにする、Pierre の見た目の設定 */
export const PIERRE_LOOK = {
  theme: { dark: "github-dark", light: "github-light" },
  themeType: "dark",
  disableFileHeader: true,
  diffIndicators: "bars",
  lineDiffType: "word-alt",
} as const satisfies FileDiffOptions<undefined, undefined>;
