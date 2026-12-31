import React, { useEffect, useMemo, useRef, useState } from "react";
import { useInspectorStore, type MethodCard } from "../store/inspectorStore";
import { useDiffStore } from "../store/diffStore";
import { findOtherChanges } from "../utils/changed-lines";
import { highlightCode } from "../utils/shiki";
import { ChangeMap, ChangeMapNotes } from "./ChangeMap";
import { CodePreviewModal } from "./CodePreviewModal";
import { OtherChanges } from "./OtherChanges";
import type { CallHierarchyCall, InspectorProgress } from "../types";
import s from "./InspectorPanel.module.css";

interface PreviewTarget {
  call: CallHierarchyCall;
  /** 呼び出し元をたどり始めた関数の名前。呼び出し先を開いたときは null */
  origin: string | null;
}

/** 右側に出す、変わった関数の一覧。自動で調べる。 */
export const InspectorPanel: React.FC = () => {
  const {
    methods, analyzing, progress, error, analyzeAll, retry, setDefinitionHtml, toggleCollapse, setUnfolded, reset,
  } = useInspectorStore();
  const diffResult = useDiffStore((state) => state.diffResult);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // 図の箱を押すたびに新しい値になる。同じ箱をもう一度押しても、カードへ動く
  const [jump, setJump] = useState<{ index: number } | null>(null);
  const cardListRef = useRef<HTMLDivElement>(null);

  const updateProgress = useInspectorStore((state) => state.updateProgress);

  // バックエンドから届く inspector:progress を受け取る
  useEffect(() => {
    if (typeof window === "undefined" || !("__TAURI__" in window)) return;
    let disposed = false;
    let unlistenFn: (() => void) | null = null;

    import("@tauri-apps/api/event").then(({ listen }) => {
      if (disposed) return;
      listen<InspectorProgress>("inspector:progress", (event) => {
        updateProgress(event.payload);
      }).then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlistenFn = fn;
        }
      });
    });

    return () => {
      disposed = true;
      unlistenFn?.();
    };
  }, [updateProgress]);

  // 前に失敗していたら、タブを開き直したときにもう一度調べる
  useEffect(() => {
    if (useInspectorStore.getState().error) reset();
  }, [reset]);

  // 差分が届いたら、自動で調べる
  useEffect(() => {
    if (diffResult && !analyzing) {
      analyzeAll(diffResult);
    }
  }, [diffResult, analyzing, analyzeAll]);

  // 関数が届いたら、コードに Shiki で色を付ける
  useEffect(() => {
    let cancelled = false;

    for (const m of methods) {
      if (m.definition_code && !m.definitionHtml) {
        const key = methodKey(m);
        highlightCode(m.definition_code, m.file_path).then((html) => {
          if (cancelled) return;
          // 色を付けている間に並びが変わることがあるので、番号ではなくキーで探す
          const current = useInspectorStore.getState().methods;
          const idx = current.findIndex((c) => methodKey(c) === key);
          if (idx >= 0 && !current[idx].definitionHtml) {
            setDefinitionHtml(idx, html);
          }
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [methods, setDefinitionHtml]);

  // カードを開いたあとの位置に合わせるため、描き終わってから動かす
  useEffect(() => {
    if (jump) cardListRef.current?.children[jump.index]?.scrollIntoView({ block: "start" });
  }, [jump]);

  const selectFromMap = (index: number) => {
    if (methods[index].collapsed) toggleCollapse(index);
    setSelectedKey(methodKey(methods[index]));
    setJump({ index });
  };

  // 解析が終わるまでは、どの変更がカードに出るか分からない
  const otherChanges = useMemo(
    () => (diffResult && !analyzing && !error ? findOtherChanges(diffResult, methods) : []),
    [diffResult, methods, analyzing, error],
  );

  return (
    <div className={s.panel}>
      <div className={s.header}>
        <span className={s.title}>
          Inspector
          {analyzing && <span className={s.loadingSpinner} />}
        </span>
        {analyzing && (
          <span className={s.progressInfo}>
            {/* 見つけた関数を調べ終わっても続いているのは、別の言語の読み込みを待っているとき */}
            {progress.done < progress.total ? `${progress.done}/${progress.total}` : "Loading the project..."}
          </span>
        )}
        {!analyzing && methods.length > 0 && (
          <span className={s.progressInfo}>
            {methods.length} method{methods.length !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {analyzing && progress.total > 0 && (
        <div className={s.progressBar}>
          <div
            className={s.progressFill}
            style={{ width: `${(progress.done / progress.total) * 100}%` }}
          />
        </div>
      )}

      {error && (
        <div className={s.errorState} role="alert">
          <p>{error}</p>
          {diffResult && <button onClick={() => retry(diffResult)}>Retry</button>}
        </div>
      )}

      {!analyzing && !error && methods.length === 0 && (
        <div className={s.emptyState}>
          {diffResult ? "No changed methods detected" : "Waiting for diff data..."}
        </div>
      )}

      {methods.length > 1 && (
        <>
          <ChangeMap
            methods={methods}
            selected={methods.findIndex((m) => methodKey(m) === selectedKey)}
            onSelect={selectFromMap}
            onUnfold={setUnfolded}
          />
          <ChangeMapNotes methods={methods} />
        </>
      )}

      {otherChanges.length > 0 && (
        <OtherChanges changes={otherChanges} defaultOpen={methods.length === 0} />
      )}

      <div className={s.cardList} ref={cardListRef}>
        {methods.map((method, index) => (
          <MethodCardView
            key={methodKey(method)}
            method={method}
            selected={methodKey(method) === selectedKey}
            onToggle={() => {
              toggleCollapse(index);
              setSelectedKey(methodKey(method));
            }}
            onPreview={setPreviewTarget}
          />
        ))}
      </div>

      {previewTarget && (
        <CodePreviewModal
          call={previewTarget.call}
          origin={previewTarget.origin}
          onClose={() => setPreviewTarget(null)}
        />
      )}
    </div>
  );
};

// ---- 関数のカード ----

const MethodCardView: React.FC<{
  method: MethodCard;
  selected: boolean;
  onToggle: () => void;
  onPreview: (target: PreviewTarget) => void;
}> = ({ method, selected, onToggle, onPreview }) => {
  const changeClass =
    method.change_type === "added"
      ? s.changeAdded
      : method.change_type === "deleted"
        ? s.changeDeleted
        : s.changeModified;

  return (
    <div className={selected ? s.cardSelected : s.card}>
      <button type="button" className={s.cardHeader} onClick={onToggle}>
        <span className={`${s.changeTag} ${changeClass}`}>{method.change_type}</span>
        <span className={s.methodName}>{method.name}()</span>
        <span className={s.filePath}>
          {method.file_path}:{method.start_line + 1}
        </span>
      </button>

      {!method.collapsed && (
        <div className={s.cardBody}>
          {method.hover_info && (
            <div className={s.hoverInfo} title={method.hover_info}>
              {method.hover_info}
            </div>
          )}

          {/* 関数のコード */}
          {method.definition_code && (
            <div className={s.section}>
              <div className={s.sectionTitle}>Definition</div>
              <div
                className={s.codeBlock}
                dangerouslySetInnerHTML={{
                  __html: method.definitionHtml ?? escapeHtml(method.definition_code),
                }}
              />
            </div>
          )}

          {/* 呼び出し元 */}
          <CallSection
            title="Callers"
            calls={method.callers}
            onClickCall={(call) => onPreview({ call, origin: method.name })}
          />

          {/* 呼び出し先 */}
          <CallSection
            title="Callees"
            calls={method.callees}
            onClickCall={(call) => onPreview({ call, origin: null })}
          />
        </div>
      )}
    </div>
  );
};

// ---- 呼び出し元と呼び出し先の欄 ----

const CallSection: React.FC<{
  title: string;
  calls: CallHierarchyCall[];
  onClickCall: (call: CallHierarchyCall) => void;
}> = ({ title, calls, onClickCall }) => {
  if (calls.length === 0) return null;

  return (
    <div className={s.section}>
      <div className={s.sectionTitle}>
        {title} <span className={s.sectionCount}>({calls.length})</span>
      </div>
      <ul className={s.callList}>
        {calls.map((call, i) => (
          <li key={`${call.file_path}:${call.line}:${i}`}>
            <button
              type="button"
              className={s.callItemClickable}
              onClick={() => onClickCall(call)}
              title="Click to preview code"
            >
              <span className={s.callName}>{call.name}()</span>
              <span className={s.callLocation}>
                {call.file_path}:{(call.call_lines[0] ?? call.line) + 1}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** 並びや中身が変わっても、同じ関数だと分かる名前 */
function methodKey(method: MethodCard): string {
  return `${method.file_path}:${method.start_line}`;
}

function escapeHtml(text: string): string {
  return `<pre><code>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</code></pre>`;
}
