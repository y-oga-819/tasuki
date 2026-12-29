// 調べるための試作。マージしない
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FileDiff as PierreFileDiff, VirtualizerContext } from "@pierre/diffs/react";
import { useDiffStore } from "../store/diffStore";
import type { FileDiff } from "../types";
import { toPierreDiff } from "../utils/diff-utils";
import { DIFF_METRICS, DiffVirtualizer } from "../utils/diff-virtualizer";
import m from "./CodePreviewModal.module.css";

const OPTIONS = {
  theme: { dark: "github-dark", light: "github-light" },
  themeType: "dark",
  disableFileHeader: true,
  expandUnchanged: true,
  diffIndicators: "bars",
  lineDiffType: "word-alt",
  hunkSeparators: "metadata",
  collapsedContextThreshold: 0,
} as const;

/** 変更のまとまりごとの、最初に変わった行 */
function changes(fileDiff: FileDiff) {
  return fileDiff.hunks.flatMap((hunk) => {
    const line = hunk.lines.find((l) => l.origin !== " ");
    if (!line) return [];
    return line.origin === "+"
      ? [{ filePath: fileDiff.file.path, side: "additions" as const, line: line.new_lineno! }]
      : [{ filePath: fileDiff.file.path, side: "deletions" as const, line: line.old_lineno! }];
  });
}

const View: React.FC<{ fileDiff: FileDiff; diffStyle: "split" | "unified"; onClose: () => void }> = ({ fileDiff, diffStyle, onClose }) => {
  const [virtualizer] = useState(() => new DiffVirtualizer());
  const setScroll = useCallback(
    (el: HTMLDivElement | null) => (el ? virtualizer.setup(el) : virtualizer.cleanUp()),
    [virtualizer],
  );
  const pierre = useMemo(() => {
    const t = performance.now();
    const diff = toPierreDiff(fileDiff);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__parseMs = performance.now() - t;
    return diff;
  }, [fileDiff]);
  const list = useMemo(() => changes(fileDiff), [fileDiff]);
  const [at, setAt] = useState(0);
  const options = useMemo(() => ({ ...OPTIONS, diffStyle }), [diffStyle]);

  useEffect(() => {
    if (list[at]) virtualizer.scrollToLine(list[at]);
  }, [at, list, virtualizer]);

  return (
    <div className={m.modal} role="dialog" aria-label="File view">
      <div className={m.container} style={{ width: "92vw", height: "90vh", maxHeight: "90vh" }}>
        <div className={m.header}>
          <span className={m.funcName}>{fileDiff.file.path}</span>
          <span className={m.location}>+{fileDiff.file.additions} -{fileDiff.file.deletions}</span>
          <button className="layout-btn" onClick={() => setAt(Math.max(0, at - 1))}>Prev change</button>
          <span className={m.location} style={{ margin: 0 }}>{at + 1} / {list.length}</span>
          <button className="layout-btn" onClick={() => setAt(Math.min(list.length - 1, at + 1))}>Next change</button>
          <button className={m.closeBtn} onClick={onClose} title="Close (Escape)">&#x2715;</button>
        </div>
        <div ref={setScroll} data-spike-scroll style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
          <div data-file-path={fileDiff.file.path}>
            <VirtualizerContext.Provider value={virtualizer}>
              <PierreFileDiff fileDiff={pierre} options={options} metrics={DIFF_METRICS} />
            </VirtualizerContext.Provider>
          </div>
        </div>
      </div>
    </div>
  );
};

export const FileViewSpike: React.FC = () => {
  const diffResult = useDiffStore((s) => s.diffResult);
  const [target, setTarget] = useState<{ path: string; diffStyle: "split" | "unified" } | null>(null);
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__openFile = (path: string | null, diffStyle: "split" | "unified" = "split") =>
      setTarget(path ? { path, diffStyle } : null);
  }, []);
  const fileDiff = target && diffResult?.files.find((f) => f.file.path === target.path);
  if (!fileDiff) return null;
  return <View key={target.path + target.diffStyle} fileDiff={fileDiff} diffStyle={target.diffStyle} onClose={() => setTarget(null)} />;
};
