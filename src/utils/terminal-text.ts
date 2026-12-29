const FAMILY = '"Terminal JetBrains Mono"';

/** 日本語など、JetBrains Mono にない字は OS の字になる */
export const TERMINAL_FONT_FAMILY = `${FAMILY}, Menlo, monospace`;

/** 1 文字の幅(px)。字の大きさは、この幅から決める */
export const DEFAULT_CELL_WIDTH = 8;
const MIN_CELL_WIDTH = 5;
const MAX_CELL_WIDTH = 17;

/** JetBrains Mono の、字の大きさに対する 1 文字の幅 */
const ADVANCE = 0.6;

/**
 * 1 文字の幅がちょうど整数になる、字の大きさ。
 *
 * xterm.js は 1 文字の幅の端数を切り捨てる。13px だと 7.8px が 7.5px になり、
 * 字の間が詰まる。計算の誤差で 1 つ下に切り捨てられないように、少しだけ大きくする。
 */
export function fontSizeForCellWidth(cellWidth: number): number {
  return (cellWidth + 0.01) / ADVANCE;
}

/** 字を 1 段大きく、または小さくしたときの、1 文字の幅 */
export function stepCellWidth(cellWidth: number, step: 1 | -1): number {
  return Math.min(MAX_CELL_WIDTH, Math.max(MIN_CELL_WIDTH, cellWidth + step));
}

/** つなげて描く記号の並び。これより長い並びには、つながる字がない */
const MAX_JOINED = 8;

/**
 * `===` や `=>` のような記号の並びを、行の中から探す。
 *
 * ひとまとまりで描けば、つなげるかどうかはフォントが決める。
 * JetBrains Mono では `===` がつながり、`=====` はつながらない。
 */
export function findSymbolRuns(line: string): [number, number][] {
  return [...line.matchAll(/[-=<>!:|+*/&~#.?_[\]]{2,}/g)]
    .filter(([run]) => run.length <= MAX_JOINED)
    .map((m) => [m.index, m.index + m[0].length]);
}

/** ターミナルの字を読み込む。読めなければ、次の候補の Menlo で描かれる */
export async function loadTerminalFont(): Promise<void> {
  await Promise.allSettled(
    ["400", "700", "italic"].map((style) => document.fonts.load(`${style} 13px ${FAMILY}`)),
  );
}
