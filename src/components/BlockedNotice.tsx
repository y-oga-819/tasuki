import React, { useLayoutEffect } from "react";
import { useBlockedStore } from "../store/blockedStore";
import s from "./BlockedNotice.module.css";

const LABELS: Record<string, string> = {
  "script-src": "Script",
  "style-src": "Style",
  "font-src": "Font",
  "img-src": "Image",
  "connect-src": "Connection",
  "frame-src": "Frame",
};

/** Docs の右上に出す印。止まるのは、たいてい文書の中身だから */
export const DocsBlockedNotice: React.FC = () => {
  const setDocsVisible = useBlockedStore((state) => state.setDocsVisible);
  useLayoutEffect(() => {
    setDocsVisible(true);
    return () => setDocsVisible(false);
  }, [setDocsVisible]);

  return <BlockedNotice className={s.docs} />;
};

/** 上のバーに出す印。Docs に出せない間だけ出す */
export const ToolbarBlockedNotice: React.FC = () => {
  const docsVisible = useBlockedStore((state) => state.docsVisible);
  return docsVisible ? null : <BlockedNotice />;
};

/** 画面の制限で何かを止めたときだけ出る印。押すと、止めたものを並べる */
const BlockedNotice: React.FC<{ className?: string }> = ({ className = "" }) => {
  const blocked = useBlockedStore((state) => state.blocked);
  if (blocked.length === 0) return null;

  return (
    <details className={`${s.notice} ${className}`}>
      <summary className={s.summary} title="Tasuki blocked some content">
        <span className={s.mark} aria-hidden="true">!</span>
        {blocked.length} blocked
      </summary>
      <div className={s.panel}>
        <p>Tasuki blocked these. To allow one, add its source to the rule in vite.config.ts.</p>
        <ul className={s.list}>
          {blocked.map(({ rule, source }) => (
            <li key={`${rule} ${source}`}>
              {LABELS[rule] ?? "Other"} <code>{source}</code>
              <span className={s.rule}>{rule}</span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
};
