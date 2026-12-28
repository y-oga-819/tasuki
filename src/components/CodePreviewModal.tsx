import React, { useCallback, useEffect, useState } from "react";
import { lspIncomingCalls, readFile } from "../utils/tauri-api";
import { addLineHighlights, previewRange } from "../utils/code-preview";
import { highlightCode } from "../utils/shiki";
import type { CallHierarchyCall } from "../types";
import s from "./CodePreviewModal.module.css";

interface CodePreviewModalProps {
  /** 最初に開く関数 */
  call: CallHierarchyCall;
  /** 呼び出し元をたどり始めた関数の名前。呼び出し先を開いたときは null */
  origin: string | null;
  onClose: () => void;
}

/** 関数のコードを出す窓。呼び出し元を押すと、1段ずつ上へたどれる。 */
export const CodePreviewModal: React.FC<CodePreviewModalProps> = ({ call, origin, onClose }) => {
  // たどってきた道。最後が、今開いている関数
  const [trail, setTrail] = useState<CallHierarchyCall[]>([call]);
  const current = trail[trail.length - 1];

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
          <span className={s.funcName}>{current.name}()</span>
          <span className={s.location}>
            {current.file_path}:{(current.call_lines[0] ?? current.line) + 1}
          </span>
          <button className={s.closeBtn} onClick={onClose} title="Close (Escape)">
            &#x2715;
          </button>
        </div>
        {(origin || trail.length > 1) && (
          <nav className={s.trail} aria-label="Caller trail">
            {origin && (
              <button type="button" onClick={onClose}>
                {origin}
              </button>
            )}
            {trail.map((step, i) => (
              <React.Fragment key={i}>
                {(origin || i > 0) && <span aria-hidden="true">←</span>}
                <button
                  type="button"
                  aria-current={i === trail.length - 1 ? "step" : undefined}
                  onClick={() => setTrail(trail.slice(0, i + 1))}
                >
                  {step.name}
                </button>
              </React.Fragment>
            ))}
          </nav>
        )}
        {/* 段が変わったら作り直し、前の段のコードや呼び出し元を残さない */}
        <PreviewBody
          key={trail.length}
          call={current}
          onOpenCaller={(caller) => setTrail([...trail, caller])}
        />
      </div>
    </div>
  );
};

const PreviewBody: React.FC<{
  call: CallHierarchyCall;
  onOpenCaller: (caller: CallHierarchyCall) => void;
}> = ({ call, onOpenCaller }) => {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [startLine, setStartLine] = useState(0);
  const [callers, setCallers] = useState<CallHierarchyCall[] | null>(null);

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

  // さらに上の呼び出し元を調べる。リポジトリの外の関数などで失敗したら「なし」とする
  useEffect(() => {
    let cancelled = false;
    lspIncomingCalls(call.file_path, call.line, call.character)
      .catch(() => [])
      .then((found) => {
        if (!cancelled) setCallers(found);
      });
    return () => {
      cancelled = true;
    };
  }, [call]);

  return (
    <>
      <div className={s.codeArea} style={{ "--start-line": startLine } as React.CSSProperties}>
        {error && <div className={s.error}>{error}</div>}
        {!error && !html && <div className={s.loading}>Loading...</div>}
        {html && <div className={s.codeBlock} dangerouslySetInnerHTML={{ __html: html }} />}
      </div>
      <div className={s.callers}>
        <div className={s.callersTitle}>
          {callers === null && "Finding callers..."}
          {callers?.length === 0 && "No callers found (entry point, or not traceable)"}
          {callers !== null && callers.length > 0 && `Called from (${callers.length})`}
        </div>
        {callers?.map((caller, i) => (
          <button
            key={`${caller.file_path}:${caller.line}:${i}`}
            type="button"
            className={s.caller}
            onClick={() => onOpenCaller(caller)}
          >
            <span>{caller.name}()</span>
            <span className={s.callerPath}>
              {caller.file_path}:{(caller.call_lines[0] ?? caller.line) + 1}
            </span>
          </button>
        ))}
      </div>
    </>
  );
};
