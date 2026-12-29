import { beforeEach, describe, expect, it, vi } from "vitest";
import { useReviewStore } from "../store/reviewStore";
import type { CommitGateData, ReviewComment } from "../types";
import * as api from "../utils/tauri-api";
import { loadReview, saveReview } from "../utils/review-file";

// ファイルの代わりに、書いた中身を変数に持つ
let file: CommitGateData | null = null;

vi.mock("../utils/tauri-api", () => ({
  readCommitGate: vi.fn(async () => file),
  writeCommitGate: vi.fn(async (status, threads, doc_threads) => {
    file = { version: 3, status, timestamp: "", threads, doc_threads };
    return "review.json";
  }),
  clearCommitGate: vi.fn(async () => {
    file = null;
  }),
}));

const comment = (id: string): ReviewComment => ({
  id,
  file_path: "src/App.tsx",
  line_start: 1,
  line_end: 1,
  code_snippet: "",
  body: "直してください",
  type: "comment",
  created_at: 0,
  author: "human",
});
const store = () => useReviewStore.getState();
const ids = () => store().getAllThreads().map((t) => t.root.id);

describe("指摘の保存", () => {
  // 前のテストの続きにならないように、ファイルがない状態を読んでおく
  beforeEach(async () => {
    file = null;
    await loadReview();
    vi.clearAllMocks();
  });

  it("承認も差し戻しもしていなくても保存し、開き直すと戻る", async () => {
    store().addThread("src/App.tsx", comment("1"));
    await saveReview();
    expect(file?.status).toBe("reviewing");

    store().setThreads([]);
    file = { ...file!, status: "rejected" };
    await loadReview();
    expect(ids()).toEqual(["1"]);
    expect(store().status).toBe("rejected");
  });

  it("自分で書いた変更は読み直さず、書いたあとに足した指摘を残す", async () => {
    store().addThread("src/App.tsx", comment("1"));
    await saveReview();
    store().addThread("src/App.tsx", comment("2"));
    await loadReview();
    expect(ids()).toEqual(["1", "2"]);
  });

  it("変わっていなければ書かず、残すものがなくなればファイルを消す", async () => {
    await saveReview();
    expect(api.writeCommitGate).not.toHaveBeenCalled();
    store().addThread("src/App.tsx", comment("1"));
    await saveReview();
    store().removeThread("1");
    await saveReview();
    expect(file).toBeNull();
  });

  it("コミットしたあとは、まだ解決していない指摘だけを残す", async () => {
    store().addThread("src/App.tsx", comment("1"));
    store().addThread("src/App.tsx", comment("2"));
    store().resolveThread("1");
    store().setStatus("approved");
    store().keepUnresolved();
    await saveReview();
    expect(file?.threads.map((t) => t.id)).toEqual(["2"]);
    expect(file?.status).toBe("reviewing");
  });
});
