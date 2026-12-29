import { useCallback, useEffect, useRef } from "react";
import { useDiffStore } from "../store/diffStore";
import * as api from "../utils/tauri-api";
import type { DiffSource } from "../types";

/** 選んでいる差分の種類に合わせて、差分を取得する */
export function useDiff() {
  const {
    diffSource,
    setDiffResult,
    setIsLoading,
    setError,
    setSelectedFile,
    selectedFile,
    diffResult,
  } = useDiffStore();
  const sourceRef = useRef<DiffSource>(diffSource);
  // 今表示している差分の種類 (何も表示していないときは null)
  const loadedSourceRef = useRef<DiffSource | null>(null);
  const selectedFileRef = useRef<string | null>(selectedFile);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const pendingRef = useRef(false);

  useEffect(() => {
    selectedFileRef.current = selectedFile;
  }, [selectedFile]);

  const fetchDiffInner = useCallback(
    async (source: DiffSource) => {
      // 読み込み中は LayoutSwitch が画面全体を差し替えるので、書きかけのコメントと
      // スクロールの位置がなくなる。表示中の差分を取り直すときは、新しい差分が
      // 届くまで今の画面を残す。
      if (loadedSourceRef.current !== source) setIsLoading(true);
      setError(null);
      try {
        let result;
        switch (source.type) {
          case "uncommitted":
            result = await api.getDiff();
            break;
          case "unapproved":
            result = await api.getUnapprovedDiff();
            break;
          case "staged":
            result = await api.getStagedDiff();
            break;
          case "working":
            result = await api.getWorkingDiff();
            break;
          case "commit":
            result = await api.getCommitDiff(source.ref);
            break;
          case "range":
            result = await api.getRefDiff(source.from, source.to);
            break;
        }
        setDiffResult(result);
        loadedSourceRef.current = source;
        // 選択中のファイルが残っていれば、選択を保つ
        const currentSelected = selectedFileRef.current;
        const hasSelectedFile =
          currentSelected != null &&
          result.files.some((f) => f.file.path === currentSelected);
        if (result.files.length === 0) {
          setSelectedFile(null);
        } else if (!hasSelectedFile) {
          setSelectedFile(result.files[0].file.path);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setDiffResult(null);
        loadedSourceRef.current = null;
      } finally {
        setIsLoading(false);
      }
    },
    [setDiffResult, setIsLoading, setError, setSelectedFile],
  );

  const fetchDiff = useCallback(() => {
    if (inFlightRef.current) {
      pendingRef.current = true;
      return inFlightRef.current;
    }

    const run = async () => {
      do {
        pendingRef.current = false;
        await fetchDiffInner(sourceRef.current);
      } while (pendingRef.current);
    };

    const promise = run().finally(() => {
      inFlightRef.current = null;
    });
    inFlightRef.current = promise;
    return promise;
  }, [fetchDiffInner]);

  useEffect(() => {
    sourceRef.current = diffSource;
  }, [diffSource]);

  // 差分の種類が変わったら取得する
  useEffect(() => {
    fetchDiff();
  }, [diffSource, fetchDiff]);

  return { refetch: fetchDiff, diffResult };
}
