import React from "react";
import { useDiffStore } from "../store/diffStore";
import type { OtherChange } from "../utils/changed-lines";
import { getStatusColor, getStatusLabel } from "../utils/diff-utils";
import s from "./OtherChanges.module.css";

interface OtherChangesProps {
  changes: OtherChange[];
  defaultOpen: boolean;
}

/** 図にもカードにも出ない変更の一覧。行を押すと、左の差分がそのファイルへ動く */
export const OtherChanges: React.FC<OtherChangesProps> = ({ changes, defaultOpen }) => {
  const setSelectedFile = useDiffStore((state) => state.setSelectedFile);
  const sum = (key: "additions" | "deletions") => changes.reduce((n, c) => n + c[key], 0);

  return (
    <details className={s.section} open={defaultOpen}>
      <summary className={s.summary}>
        Other changes ({changes.length} file{changes.length !== 1 ? "s" : ""})
        <LineCount additions={sum("additions")} deletions={sum("deletions")} />
      </summary>
      <ul className={s.list}>
        {changes.map(({ path, status, additions, deletions }) => (
          <li key={path}>
            <button type="button" className={s.row} onClick={() => setSelectedFile(path)} title={path}>
              <span style={{ color: getStatusColor(status) }}>{getStatusLabel(status)}</span>
              <span className={s.path}>{path}</span>
              <LineCount additions={additions} deletions={deletions} />
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
};

const LineCount: React.FC<{ additions: number; deletions: number }> = ({ additions, deletions }) => (
  <span className={s.count}>
    {additions > 0 && <span className="stat-added">+{additions}</span>}
    {deletions > 0 && <span className="stat-deleted">-{deletions}</span>}
  </span>
);
