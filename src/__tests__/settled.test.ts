import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whenSettled } from "../utils/settled";

describe("whenSettled", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("続けて呼ばれている間は動かさず、止まってから 1 回だけ動かす", () => {
    const run = vi.fn();
    const fit = whenSettled(run, 100);
    // つまみのドラッグ: 16 ミリ秒ごとに 60 回
    for (let i = 0; i < 60; i++) {
      fit.schedule();
      vi.advanceTimersByTime(16);
    }
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("止まったあとにもう一度呼ばれたら、また動かす", () => {
    const run = vi.fn();
    const fit = whenSettled(run, 100);
    fit.schedule();
    vi.advanceTimersByTime(100);
    fit.schedule();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("待っている間にやめたら、動かさない", () => {
    const run = vi.fn();
    const fit = whenSettled(run, 100);
    fit.schedule();
    fit.cancel();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });
});
