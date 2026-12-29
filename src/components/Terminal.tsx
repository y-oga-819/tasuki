import React, { useEffect, useRef, useState, useCallback } from "react";
import "@xterm/xterm/css/xterm.css";
import { useTerminalManager } from "./TerminalManagerContext";
import { whenSettled } from "../utils/settled";
import s from "./Terminal.module.css";

/** 幅や高さの変化が止まったとみなすまでの時間(ミリ秒) */
const RESIZE_SETTLE_MS = 100;

export const TerminalPanel: React.FC<{ visible: boolean }> = ({ visible }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const manager = useTerminalManager();

  // Search bar state (React-managed UI)
  const [searchVisible, setSearchVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Wire up the manager's search toggle callback
  useEffect(() => {
    manager.setOnSearchToggle((v) => {
      setSearchVisible(v);
      if (v) requestAnimationFrame(() => searchInputRef.current?.focus());
      if (!v) setSearchQuery("");
    });
    return () => {
      manager.setOnSearchToggle(null);
    };
  }, [manager]);

  // Keep manager's search visible ref in sync
  useEffect(() => {
    manager.setSearchVisible(searchVisible);
  }, [manager, searchVisible]);

  // Initialize / re-attach terminal when visible
  useEffect(() => {
    if (visible && containerRef.current) {
      manager.init(containerRef.current);
    }
    return () => {
      manager.detach();
    };
  }, [visible, manager]);

  // Re-fit on visibility change
  useEffect(() => {
    if (visible && manager.isInitialized) {
      requestAnimationFrame(() => {
        manager.fit();
        manager.focus();
      });
    }
  }, [visible, manager]);

  // 枠の大きさが変わったら、動きが止まってから 1 回だけ合わせる。
  // Claude Code は幅が変わるたびに描き直し、前の画面が履歴に残る。
  // ドラッグの間ずっと合わせ続けると、折り返した線が履歴にたまる。
  useEffect(() => {
    if (!visible || !containerRef.current) return;
    const fit = whenSettled(() => manager.fit(), RESIZE_SETTLE_MS);
    const observer = new ResizeObserver(fit.schedule);
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      fit.cancel();
    };
  }, [visible, manager]);

  const closeSearch = useCallback(() => {
    manager.closeSearch();
    setSearchVisible(false);
    setSearchQuery("");
  }, [manager]);

  const doSearch = useCallback(
    (query: string, direction: "next" | "prev" = "next") => {
      if (!query) return;
      if (direction === "next") {
        manager.findNext(query);
      } else {
        manager.findPrev(query);
      }
    },
    [manager],
  );

  return (
    <div
      className={`${s.container} ${visible ? "" : s.hidden}`}
      ref={containerRef}
    >
      {searchVisible && (
        <div className={s.searchBar}>
          <input
            ref={searchInputRef}
            type="text"
            className={s.searchInput}
            placeholder="Search..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              doSearch(e.target.value, "next");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                doSearch(searchQuery, e.shiftKey ? "prev" : "next");
              }
              if (e.key === "Escape") {
                closeSearch();
              }
            }}
          />
          <button
            className={s.searchBtn}
            title="Previous (Shift+Enter)"
            onClick={() => doSearch(searchQuery, "prev")}
          >
            &#x25B2;
          </button>
          <button
            className={s.searchBtn}
            title="Next (Enter)"
            onClick={() => doSearch(searchQuery, "next")}
          >
            &#x25BC;
          </button>
          <button
            className={s.closeBtn}
            title="Close (Escape)"
            onClick={closeSearch}
          >
            &#x2715;
          </button>
        </div>
      )}
    </div>
  );
};
