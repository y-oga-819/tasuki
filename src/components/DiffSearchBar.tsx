import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDiffStore } from "../store/diffStore";
import { useUiStore } from "../store/uiStore";
import type { DiffResult } from "../types";
import { searchDiff, type SearchMatch } from "../utils/diff-search";
import type { DiffVirtualizer } from "../utils/diff-virtualizer";
import { clearMatches, diffRoots, paintMatches } from "../utils/diff-search-highlight";
import s from "./DiffSearchBar.module.css";

/** 打っている途中の文字で、ファイルを次々に描かないように待つ時間 */
const REVEAL_DELAY_MS = 150;
/** 差分の中身が変わってから、色を付け直すまでの時間。続けて変わる分をまとめる */
const REPAINT_DELAY_MS = 100;
/** 描いたファイルの高さが決まるまで、見つけた所を画面の中に保つ時間 */
const JUMP_MS = 1500;

/** 差分の中身が描き変わったか。行番号の欄は、マウスを動かすだけで変わるので見ない */
function isContentChange({ target }: MutationRecord): boolean {
  return !(target instanceof Element && target.closest("[data-gutter]"));
}

function scrollToRange(container: Element, range: Range) {
  const rangeRect = range.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();
  if (rangeRect.top < containerRect.top || rangeRect.bottom > containerRect.bottom) {
    container.scrollTop += rangeRect.top - containerRect.top - containerRect.height / 3;
  }
}

interface DiffSearchBarProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  virtualizer: DiffVirtualizer;
  diff: Pick<DiffResult, "files"> | null;
  /** 1 つのファイルの全文から探す。変わっていない行も探し、折りたたみは見ない */
  inFullFile?: boolean;
  /** 見つけた所のファイルを、描いて開いてもらう */
  onReveal?: (filePath: string) => void;
  onClose: () => void;
}

export const DiffSearchBar: React.FC<DiffSearchBarProps> = ({
  scrollContainerRef,
  virtualizer,
  diff,
  inFullFile = false,
  onReveal,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const skipsCollapsed = useUiStore((s) => s.searchSkipsCollapsed);
  const setSkipsCollapsed = useUiStore((s) => s.setSearchSkipsCollapsed);
  // 除かないときは、折りたたみが変わっても探し直さない
  const skippedFiles = useDiffStore((s) => (skipsCollapsed && !inFullFile ? s.collapsedFiles : undefined));

  const matches = useMemo(
    () => searchDiff(diff, query, inFullFile, skippedFiles),
    [diff, query, inFullFile, skippedFiles],
  );
  const currentIndex = Math.min(index, matches.length - 1);
  const current: SearchMatch | undefined = matches[currentIndex];

  // 今いる所へ移動し、描いてある分に色を付ける。
  // 行はあとから描かれ、色分けでも作り直されるので、中身が変わるたびに付け直す
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !current) {
      clearMatches();
      return;
    }

    let jumping = true;
    let found = false;
    let repaintTimer: ReturnType<typeof setTimeout> | undefined;
    const watched = new WeakSet<Node>();
    const observer = new MutationObserver((records) => {
      if (!records.some(isContentChange)) return;
      repaintTimer ??= setTimeout(() => {
        repaintTimer = undefined;
        paint();
      }, REPAINT_DELAY_MS);
    });

    function paint() {
      if (!container) return;
      for (const root of [container, ...diffRoots(container)]) {
        if (watched.has(root)) continue;
        watched.add(root);
        observer.observe(root, { childList: true, subtree: true });
      }
      const range = paintMatches(container, matches, currentIndex);
      if (range) found = true;
      if (!current || !jumping) return;
      if (range) scrollToRange(container, range);
      else virtualizer.scrollToLine(current);
    }

    paint();
    const revealTimer = setTimeout(() => onReveal?.(current.filePath), REVEAL_DELAY_MS);
    const jumpTimer = setTimeout(() => {
      jumping = false;
      if (found) return;
      // 行が見つからなければ、せめてファイルの先頭まで移動する
      container
        .querySelector(`[data-file-path="${CSS.escape(current.filePath)}"]`)
        ?.scrollIntoView({ block: "start" });
    }, JUMP_MS);

    return () => {
      clearTimeout(repaintTimer);
      clearTimeout(revealTimer);
      clearTimeout(jumpTimer);
      observer.disconnect();
    };
  }, [matches, current, currentIndex, onReveal, scrollContainerRef, virtualizer]);

  const navigate = (step: 1 | -1) => {
    if (matches.length === 0) return;
    setIndex((currentIndex + step + matches.length) % matches.length);
  };

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
    return clearMatches;
  }, []);

  return (
    <div className={s.bar}>
      <input
        ref={inputRef}
        type="text"
        className={s.input}
        placeholder={inFullFile ? "Search in this file..." : "Search in diff..."}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            navigate(e.shiftKey ? -1 : 1);
          }
          if (e.key === "Escape") {
            onClose();
          }
        }}
      />
      {query && (
        <span className={s.count}>
          {matches.length > 0
            ? `${currentIndex + 1}/${matches.length}`
            : "No results"}
        </span>
      )}
      <button
        className={s.btn}
        title="Previous (Shift+Enter)"
        onClick={() => navigate(-1)}
        disabled={matches.length === 0}
      >
        &#x25B2;
      </button>
      <button
        className={s.btn}
        title="Next (Enter)"
        onClick={() => navigate(1)}
        disabled={matches.length === 0}
      >
        &#x25BC;
      </button>
      {!inFullFile && (
        <button
          className={`layout-btn ${skipsCollapsed ? "active" : ""}`}
          title="Search only in files that are not collapsed"
          aria-pressed={skipsCollapsed}
          onClick={() => {
            setSkipsCollapsed(!skipsCollapsed);
            setIndex(0);
          }}
        >
          Skip collapsed
        </button>
      )}
      <button
        className={s.closeBtn}
        title="Close (Escape)"
        onClick={onClose}
      >
        &#x2715;
      </button>
    </div>
  );
};
