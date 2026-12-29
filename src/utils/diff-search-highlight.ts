import type { SearchMatch } from "./diff-search";

const highlightsSupported =
  typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight !== "undefined";

const HIGHLIGHT_CSS = `
::highlight(diff-search) { background-color: rgba(255, 200, 0, 0.35); }
::highlight(diff-search-current) { background-color: rgba(255, 150, 0, 0.6); }
`;

/** Shadow DOM の中にも検索の色が付くように、::highlight() のスタイルを入れる */
const styledRoots = new WeakSet<ShadowRoot>();
function ensureHighlightStyles(root: ShadowRoot) {
  if (styledRoots.has(root)) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(HIGHLIGHT_CSS);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  styledRoots.add(root);
}

/** 描いてある差分の Shadow DOM を、すべて返す */
export function diffRoots(container: Element): ShadowRoot[] {
  return [...container.querySelectorAll("diffs-container")].flatMap((el) => el.shadowRoot ?? []);
}

/** 描いてある行を「どちら側か:行番号」で引けるようにする */
function rowsByLine(root: ShadowRoot): Map<string, HTMLElement> {
  const rows = new Map<string, HTMLElement>();
  for (const code of root.querySelectorAll("code")) {
    const isOldSide = code.hasAttribute("data-deletions");
    for (const row of code.querySelectorAll<HTMLElement>("[data-line]")) {
      const deleted = isOldSide || row.dataset.lineType === "change-deletion";
      rows.set(`${deleted ? "deletions" : "additions"}:${row.dataset.line}`, row);
    }
  }
  return rows;
}

/** 行の中の start から end までの範囲。行は色分けのために、細かい文字のノードに分かれている */
function textRange(row: HTMLElement, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = new Range();
  let passed = 0;
  let started = false;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (!started && start < passed + node.length) {
      range.setStart(node, start - passed);
      started = true;
    }
    if (started && end <= passed + node.length) {
      range.setEnd(node, end - passed);
      return range;
    }
    passed += node.length;
  }
  return null;
}

/** 今いる所の前後で、色を付ける数。1 万か所に色を付けると、画面が数秒固まる */
const PAINTED_AROUND = 300;

/**
 * 描いてある行のうち、今いる所の近くで見つけた文字に色を付ける。
 * 今いる所を描いてあれば、その範囲を返す。
 */
export function paintMatches(
  container: Element,
  matches: SearchMatch[],
  currentIndex: number,
): Range | null {
  const byFile = new Map<string, SearchMatch[]>();
  const near = matches.slice(Math.max(0, currentIndex - PAINTED_AROUND), currentIndex + PAINTED_AROUND);
  for (const match of near) {
    const inFile = byFile.get(match.filePath);
    if (inFile) inFile.push(match);
    else byFile.set(match.filePath, [match]);
  }

  const ranges: Range[] = [];
  let currentRange: Range | null = null;
  for (const root of diffRoots(container)) {
    const filePath = root.host.closest("[data-file-path]")?.getAttribute("data-file-path");
    const inFile = filePath ? byFile.get(filePath) : undefined;
    if (!inFile) continue;

    ensureHighlightStyles(root);
    const rows = rowsByLine(root);
    for (const match of inFile) {
      const row = rows.get(`${match.side}:${match.line}`);
      const range = row ? textRange(row, match.start, match.end) : null;
      if (!range) continue;
      ranges.push(range);
      if (match === matches[currentIndex]) currentRange = range;
    }
  }

  if (highlightsSupported) {
    const all = new Highlight();
    for (const range of ranges) all.add(range);
    CSS.highlights.set("diff-search", all);
    CSS.highlights.set("diff-search-current", new Highlight(...(currentRange ? [currentRange] : [])));
  }
  return currentRange;
}

export function clearMatches() {
  if (!highlightsSupported) return;
  CSS.highlights.delete("diff-search");
  CSS.highlights.delete("diff-search-current");
}
