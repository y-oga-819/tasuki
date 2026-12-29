import React from "react";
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

/**
 * 画面の制限で何かを止めたときだけ、Docs の右上に出る印。押すと、止めたものを並べる。
 * 止まるのはたいてい文書の中身なので、Docs を見ていない間は出さない。
 */
export const BlockedNotice: React.FC = () => {
  const blocked = useBlockedStore((state) => state.blocked);
  if (blocked.length === 0) return null;

  return (
    <details className={s.notice}>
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
