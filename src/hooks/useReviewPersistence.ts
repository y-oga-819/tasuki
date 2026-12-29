import { useEffect } from "react";
import { useReviewStore } from "../store/reviewStore";
import { eventBus } from "../utils/tauri-events";
import { loadReview, saveReview } from "../utils/review-file";
import { appLogger } from "../utils/app-logger";

const load = () =>
  loadReview().catch((err) => appLogger.warn("persistence", "Failed to load gate file", err));

/**
 * 指摘と判定を、gate ファイルに保存して復元する hook。
 *
 * - 起動したときと、Claude Code などがファイルを変えたとき: 読んで画面に出す
 * - 指摘か判定が変わったとき: 少し待ってから保存する
 */
export function useReviewPersistence() {
  const { threads, docComments, status } = useReviewStore();

  useEffect(() => {
    load();
    const listening = eventBus.listen("gate-file-changed", load);
    return () => {
      listening.then((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      saveReview().catch((err) =>
        appLogger.warn("persistence", "Failed to save gate file", err),
      );
    }, 500);
    return () => clearTimeout(timer);
  }, [threads, docComments, status]);
}
