import { docCommentsToGateDoc, gateDocToDocComments, gateToThreads, threadsToGate } from "../store/gate-convert";
import { useDiffStore } from "../store/diffStore";
import { useReviewStore } from "../store/reviewStore";
import type { DocComment, ReviewStatus, ReviewThread } from "../types";
import { shownContents } from "./shown-contents";
import * as api from "./tauri-api";

/** 指摘と判定を、ファイルに書く形にする */
const toFile = (status: ReviewStatus, threads: ReviewThread[], docComments: DocComment[]) => ({
  status,
  threads: threadsToGate(threads),
  docThreads: docCommentsToGateDoc(docComments),
});

/**
 * 最後に読み書きしたときの、ファイルの中身。読み終わるまでは null。
 * 自分で書いた変更を読み直さないためと、読む前の空の状態で上書きしないために使う。
 */
let synced: string | null = null;

/** 指摘と判定をファイルに書き、ファイルのパスを返す */
export async function writeReview(status: ReviewStatus): Promise<string> {
  const { getAllThreads, docComments } = useReviewStore.getState();
  const review = toFile(status, getAllThreads(), docComments);
  const path = await api.writeCommitGate(review.status, review.threads, review.docThreads);
  synced = JSON.stringify(review);
  return path;
}

/** 指摘か判定が変わっていれば保存する。残すものがなければ、ファイルを消す */
export async function saveReview() {
  const { status, getAllThreads, docComments } = useReviewStore.getState();
  const threads = getAllThreads();
  const content = JSON.stringify(toFile(status, threads, docComments));
  if (synced === null || content === synced) return;

  if (status !== "reviewing" || threads.length > 0 || docComments.length > 0) {
    await writeReview(status);
  } else {
    await api.clearCommitGate();
    synced = content;
  }
}

/** ファイルを読んで画面に出す。ファイルがなければ、指摘も判定もない状態にする */
export async function loadReview() {
  const file = await api.readCommitGate();
  // v2 以前のファイルは使わない
  const gate = file && file.version >= 3 ? file : null;
  // 起動したときに残っている差し戻しは、前のレビューのもの。今度のレビューは、まだ判定していない
  const lastRejected = synced === null && gate?.status === "rejected";
  const status = lastRejected ? "reviewing" : (gate?.status ?? "reviewing");
  const threads = gateToThreads(gate?.threads ?? []);
  const docComments = gateDocToDocComments(gate?.doc_threads ?? []);

  const content = JSON.stringify(toFile(status, threads, docComments));
  if (content === synced) return;
  synced = content;

  const { setThreads, setDocComments, setStatus, setGateStatus } = useReviewStore.getState();
  setThreads(threads);
  setDocComments(docComments);
  setStatus(status);
  setGateStatus(status === "reviewing" ? "none" : status);
}

/** 指摘したファイルの承認を外す。いま出ている中身を承認していなければ、何も変わらない */
export async function withdrawApproval(filePath: string) {
  const { status, setStatus, setGateStatus } = useReviewStore.getState();
  if (status === "approved") {
    setStatus("reviewing");
    setGateStatus("none");
  }
  const hash = shownContents(useDiffStore.getState().diffResult)[filePath];
  if (hash) await api.updateApprovals({ [filePath]: hash }, false);
}
