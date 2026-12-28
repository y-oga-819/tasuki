import type { GateThread, GateDocThread } from "../types";
import * as api from "./tauri-api";

/**
 * 最後に書いた gate ファイルの中身。
 * useReviewPersistence が、自分で書いた変更を飛ばすために使う。
 */
let lastWrittenHash: string | null = null;

export function getLastWrittenHash(): string | null {
  return lastWrittenHash;
}

export function clearLastWrittenHash(): void {
  lastWrittenHash = null;
}

/**
 * gate ファイルを書き、中身を覚えておく。
 * ファイルの監視が、自分で書いた変更とほかからの変更を見分けられるようになる。
 */
export async function writeGateFile(
  status: "approved" | "rejected",
  gateThreads: GateThread[],
  gateDocThreads: GateDocThread[],
): Promise<string> {
  const gatePath = await api.writeCommitGate(status, gateThreads, gateDocThreads);
  lastWrittenHash = JSON.stringify({ gateThreads, gateDocThreads, status });
  return gatePath;
}
