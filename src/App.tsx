import React, { useEffect, useCallback, useRef, useState } from "react";
import { WorkerPoolContextProvider } from "@pierre/diffs/react";
import { Toolbar } from "./components/Toolbar";
import { FileSidebar } from "./components/FileSidebar";
import { MainContent } from "./components/MainContent";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { StaleBanner } from "./components/StaleBanner";
import { useDiffStore } from "./store/diffStore";
import { useDocStore } from "./store/docStore";
import { useDiff } from "./hooks/useDiff";
import { useFileWatcher } from "./hooks/useFileWatcher";
import { usePendingCommit } from "./hooks/usePendingCommit";
import { useReviewPersistence } from "./hooks/useReviewPersistence";
import { TerminalManagerProvider } from "./components/TerminalManagerContext";
import * as api from "./utils/tauri-api";

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

const DEFAULT_SIDEBAR_WIDTH = 260;
const MIN_SIDEBAR_WIDTH = 160;
const MAX_SIDEBAR_WIDTH = 500;

const App: React.FC = () => {
  const { setRepoPath, setRepoInfo } = useDiffStore();
  const { setDocFiles, setDesignDocs, setReviewDocs, setSelectedDoc } = useDocStore();
  const { refetch } = useDiff();

  // サイドバーの幅を変える
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);
  const draggingRef = useRef(false);
  const rafIdRef = useRef(0);

  const handleSidebarPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    draggingRef.current = true;
    document.body.style.userSelect = "none";
  }, []);

  const handleSidebarPointerMove = useCallback((e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    const { clientX } = e;
    cancelAnimationFrame(rafIdRef.current);
    rafIdRef.current = requestAnimationFrame(() => {
      setSidebarWidth(
        Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, clientX)),
      );
    });
  }, []);

  const handleSidebarPointerUp = useCallback(() => {
    draggingRef.current = false;
    document.body.style.userSelect = "";
    cancelAnimationFrame(rafIdRef.current);
  }, []);

  const handleSidebarKeyDown = useCallback((e: React.KeyboardEvent) => {
    const step = 20; // キーを 1 回押すごとに動かす幅(px)
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSidebarWidth((prev) => Math.max(MIN_SIDEBAR_WIDTH, prev - step));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setSidebarWidth((prev) => Math.min(MAX_SIDEBAR_WIDTH, prev + step));
    }
  }, []);

  useEffect(() => {
    return () => cancelAnimationFrame(rafIdRef.current);
  }, []);

  // レビューのコメントを保存し、起動時に復元する
  useReviewPersistence();

  // 起動時に、リポジトリのパスとドキュメントの一覧を取得する
  useEffect(() => {
    (async () => {
      try {
        const path = await api.getRepoPath();
        setRepoPath(path);
      } catch {
        // Tauri の外では取得できないので、仮の値を入れる
        setRepoPath(window.location.pathname || "/");
      }

      try {
        const info = await api.getRepoInfo();
        setRepoInfo(info);
      } catch {
        // Tauri の外では失敗することがある
      }

      try {
        const docs = await api.listDocs();
        setDocFiles(docs);
        if (docs.length > 0) {
          setSelectedDoc(docs[0]);
        }
      } catch {
        // Tauri の外では失敗することがある
      }

      try {
        const designDocs = await api.listDesignDocs();
        setDesignDocs(designDocs);
      } catch {
        // Tauri の外では失敗することがある
      }

      try {
        const reviewDocs = await api.listReviewDocs();
        setReviewDocs(reviewDocs);
      } catch {
        // Tauri の外では失敗することがある
      }
    })();
  }, [setRepoPath, setRepoInfo, setDocFiles, setDesignDocs, setReviewDocs, setSelectedDoc]);

  // ターミナルが動いているときは、閉じる前に確認する
  useEffect(() => {
    if (!isTauri) return;

    let unlisten: (() => void) | undefined;
    (async () => {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const { ask } = await import("@tauri-apps/plugin-dialog");
      const appWindow = getCurrentWindow();
      unlisten = await appWindow.onCloseRequested(async (event) => {
        try {
          const alive = await api.isTerminalAlive();
          if (alive) {
            const confirmed = await ask(
              "ターミナルセッションが実行中です。終了しますか？",
              { title: "Tasuki", kind: "warning" },
            );
            if (!confirmed) {
              event.preventDefault();
              return;
            }
            await api.killTerminal();
          }
        } catch {
          // 調べられなかったときは、そのまま閉じる
        }
      });
    })();

    return () => unlisten?.();
  }, []);

  // ファイルの変更を監視する(HEAD の変化、更新を促すバナー、ウィンドウに戻ったときの自動更新)
  useFileWatcher(refetch);
  usePendingCommit();

  return (
    <WorkerPoolContextProvider
      poolOptions={{
        workerFactory: () =>
          new Worker(
            new URL("@pierre/diffs/worker/worker.js", import.meta.url),
            { type: "module" },
          ),
      }}
      highlighterOptions={{
        theme: { dark: "github-dark", light: "github-light" },
        // 既定の "shiki-js" は、WebKit の正規表現の不具合(26.0 まで)で、行の途中から始まる
        // TypeScript のコメントに色が付かない。Mac のアプリは WebKit で動くので、WASM 版を使う
        preferredHighlighter: "shiki-wasm",
      }}
    >
      <TerminalManagerProvider>
      <ErrorBoundary>
        <div className="app">
          <Toolbar />
          <StaleBanner onRefresh={refetch} />
          <div className="app-body">
            <FileSidebar style={{ width: sidebarWidth }} />
            <div
              className="sidebar-resize-handle"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize sidebar"
              aria-valuenow={Math.round(sidebarWidth)}
              aria-valuemin={MIN_SIDEBAR_WIDTH}
              aria-valuemax={MAX_SIDEBAR_WIDTH}
              tabIndex={0}
              onPointerDown={handleSidebarPointerDown}
              onPointerMove={handleSidebarPointerMove}
              onPointerUp={handleSidebarPointerUp}
              onKeyDown={handleSidebarKeyDown}
            />
            <MainContent />
          </div>
        </div>
      </ErrorBoundary>
      </TerminalManagerProvider>
    </WorkerPoolContextProvider>
  );
};

export default App;
