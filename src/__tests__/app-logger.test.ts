import { describe, it, expect, vi, beforeEach } from "vitest";
import { appLogger, type LogEntry } from "../utils/app-logger";

beforeEach(() => {
  appLogger.clear();
});

describe("appLogger", () => {
  it("警告を、発生元とともに記録する", () => {
    appLogger.warn("file-watcher", "Failed to start watcher");
    const entries = appLogger.getEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].level).toBe("warn");
    expect(entries[0].context).toBe("file-watcher");
    expect(entries[0].message).toBe("Failed to start watcher");
  });

  it("エラーを、Error オブジェクトとともに記録する", () => {
    const err = new Error("Network failure");
    appLogger.error("persistence", "Failed to save review", err);
    const entries = appLogger.getEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].level).toBe("error");
    expect(entries[0].error).toBe(err);
  });

  it("記録が上限の件数を超えない", () => {
    for (let i = 0; i < 150; i++) {
      appLogger.warn("test", `msg ${i}`);
    }
    expect(appLogger.getEntries().length).toBeLessThanOrEqual(100);
  });

  it("新しい記録があると、購読している関数を呼ぶ", () => {
    const handler = vi.fn<(entry: LogEntry) => void>();
    const unsub = appLogger.subscribe(handler);

    appLogger.warn("test", "hello");
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ message: "hello" }),
    );

    unsub();
    appLogger.warn("test", "world");
    expect(handler).toHaveBeenCalledTimes(1); // 購読をやめたあとは呼ばれない
  });

  it("clear ですべての記録を消す", () => {
    appLogger.warn("test", "msg");
    appLogger.clear();
    expect(appLogger.getEntries()).toHaveLength(0);
  });

  it("上限に達すると、新しい 100 件だけを残す", () => {
    for (let i = 0; i < 101; i++) {
      appLogger.warn("test", `msg ${i}`);
    }
    const entries = appLogger.getEntries();
    expect(entries).toHaveLength(100);
    // いちばん古い記録が消え、先頭は "msg 1" になる
    expect(entries[0].message).toBe("msg 1");
    expect(entries[99].message).toBe("msg 100");
  });

  it("複数の購読を、別々に扱う", () => {
    const handler1 = vi.fn<(entry: LogEntry) => void>();
    const handler2 = vi.fn<(entry: LogEntry) => void>();
    const unsub1 = appLogger.subscribe(handler1);
    const unsub2 = appLogger.subscribe(handler2);

    appLogger.warn("test", "hello");
    expect(handler1).toHaveBeenCalledTimes(1);
    expect(handler2).toHaveBeenCalledTimes(1);

    unsub1();
    appLogger.warn("test", "world");
    expect(handler1).toHaveBeenCalledTimes(1); // これ以上は呼ばれない
    expect(handler2).toHaveBeenCalledTimes(2); // こちらは続けて呼ばれる

    unsub2();
  });

  it("記録に時刻が入る", () => {
    const before = Date.now();
    appLogger.error("ctx", "msg");
    const after = Date.now();
    const entry = appLogger.getEntries()[0];
    expect(entry.timestamp).toBeGreaterThanOrEqual(before);
    expect(entry.timestamp).toBeLessThanOrEqual(after);
  });

  it("エラーを渡さないと、error は undefined になる", () => {
    appLogger.warn("test", "no error");
    const entry = appLogger.getEntries()[0];
    expect(entry.error).toBeUndefined();
  });

  it("警告は console.warn にも出す", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    appLogger.warn("ctx", "test message");
    expect(spy).toHaveBeenCalledWith("[ctx] test message", "");
    spy.mockRestore();
  });

  it("エラーは console.error にも出す", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new Error("boom");
    appLogger.error("ctx", "test message", err);
    expect(spy).toHaveBeenCalledWith("[ctx] test message", err);
    spy.mockRestore();
  });
});
