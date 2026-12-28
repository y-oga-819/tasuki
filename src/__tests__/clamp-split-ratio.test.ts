import { describe, it, expect } from "vitest";
import {
  clampSplitRatio,
  MIN_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  MAX_RIGHT_WIDTH,
} from "../utils/layout";

describe("clampSplitRatio", () => {
  it("比率が小さすぎると、下限にそろえる", () => {
    // 幅 1920px: 下限 = max(0.5, 1 - 900/1920) = max(0.5, 0.53125) = 0.53125
    const effectiveMin = 1 - MAX_RIGHT_WIDTH / 1920;
    expect(clampSplitRatio(0.2, 1920)).toBeCloseTo(effectiveMin, 5);
  });

  it("比率が大きすぎると、MAX_SPLIT_RATIO にそろえる", () => {
    expect(clampSplitRatio(0.95, 1920)).toBe(MAX_SPLIT_RATIO);
  });

  it("範囲の中の比率は、そのまま返す", () => {
    expect(clampSplitRatio(0.65, 1920)).toBe(0.65);
  });

  it("広い画面では下限を上げ、右側の幅を MAX_RIGHT_WIDTH 以下にする", () => {
    // 幅 3840px: 下限 = max(0.5, 1 - 900/3840) = max(0.5, 0.765625) = 0.765625
    const result = clampSplitRatio(0.5, 3840);
    const expectedMin = 1 - MAX_RIGHT_WIDTH / 3840;
    expect(result).toBeCloseTo(expectedMin, 5);
    expect(result).toBeGreaterThan(MIN_SPLIT_RATIO);
  });

  it("ふつうの幅の画面では、MIN_SPLIT_RATIO が下限になる", () => {
    // 幅 1200px: 下限 = max(0.5, 1 - 900/1200) = max(0.5, 0.25) = 0.5
    expect(clampSplitRatio(0.5, 1200)).toBe(MIN_SPLIT_RATIO);
  });

  it("maxRightWidth を渡すと、その値で計算する", () => {
    // 幅 2000px、右側の上限 400px: 下限 = max(0.5, 1 - 400/2000) = max(0.5, 0.8) = 0.8
    const result = clampSplitRatio(0.6, 2000, 400);
    expect(result).toBe(MAX_SPLIT_RATIO);
  });

  it("とても狭い画面でも、MIN_SPLIT_RATIO を下回らない", () => {
    // 幅 500px: 下限 = max(0.5, 1 - 900/500) = max(0.5, -0.8) = 0.5
    expect(clampSplitRatio(0.3, 500)).toBe(MIN_SPLIT_RATIO);
  });

  it("とても広い画面でも、右側の幅が MAX_RIGHT_WIDTH を超えない", () => {
    const containerWidth = 5000;
    const ratio = clampSplitRatio(0.5, containerWidth);
    const rightWidth = containerWidth * (1 - ratio);
    expect(rightWidth).toBeLessThanOrEqual(MAX_RIGHT_WIDTH);
  });
});
