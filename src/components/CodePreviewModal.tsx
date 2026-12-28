import React, { useCallback, useEffect, useState } from "react";
import { readFile } from "../utils/tauri-api";
import { addLineHighlights, previewRange } from "../utils/code-preview";
import { highlightCode } from "../utils/shiki";
import type { CallHierarchyCall } from "../types";
import s from "./CodePreviewModal.module.css";

interface CodePreviewModalProps {
  call: CallHierarchyCall;
  onClose: () => void;
}

export const CodePreviewModal: React.FC<CodePreviewModalProps> = ({ call, onClose }) => {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startLine, setStartLine] = useState(0);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  // Prevent body scroll while modal is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Load and highlight code
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const lines = (await readFile(call.file_path)).split("\n");
        const { start, end, highlights } = previewRange(call, lines.length);
        const highlighted = await highlightCode(lines.slice(start, end).join("\n"), call.file_path);
        if (cancelled) return;
        setStartLine(start);
        setHtml(addLineHighlights(highlighted, highlights.map((line) => line - start)));
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [call]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      if (e.target === e.currentTarget) onClose();
    },
    [onClose],
  );

  return (
    <div className={s.modal} role="dialog" aria-label="Code preview" onClick={handleBackdropClick}>
      <div className={s.container} onClick={(e) => e.stopPropagation()}>
        <div className={s.header}>
          <span className={s.funcName}>{call.name}()</span>
          <span className={s.location}>
            {call.file_path}:{(call.call_lines[0] ?? call.line) + 1}
          </span>
          <button className={s.closeBtn} onClick={onClose} title="Close (Escape)">
            &#x2715;
          </button>
        </div>
        <div
          className={s.codeArea}
          style={{ "--start-line": startLine } as React.CSSProperties}
        >
          {error && <div className={s.error}>{error}</div>}
          {!error && !html && <div className={s.loading}>Loading...</div>}
          {html && (
            <div
              className={s.codeBlock}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
      </div>
    </div>
  );
};
