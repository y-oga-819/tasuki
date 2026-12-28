import { useEffect, useRef, useCallback } from "react";

import * as api from "../utils/tauri-api";
import { eventBus } from "../utils/tauri-events";
import { useDiffStore } from "../store/diffStore";
import { useReviewStore } from "../store/reviewStore";
import { appLogger } from "../utils/app-logger";

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

/**
 * ファイルの変更を監視し、差分が古くなったことを扱う。
 *
 * - HEAD の SHA が変わった → すぐに更新し、レビューのコメントをすべて消す
 *   (コメントを付けた差分が、コミットされたため)
 * - 作業ツリーが変わった → 更新を促すバナーを出す(更新は利用者が行う)
 * - ウィンドウに戻った → 差分が古ければ、自動で更新する
 */
export function useFileWatcher(refetch: () => void, debounceMs = 400) {
  const lastHeadShaRef = useRef<string | null>(null);
  const { setIsStale } = useDiffStore();
  const {
    setThreads,
    setDocComments,
    setStatus,
    setGateStatus,
  } = useReviewStore();

  // 差分を取り直し、古いという印を消す
  const refreshAndClearStale = useCallback(() => {
    setIsStale(false);
    refetch();
  }, [refetch, setIsStale]);

  // ファイルが変わったら、コミットゲートを無効にする
  const invalidateGate = useCallback(async () => {
    const currentGateStatus = useReviewStore.getState().gateStatus;
    if (currentGateStatus === "approved" || currentGateStatus === "rejected") {
      try {
        await api.clearCommitGate();
      } catch {
        /* 失敗しても続ける */
      }
      setGateStatus("invalidated");
      setStatus(null);
    }
  }, [setGateStatus, setStatus]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let timerId: number | undefined;

    const handleFilesChanged = async () => {
      try {
        const status = await api.checkChanges();

        // 初回は、HEAD の SHA を覚えるだけにする
        if (lastHeadShaRef.current === null) {
          lastHeadShaRef.current = status.head_sha;
        }

        const headChanged = status.head_sha !== lastHeadShaRef.current;
        lastHeadShaRef.current = status.head_sha;

        if (headChanged) {
          // HEAD が変わった → すぐに更新し、コメントをすべて消す
          appLogger.warn("file-watcher", "HEAD SHA changed, refreshing and clearing comments");
          setThreads([]);
          setDocComments([]);
          setStatus(null);
          refreshAndClearStale();
          await invalidateGate();
        } else if (status.has_changes) {
          // 作業ツリーが変わった → 古いという印を付ける(バナーが出る)
          setIsStale(true);
          await invalidateGate();
        }
      } catch (err) {
        appLogger.warn("file-watcher", "check_changes failed, falling back to direct refresh", err);
        // 調べられないときは、そのまま更新する
        refreshAndClearStale();
      }
    };

    (async () => {
      // 最初の HEAD の SHA を覚える
      try {
        const status = await api.checkChanges();
        lastHeadShaRef.current = status.head_sha;
      } catch {
        // 失敗しても、最初の変更のときに覚えるので問題ない
      }

      try {
        await api.startWatching();
        unlisten = await eventBus.listen<string[]>("files-changed", () => {
          if (timerId !== undefined) {
            window.clearTimeout(timerId);
          }
          timerId = window.setTimeout(() => {
            timerId = undefined;
            handleFilesChanged();
          }, debounceMs);
        });
      } catch (err) {
        appLogger.warn("file-watcher", "Failed to start file watcher", err);
      }
    })();

    return () => {
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
      }
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounceMs]);

  // 差分が古いときは、ウィンドウに戻ると自動で更新する
  useEffect(() => {
    let unlistenFocus: (() => void) | undefined;

    if (isTauri) {
      // Tauri: Rust 側が送る window-focus-changed を受け取る
      (async () => {
        unlistenFocus = await eventBus.listen<boolean>("window-focus-changed", (focused) => {
          if (focused && useDiffStore.getState().isStale) {
            appLogger.warn("file-watcher", "Window focused while stale, auto-refreshing");
            refreshAndClearStale();
          }
        });
      })();
    } else {
      // ブラウザ: visibilitychange を使う
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible" && useDiffStore.getState().isStale) {
          appLogger.warn("file-watcher", "Tab visible while stale, auto-refreshing");
          refreshAndClearStale();
        }
      };
      document.addEventListener("visibilitychange", onVisibilityChange);
      unlistenFocus = () => document.removeEventListener("visibilitychange", onVisibilityChange);
    }

    return () => unlistenFocus?.();
  }, [refreshAndClearStale]);
}
