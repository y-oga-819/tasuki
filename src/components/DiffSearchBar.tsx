import React, { useCallback, useEffect, useRef, useState } from "react";
import { useEditorStore } from "../store/editorStore";
import { findInPieces } from "../utils/diff-search";
import s from "./DiffSearchBar.module.css";

const highlightsSupported =
  typeof CSS !== "undefined" &&
  "highlights" in CSS &&
  typeof Highlight !== "undefined";

const HIGHLIGHT_CSS = `
::highlight(diff-search) { background-color: rgba(255, 200, 0, 0.35); }
::highlight(diff-search-current) { background-color: rgba(255, 150, 0, 0.6); }
`;

/** すべての文字のノードを集める。open な Shadow DOM の中もたどる */
function collectTextNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      nodes.push(node as Text);
      return;
    }
    if (node instanceof Element && node.shadowRoot) {
      walk(node.shadowRoot);
    }
    let child = node.firstChild;
    while (child) {
      walk(child);
      child = child.nextSibling;
    }
  }
  walk(root);
  return nodes;
}

/** コードの行は 1 行分をまとめ、ほかの文字は 1 つずつの組にする */
function groupByLine(nodes: Text[]): Text[][] {
  const groups: Text[][] = [];
  let currentLine: Element | null = null;
  for (const node of nodes) {
    const line = node.parentElement?.closest("[data-line]") ?? null;
    if (line && line === currentLine) groups[groups.length - 1].push(node);
    else groups.push([node]);
    currentLine = line;
  }
  return groups;
}

/** 差分の中身が描き変わったか。行番号の欄は、マウスを動かすだけで変わるので見ない */
function isContentChange({ target }: MutationRecord): boolean {
  return !(target instanceof Element && target.closest("[data-gutter]"));
}

/** 中身が変わってから探し直すまでの時間。続けて変わる分をまとめる */
const RESEARCH_DELAY_MS = 100;

/** Shadow DOM の中にも検索の色が付くように、::highlight() のスタイルを入れる */
const styledRoots = new WeakSet<ShadowRoot>();
function ensureShadowHighlightStyles(root: Node) {
  if (root instanceof Element && root.shadowRoot && !styledRoots.has(root.shadowRoot)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(HIGHLIGHT_CSS);
    root.shadowRoot.adoptedStyleSheets = [
      ...root.shadowRoot.adoptedStyleSheets,
      sheet,
    ];
    styledRoots.add(root.shadowRoot);
  }
  let child = root.firstChild;
  while (child) {
    if (child instanceof Element) ensureShadowHighlightStyles(child);
    child = child.nextSibling;
  }
}

interface DiffSearchBarProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}

