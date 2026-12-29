import { describe, expect, it } from "vitest";
import {
  DEFAULT_CELL_WIDTH,
  fontSizeForCellWidth,
  stepCellWidth,
} from "../utils/terminal-text";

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
