import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { VirtualizerContext } from "@pierre/diffs/react";
import { useFullFile } from "../hooks/useFullFile";
import type { FileDiff } from "../types";
import { listChanges, stepChange, type LineTarget } from "../utils/change-navigation";
import { openCommentFormAtSelection } from "../utils/comment-form";
import { DiffVirtualizer } from "../utils/diff-virtualizer";
import { isFindKey, isTyping } from "../utils/keyboard";
import * as api from "../utils/tauri-api";
import { DiffSearchBar } from "./DiffSearchBar";
import { DiffBody } from "./DiffViewer";
import { ErrorBoundary } from "./ErrorBoundary";
import s from "./FullFileDialog.module.css";

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

interface FullFileDialogProps {
  fileDiff: FileDiff;
  /** 最初に見せる変更が、上から何番目か */
  initialChange: number;
  onClose: () => void;
}

/** 全文の行。描いたときに 1 回だけ、initialTarget の行を出す */
const FullFileBody: React.FC<{
  fileDiff: FileDiff;
  virtualizer: DiffVirtualizer;
  initialTarget: LineTarget | undefined;
}> = ({ fileDiff, virtualizer, initialTarget }) => {
  const target = useRef(initialTarget);
  useEffect(() => {
    if (target.current) virtualizer.scrollToLine(target.current);
  }, [virtualizer]);
  return <DiffBody fileDiff={fileDiff} showAllLines />;
};

/** 1 つのファイルを、変わっていない行も含めて上から下まで読むダイアログ */
export const FullFileDialog: React.FC<FullFileDialogProps> = ({ fileDiff, initialChange, onClose }) => {
  const { path, status, additions, deletions } = fileDiff.file;
  const { fullDiff, error, contentsKey } = useFullFile(fileDiff);
  const [virtualizer] = useState(() => new DiffVirtualizer());
  const scrollRef = useRef<HTMLDivElement>(null);
  const setScrollElement = useCallback(
    (el: HTMLDivElement | null) => {
      scrollRef.current = el;
      if (el) virtualizer.setup(el);
      else virtualizer.cleanUp();
    },
    [virtualizer],
  );

  // --- 変更の間の移動 ---
  const changes = useMemo(() => listChanges(fileDiff), [fileDiff]);
  const [index, setIndex] = useState(initialChange);
  // 開いたまま差分が更新されて、変更が減ることがある
  const current = Math.min(index, changes.length - 1);

  const goTo = useCallback(
    (step: 1 | -1) => {
      const places = changes.map((change) => virtualizer.getPlace(change));
      const next = stepChange(places, current, step);
      setIndex(next);
      if (changes[next]) virtualizer.scrollToLine(changes[next]);
    },
    [changes, current, virtualizer],
  );

  // 矢印キーですぐにスクロールできるようにし、閉じたら元の場所へ戻す
  useEffect(() => {
    const previous = document.activeElement;
    scrollRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  // --- このファイルの中の検索 ---
  const [searching, setSearching] = useState(false);
  const searched = useMemo(() => ({ files: fullDiff ? [fullDiff] : [] }), [fullDiff]);
  const closeSearch = useCallback(() => {
    setSearching(false);
    scrollRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isFindKey(e)) {
        e.preventDefault();
        setSearching(true);
        return;
      }
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") (searching ? closeSearch : onClose)();
      else if (e.key === "n") goTo(1);
      else if (e.key === "N") goTo(-1);
      else if (e.key === "c") openCommentFormAtSelection(searched.files);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [searched, goTo, onClose, searching, closeSearch]);

  return (
    <div
      className={s.backdrop}
      // click だと、文字を選ぶドラッグがダイアログの外で終わったときにも閉じてしまう
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={s.dialog} role="dialog" aria-modal="true" aria-label="Full file">
        <div className={s.header}>
          <span className={s.path} title={path}>
            {path}
          </span>
          <span className={s.stats}>
            {additions > 0 && <span className="stat-added">+{additions}</span>}
            {deletions > 0 && <span className="stat-deleted">-{deletions}</span>}
          </span>
          {changes.length > 0 && (
            <>
              <button type="button" className="layout-btn" title="Previous change (Shift+N)" onClick={() => goTo(-1)}>
                Previous
              </button>
              <span className={s.count} aria-label="Current change">
                {current + 1} / {changes.length}
              </span>
              <button type="button" className="layout-btn" title="Next change (n)" onClick={() => goTo(1)}>
                Next
              </button>
            </>
          )}
          {isTauri && status !== "deleted" && (
            <button
              type="button"
              className="layout-btn"
              title="Open this change in Zed"
              onClick={() => {
                api
                  .openInZed(path, changes[current]?.newLine)
                  .catch((err) => console.error("Failed to open in Zed:", err));
              }}
            >
              Zed
            </button>
          )}
          <button type="button" className={s.close} title="Close (Escape)" onClick={onClose}>
            &#x2715;
          </button>
        </div>
        {searching && (
          <DiffSearchBar
            scrollContainerRef={scrollRef}
            virtualizer={virtualizer}
            diff={searched}
            inFullFile
            onClose={closeSearch}
          />
        )}
        <div ref={setScrollElement} className={s.body} tabIndex={-1}>
          {fullDiff ? (
            <div data-file-path={path}>
              <ErrorBoundary>
                <VirtualizerContext.Provider value={virtualizer}>
                  <FullFileBody
                    key={contentsKey}
                    fileDiff={fullDiff}
                    virtualizer={virtualizer}
                    initialTarget={changes[current]}
                  />
                </VirtualizerContext.Provider>
              </ErrorBoundary>
            </div>
          ) : (
            <div className={s.message}>{error ? `Cannot show the full file. ${error}` : "Loading..."}</div>
          )}
        </div>
      </div>
    </div>
  );
};
