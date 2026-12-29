import type { CallHierarchyCall } from "../types";

const CONTEXT_LINES = 10;

export interface PreviewRange {
  /** 切り出す範囲 (0始まり、end は含まない) */
  start: number;
  end: number;
  /** highlight する行 (0始まり) */
  highlights: number[];
}

/**
 * コードの窓に出す範囲を決める。呼び出し元なら呼んでいる行を、
 * 呼び出し先なら関数の先頭の行を highlight し、その前後10行を出す。
 */
export function previewRange(
  call: Pick<CallHierarchyCall, "line" | "call_lines">,
  lineCount: number,
): PreviewRange {
  const highlights = call.call_lines.length > 0 ? call.call_lines : [call.line];
  return {
    start: Math.max(0, Math.min(...highlights) - CONTEXT_LINES),
    end: Math.min(lineCount, Math.max(...highlights) + CONTEXT_LINES + 1),
    highlights,
  };
}

/** Shiki の出力のうち、指定した行 (切り出した範囲の中で0始まり) に印を付ける */
export function addLineHighlights(html: string, lineIndexes: number[]): string {
  let index = -1;
  return html.replace(/<span class="line"/g, (match) => {
    index++;
    return lineIndexes.includes(index) ? `${match} data-highlight="true"` : match;
  });
}