export const DiffSearchBar: React.FC<DiffSearchBarProps> = ({
  scrollContainerRef,
  onClose,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  // 検索する文字を含むファイルを AllFileDiffs が描けるように、ストアに置く
  const query = useEditorStore((s) => s.searchQuery);
  const setQuery = useEditorStore((s) => s.setSearchQuery);
  const [matchCount, setMatchCount] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const rangesRef = useRef<Range[]>([]);

  const clearHighlights = useCallback(() => {
    if (!highlightsSupported) return;
    CSS.highlights!.delete("diff-search");
    CSS.highlights!.delete("diff-search-current");
  }, []);

  const applyHighlights = useCallback(
    (ranges: Range[], index: number) => {
      if (!highlightsSupported || ranges.length === 0) return;
      CSS.highlights!.set("diff-search", new Highlight(...ranges));
      if (index >= 0 && index < ranges.length) {
        CSS.highlights!.set(
          "diff-search-current",
          new Highlight(ranges[index]),
        );
      }
    },
    [],
  );

  const findMatches = useCallback(
    (q: string): Range[] => {
      if (!q || !scrollContainerRef.current) return [];
      ensureShadowHighlightStyles(scrollContainerRef.current);
      const ranges: Range[] = [];
      for (const nodes of groupByLine(collectTextNodes(scrollContainerRef.current))) {
        for (const { start, end } of findInPieces(nodes.map((n) => n.data), q)) {
          const range = new Range();
          range.setStart(nodes[start.piece], start.offset);
          range.setEnd(nodes[end.piece], end.offset);
          ranges.push(range);
        }
      }
      return ranges;
    },
    [scrollContainerRef],
  );

  const scrollToRange = useCallback(
    (range: Range) => {
      const container = scrollContainerRef.current;
      if (!container) return;
      const rangeRect = range.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      if (
        rangeRect.top < containerRect.top ||
        rangeRect.bottom > containerRect.bottom
      ) {
        container.scrollTop +=
          rangeRect.top - containerRect.top - containerRect.height / 3;
      }
    },
    [scrollContainerRef],
  );

  const doSearch = useCallback(
    (q: string) => {
      clearHighlights();
      const ranges = findMatches(q);
      rangesRef.current = ranges;
      setMatchCount(ranges.length);
      if (ranges.length > 0) {
        setCurrentIndex(0);
        applyHighlights(ranges, 0);
        scrollToRange(ranges[0]);
      } else {
        setCurrentIndex(-1);
      }
    },
    [clearHighlights, findMatches, applyHighlights, scrollToRange],
  );

  // 検索したあとに描かれたファイルや、色分けで作り直された行も探し直す
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!query || !container) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const watched = new WeakSet<Node>();
    const observer = new MutationObserver((records) => {
      if (records.some(isContentChange)) scheduleSearch();
    });

    // 描き直しが続いても待ち続けないように、予約があれば延ばさない
    function scheduleSearch() {
      timer ??= setTimeout(() => {
        timer = undefined;
        searchAgain();
      }, RESEARCH_DELAY_MS);
    }

    /** 新しく描かれたファイルの Shadow DOM も、変化を見る対象に足す */
    function watch(root: HTMLElement) {
      const shadowRoots = [...root.querySelectorAll("*")].flatMap((el) => el.shadowRoot ?? []);
      for (const node of [root, ...shadowRoots]) {
        if (watched.has(node)) continue;
        watched.add(node);
        observer.observe(node, { childList: true, subtree: true });
      }
    }

    function searchAgain() {
      if (!container) return;
      watch(container);
      if (rangesRef.current.length === 0) {
        doSearch(query);
        return;
      }
      // 見ている位置を動かさないように、番号だけを保って色を付け直す
      const ranges = findMatches(query);
      rangesRef.current = ranges;
      setMatchCount(ranges.length);
      clearHighlights();
      setCurrentIndex((prev) => {
        const next = Math.min(prev, ranges.length - 1);
        applyHighlights(ranges, next);
        return next;
      });
    }

    watch(container);
    // 変化を見始める前に描かれた分もあるので、1 度は探し直す
    scheduleSearch();
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [query, scrollContainerRef, doSearch, findMatches, clearHighlights, applyHighlights]);

  const navigate = useCallback(
    (direction: "next" | "prev") => {
      const ranges = rangesRef.current;
      if (ranges.length === 0) return;
      setCurrentIndex((prev) => {
        const next =
          direction === "next"
            ? (prev + 1) % ranges.length
            : (prev - 1 + ranges.length) % ranges.length;
        if (highlightsSupported) {
          CSS.highlights!.delete("diff-search-current");
          CSS.highlights!.set(
            "diff-search-current",
            new Highlight(ranges[next]),
          );
        }
        scrollToRange(ranges[next]);
        return next;
      });
    },
    [scrollToRange],
  );

  const handleClose = useCallback(() => {
    clearHighlights();
    rangesRef.current = [];
    onClose();
  }, [clearHighlights, onClose]);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    return () => {
      clearHighlights();
      setQuery("");
    };
  }, [clearHighlights, setQuery]);

  return (
    <div className={s.bar}>
      <input
        ref={inputRef}
        type="text"
        className={s.input}
        placeholder="Search in diff..."
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          doSearch(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            navigate(e.shiftKey ? "prev" : "next");
          }
          if (e.key === "Escape") {
            handleClose();
          }
        }}
      />
      {query && (
        <span className={s.count}>
          {matchCount > 0
            ? `${currentIndex + 1}/${matchCount}`
            : "No results"}
        </span>
      )}
      <button
        className={s.btn}
        title="Previous (Shift+Enter)"
        onClick={() => navigate("prev")}
        disabled={matchCount === 0}
      >
        &#x25B2;
      </button>
      <button
        className={s.btn}
        title="Next (Enter)"
        onClick={() => navigate("next")}
        disabled={matchCount === 0}
      >
        &#x25BC;
      </button>
      <button
        className={s.closeBtn}
        title="Close (Escape)"
        onClick={handleClose}
      >
        &#x2715;
      </button>
    </div>
  );
};
