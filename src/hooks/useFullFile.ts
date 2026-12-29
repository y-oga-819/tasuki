import { useEffect, useMemo, useState } from "react";
import type { FileDiff, FullContents } from "../types";
import { hasFullContents, withReadableHunk } from "../utils/diff-utils";
import * as api from "../utils/tauri-api";

interface Loaded {
  key: string;
  contents?: FullContents;
  error?: string;
}

interface FullFile {
  /** 全文が入った差分。読み込んでいる間と、読めなかったときは null */
  fullDiff: FileDiff | null;
  error?: string;
  /** 読み込んだ中身ごとに変わる値。差分に全文が入っているときは、変わらない */
  contentsKey: string;
}

/** 1 つのファイルの全文を用意する。差分に全文が入っていなければ、読み込む */
export function useFullFile(fileDiff: FileDiff): FullFile {
  const { file } = fileDiff;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const key = hasFullContents(fileDiff) ? "" : `${file.path}:${file.old_hash}:${file.content_hash}`;
  // 差分が更新されて中身が変わったら、前に読んだ全文は差分の行と合わないので使わない
  const current = loaded?.key === key ? loaded : undefined;
  const needsLoad = key !== "" && !current;

  useEffect(() => {
    if (!needsLoad) return;
    let cancelled = false;
    const finish = (result: Omit<Loaded, "key">) => {
      if (!cancelled) setLoaded({ key, ...result });
    };
    api.readFullFile(file).then(
      (contents) => finish({ contents }),
      (err) => finish({ error: String(err) }),
    );
    return () => {
      cancelled = true;
    };
  }, [needsLoad, key, file]);

  const contents = current?.contents;
  const fullDiff = useMemo(() => {
    if (key !== "" && !contents) return null;
    return withReadableHunk({ ...fileDiff, ...contents });
  }, [fileDiff, key, contents]);

  return { fullDiff, error: current?.error, contentsKey: key };
}
