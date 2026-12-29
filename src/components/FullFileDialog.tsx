import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileDiff as PierreFileDiff, VirtualizerContext } from "@pierre/diffs/react";
import { useUiStore } from "../store/uiStore";
import type { FileDiff } from "../types";
import { toPierreDiff } from "../utils/diff-utils";
import { DIFF_METRICS, DiffVirtualizer } from "../utils/diff-virtualizer";
import { PIERRE_LOOK } from "../utils/pierre-options";
import { ErrorBoundary } from "./ErrorBoundary";
import s from "./FullFileDialog.module.css";

interface FullFileDialogProps {
  fileDiff: FileDiff;
  onClose: () => void;
}

/** 1 つのファイルを、変わっていない行も含めて上から下まで読むダイアログ */
export const FullFileDialog: React.FC<FullFileDialogProps> = ({ fileDiff, onClose }) => {
  const { path, additions, deletions } = fileDiff.file;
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

  const pierreDiff = useMemo(() => toPierreDiff(fileDiff), [fileDiff]);
  const diffStyle = useUiStore((s) => s.diffLayout);
  const overflow = useUiStore((s) => s.diffOverflow);
  // 全文を読むまでにファイルが変わると、差分の行しか出せない。そのときに開こうとすると、Pierre がエラーになる
  const expandUnchanged = !pierreDiff.isPartial;
  const options = useMemo(
    () => ({ ...PIERRE_LOOK, diffStyle, overflow, expandUnchanged }),
    [diffStyle, overflow, expandUnchanged],
  );

  // 矢印キーですぐにスクロールできるようにし、閉じたら元の場所へ戻す
  useEffect(() => {
    const previous = document.activeElement;
    scrollRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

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
          <button type="button" className={s.close} title="Close (Escape)" onClick={onClose}>
            &#x2715;
          </button>
        </div>
        <div ref={setScrollElement} className={s.body} tabIndex={-1}>
          <div data-file-path={path}>
            <ErrorBoundary>
              <VirtualizerContext.Provider value={virtualizer}>
                <PierreFileDiff fileDiff={pierreDiff} options={options} metrics={DIFF_METRICS} />
              </VirtualizerContext.Provider>
            </ErrorBoundary>
          </div>
        </div>
      </div>
    </div>
  );
};
