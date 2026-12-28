import { describe, it, expect } from "vitest";
import {
  clampScale,
  MIN_SCALE,
  MAX_SCALE,
  ZOOM_STEP,
} from "../utils/zoom";

describe("clampScale", () => {
  it("倍率が小さすぎると、MIN_SCALE にそろえる", () => {
    expect(clampScale(-1)).toBe(MIN_SCALE);
    expect(clampScale(0)).toBe(MIN_SCALE);
    expect(clampScale(0.1)).toBe(MIN_SCALE);
  });

  it("倍率が大きすぎると、MAX_SCALE にそろえる", () => {
    expect(clampScale(10)).toBe(MAX_SCALE);
    expect(clampScale(5.5)).toBe(MAX_SCALE);
  });

  it("範囲の中の倍率は、そのまま返す", () => {
    expect(clampScale(1)).toBe(1);
    expect(clampScale(2.5)).toBe(2.5);
    expect(clampScale(MIN_SCALE)).toBe(MIN_SCALE);
    expect(clampScale(MAX_SCALE)).toBe(MAX_SCALE);
  });

  it("1 倍から拡大しても、範囲に収まる", () => {
    const zoomed = clampScale(1 + ZOOM_STEP * 2);
    expect(zoomed).toBeGreaterThan(1);
    expect(zoomed).toBeLessThanOrEqual(MAX_SCALE);
  });

  it("1 倍から縮小しても、範囲に収まる", () => {
    const zoomed = clampScale(1 - ZOOM_STEP * 2);
    expect(zoomed).toBeLessThan(1);
    expect(zoomed).toBeGreaterThanOrEqual(MIN_SCALE);
  });

  it("拡大をくり返すと、MAX_SCALE で止まる", () => {
    let scale = 1;
    for (let i = 0; i < 100; i++) {
      scale = clampScale(scale + ZOOM_STEP);
    }
    expect(scale).toBe(MAX_SCALE);
  });

  it("縮小をくり返すと、MIN_SCALE で止まる", () => {
    let scale = 1;
    for (let i = 0; i < 100; i++) {
      scale = clampScale(scale - ZOOM_STEP);
    }
    expect(scale).toBe(MIN_SCALE);
  });
});
