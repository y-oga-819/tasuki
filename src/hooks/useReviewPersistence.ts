import { useCallback, useEffect, useRef } from "react";
import { useReviewStore } from "../store/reviewStore";
import { gateToThreads, gateDocToDocComments, threadsToGate, docCommentsToGateDoc } from "../store/gate-convert";
import { eventBus } from "../utils/tauri-events";
import * as api from "../utils/tauri-api";
import { writeGateFile, getLastWrittenHash, clearLastWrittenHash } from "../utils/gate-writer";
import { appLogger } from "../utils/app-logger";

/**
 * レビューの状態を gate ファイルに保存し、起動時に復元する hook。
 *
 * - 起動したとき: gate ファイルを読み、ストアの形に変えて入れる
 * - 状態が変わったとき: gate ファイルの形に変えて、少し待ってから書く
 *   (承認も差し戻しもしていない間は書かない)
 * - gate-file-changed を受け取ったとき: gate ファイルを読み直して、ストアを更新する
 *   (自分で書いたときは除く)
 */
export function useReviewPersistence() {
  const {
    threads,
    docComments,
    status,
    setThreads,
    setDocComments,
    setStatus,
    setGateStatus,
    getAllThreads,
  } = useReviewStore();

  const loadedRef = useRef(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** gate ファイルを読んで、ストアを更新する */
  const loadGateFile = useCallback(async () => {
    try {
      const gateData = await api.readCommitGate();
      if (!gateData) return;

      // v2 以前の gate ファイルは使わない
      if (gateData.version < 3) {
        appLogger.warn("persistence", "Ignoring gate file with version < 3");
        return;
      }

      const reviewThreads = gateToThreads(gateData.threads);
      const loadedDocComments = gateDocToDocComments(gateData.doc_threads);

      setThreads(reviewThreads);
      setDocComments(loadedDocComments);
      setStatus(gateData.status);
      setGateStatus(gateData.status);
    } catch {
      // 読めないとき(Tauri の外など)は、空の状態から始める
    }
  }, [setThreads, setDocComments, setStatus, setGateStatus]);

  // 起動時に、gate ファイルから読み込む
  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    loadGateFile();
  }, [loadGateFile]);

  // 状態が変わるたびに、少し待ってから gate ファイルに保存する
  const save = useCallback(async () => {
    const currentStatus = useReviewStore.getState().status;
    if (!currentStatus) return;

    const allThreads = getAllThreads();
    const currentDocComments = useReviewStore.getState().docComments;

    const gateThreads = threadsToGate(allThreads);
    const gateDocThreads = docCommentsToGateDoc(currentDocComments);

    try {
      await writeGateFile(currentStatus, gateThreads, gateDocThreads);
    } catch (err) {
      appLogger.warn("persistence", "Failed to save gate file", err);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- threads / docComments / status が変わったら作り直す
  }, [threads, docComments, status, getAllThreads]);

  // 状態が変わったら、少し待ってから自動で保存する
  useEffect(() => {
    if (!loadedRef.current) return;

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = setTimeout(save, 500);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [save]);

  // Tauri の監視が送る gate-file-changed を受け取る
  useEffect(() => {
    let unlisten: (() => void) | undefined;

    (async () => {
      unlisten = await eventBus.listen("gate-file-changed", async () => {
        try {
          const gateData = await api.readCommitGate();

          // gate ファイルが消されたら、状態を最初に戻す
          if (!gateData) {
            setThreads([]);
            setDocComments([]);
            setStatus(null);
            setGateStatus("none");
            clearLastWrittenHash();
            return;
          }

          if (gateData.version < 3) return;

          const contentHash = JSON.stringify({
            gateThreads: gateData.threads,
            gateDocThreads: gateData.doc_threads,
            status: gateData.status,
          });

          // 自分で書いた変更なら、何もしない
          if (contentHash === getLastWrittenHash()) return;

          appLogger.warn("persistence", "Gate file changed externally, reloading");
          const reviewThreads = gateToThreads(gateData.threads);
          const loadedDocComments = gateDocToDocComments(gateData.doc_threads);

          setThreads(reviewThreads);
          setDocComments(loadedDocComments);
          setStatus(gateData.status);
          setGateStatus(gateData.status);
        } catch (err) {
          appLogger.warn("persistence", "Failed to reload gate file", err);
        }
      });
    })();

    return () => unlisten?.();
  }, [setThreads, setDocComments, setStatus, setGateStatus]);
}
