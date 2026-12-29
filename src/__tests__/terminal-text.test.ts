import { describe, expect, it } from "vitest";
import {
  DEFAULT_CELL_WIDTH,
  findSymbolRuns,
  fontSizeForCellWidth,
  stepCellWidth,
} from "../utils/terminal-text";

/** 行の中から、つなげて描く並びを取り出す */
const runs = (line: string) =>
  findSymbolRuns(line).map(([start, end]) => line.slice(start, end));

describe("findSymbolRuns", () => {
  it("記号の並びを、ひとまとまりで見つける", () => {
    expect(runs("if (a === b && c != d) => x")).toEqual(["===", "&&", "!=", "=>"]);
    expect(runs("#[derive(Debug)]")).toEqual(["#["]);
  });

  it("1 文字だけの記号は、つなげない", () => {
    expect(runs("a = b - c")).toEqual([]);
  });

  it("途中で分けない(===== を === と == にしない)", () => {
    expect(runs("=====")).toEqual(["====="]);
  });

  it("区切り線のような長い並びは、つなげない", () => {
    expect(runs("-".repeat(80))).toEqual([]);
  });

  it("日本語のあとの記号も、文字の位置で返す", () => {
    expect(findSymbolRuns("値が === なら")).toEqual([[3, 6]]);
  });
});

describe("字の大きさ", () => {
  it("どの段でも、1 文字の幅を切り捨てると、決めた幅になる", () => {
    for (let width = 5; width <= 17; width++) {
      const advance = fontSizeForCellWidth(width) * 0.6;
      expect(Math.floor(advance)).toBe(width); // 等倍の画面
      expect(Math.floor(advance * 2)).toBe(width * 2); // Retina
    }
  });

  it("1 段ずつ変わり、端で止まる", () => {
    expect(stepCellWidth(DEFAULT_CELL_WIDTH, 1)).toBe(DEFAULT_CELL_WIDTH + 1);
    expect(stepCellWidth(5, -1)).toBe(5);
    expect(stepCellWidth(17, 1)).toBe(17);
  });
});
