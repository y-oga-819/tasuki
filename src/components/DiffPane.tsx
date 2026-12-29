import React, { useCallback, useEffect, useRef, useState } from "react";
import { VirtualizerContext } from "@pierre/diffs/react";
import { useDiffStore } from "../store/diffStore";
import { useEditorStore } from "../store/editorStore";
import { DiffViewer } from "./DiffViewer";
import { DiffSearchBar } from "./DiffSearchBar";
import { FullFileDialog } from "./FullFileDialog";
import { ErrorBoundary } from "./ErrorBoundary";
import type { DiffResult, FileDiff } from "../types";
import { changeInView, listChanges } from "../utils/change-navigation";
import { canOpenFullFile, toLineRange } from "../utils/diff-utils";
import { DiffVirtualizer } from "../utils/diff-virtualizer";
import s from "./DiffPane.module.css";

const isMac =
  typeof navigator !== "undefined" && navigator.platform.includes("Mac");

/** 表示位置のずれを減らすため、hunk の行数から仮の高さを求める */
function estimateHeight(fileDiff: FileDiff): number {
  let totalLines = 0;
  for (const hunk of fileDiff.hunks) {
    totalLines += hunk.lines.length;
  }
  return Math.max(64, totalLines * 20 + 48);
}

/**
 * 差分を、画面に近づいたときに初めて描く。
 * 先に読み込めるように、IntersectionObserver の rootMargin を広めに取っている。
 * 一度描いたら、スクロールの位置と状態を保つために残しておく。
 */
const LazyDiffViewer: React.FC<{
  fileDiff: FileDiff;
  forceMount: boolean;
  onOpenFullFile: (filePath: string) => void;
}> = ({ fileDiff, forceMount, onOpenFullFile }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(forceMount);
  // 描いている途中で状態を変え、これ以降は差分を残しておく
  if (forceMount && !mounted) setMounted(true);

  useEffect(() => {
    if (mounted) return;
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setMounted(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [mounted]);

  if (!mounted) {
    return (
      <div
        ref={ref}
        className={s.placeholder}
        style={{ height: estimateHeight(fileDiff) }}
        data-file-path={fileDiff.file.path}
      />
    );
  }

  return (
    <ErrorBoundary>
      <DiffViewer fileDiff={fileDiff} onOpenFullFile={onOpenFullFile} />
    </ErrorBoundary>
  );
};

/** 最初から描いておくファイルの数(先頭から数える) */
const EAGER_MOUNT_COUNT = 5;

/** すべてのファイルの差分を並べる。selectedFile が変わると、そこまでスクロールする */
const AllFileDiffs: React.FC<{
  /** 検索で見つけた所のファイル。離れていても描く */
  revealedFile: string | null;
  onOpenFullFile: (filePath: string) => void;
}> = ({ revealedFile, onOpenFullFile }) => {
  const diffResult = useDiffStore((s) => s.diffResult);
  const diffSource = useDiffStore((s) => s.diffSource);
  const selectedFile = useDiffStore((s) => s.selectedFile);
  const containerRef = useRef<HTMLDivElement>(null);
  const prevFileRef = useRef<string | null>(null);

  // 選んだことのあるファイルと、検索で移動したファイルを覚えておき、必ず描く
  const [forceMounted, setForceMounted] = useState<ReadonlySet<string>>(new Set());
  for (const path of [selectedFile, revealedFile]) {
    if (path && !forceMounted.has(path)) {
      setForceMounted((prev) => new Set(prev).add(path));
    }
  }

  // collapsedFiles と toggleFileCollapse は getState() で読む。購読すると、
  // 折りたたむたびに AllFileDiffs 全体が描き直される(折りたたみは DiffViewer が購読する)
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (!selectedFile || selectedFile === prevFileRef.current) return;
    prevFileRef.current = selectedFile;

    const { collapsedFiles, toggleFileCollapse } = useDiffStore.getState();
    if (collapsedFiles.has(selectedFile)) {
      toggleFileCollapse(selectedFile);
    }

    // 差分が描かれるのを待ってからスクロールする
    requestAnimationFrame(() => {
      const el = containerRef.current?.querySelector(
        `[data-file-path="${CSS.escape(selectedFile)}"]`,
      );
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [selectedFile]);
  /* eslint-enable react-hooks/exhaustive-deps */

  if (!diffResult || diffResult.files.length === 0) {
    const unapprovedOnly = "unapproved" in diffSource && diffSource.unapproved;
    return (
      <div className={s.noChanges}>
        <p>{unapprovedOnly ? "Nothing left to approve." : "No changes detected."}</p>
        <p className={s.hint}>
          {unapprovedOnly
            ? "Files that change after approval will appear here."
            : "Make changes to the repository and they will appear here."}
        </p>
      </div>
    );
  }

  return (
    <div ref={containerRef}>
      {diffResult.files.map((fd, i) => (
        <div key={fd.file.path} className={s.file} data-file-path={fd.file.path}>
          <LazyDiffViewer
            fileDiff={fd}
            forceMount={
              i < EAGER_MOUNT_COUNT ||
              forceMounted.has(fd.file.path)
            }
            onOpenFullFile={onOpenFullFile}
          />
        </div>
      ))}
    </div>
  );
};

/** キーで開くファイル。選んだファイルが画面に出ていればそれを、なければ一番上に出ているファイルを選ぶ */
function findFileInView(scroller: HTMLElement, selectedFile: string | null): string | null {
  const view = scroller.getBoundingClientRect();
  const paths = [...scroller.querySelectorAll("[data-file-path]")]
    .filter((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      // 端が画面の縁に重なっただけのファイルは、出ているとみなさない
      return bottom > view.top + 1 && top < view.bottom - 1;
    })
    .map((el) => el.getAttribute("data-file-path"));
  return paths.find((path) => path === selectedFile) ?? paths[0] ?? null;
}

/** 差分の表示。差分の中を検索する欄(Cmd+F)と、1 つのファイルを通して読むダイアログが付く */
export const DiffPane: React.FC = () => {
  const scrollRef = useRef<HTMLDivElement>(null);
  // 描く行を減らすには、スクロールする要素を Virtualizer に渡す必要がある
  const [virtualizer] = useState(() => new DiffVirtualizer());
  const setScrollElement = useCallback(
    (el: HTMLDivElement | null) => {
      scrollRef.current = el;
      if (el) virtualizer.setup(el);
      else virtualizer.cleanUp();
    },
    [virtualizer],
  );
  const { diffResult, selectedFile, setSelectedFile } = useDiffStore();
  // 検索は今の差分から見つけた所を持っているので、差分が入れ替わったら閉じる
  const [searchedDiff, setSearchedDiff] = useState<DiffResult | null>(null);
  const searchVisible = searchedDiff !== null && searchedDiff === diffResult;
  const [revealedFile, setRevealedFile] = useState<string | null>(null);
  const revealFile = useCallback((path: string) => {
    const { collapsedFiles, toggleFileCollapse } = useDiffStore.getState();
    if (collapsedFiles.has(path)) toggleFileCollapse(path);
    setRevealedFile(path);
  }, []);
  // 全文をダイアログで開いているファイルと、最初に見せる変更
  const [opened, setOpened] = useState<{ filePath: string; change: number } | null>(null);
  const openFullFile = useCallback(
    (filePath: string) => {
      const files = useDiffStore.getState().diffResult?.files;
      const fileDiff = files?.find((f) => f.file.path === filePath);
      if (!fileDiff || !canOpenFullFile(fileDiff)) return;
      const places = listChanges(fileDiff).map((change) => virtualizer.getPlace(change));
      setOpened({ filePath, change: changeInView(places) });
    },
    [virtualizer],
  );
  const closeFullFile = useCallback(() => setOpened(null), []);
  const openedDiff = diffResult?.files.find((f) => f.file.path === opened?.filePath);
  const isDialogOpen = openedDiff !== undefined && canOpenFullFile(openedDiff);
  // 更新でファイルが差分からなくなったら、閉じる。差分に戻ってきても、勝手に開かないようにする
  if (opened && !isDialogOpen) setOpened(null);

  // 1 文字打つたびに描き直さないように、使う値だけを購読する
  const lineSelection = useEditorStore((s) => s.lineSelection);
  const commentFormTarget = useEditorStore((s) => s.commentFormTarget);
  const setCommentFormTarget = useEditorStore((s) => s.setCommentFormTarget);

  useEffect(() => {
    // ダイアログを開いている間は、後ろの一覧を動かさない
    if (isDialogOpen) return;
    const handler = (e: KeyboardEvent) => {
      if ((isMac ? e.metaKey : e.ctrlKey) && e.key === "f") {
        e.preventDefault();
        setSearchedDiff(diffResult);
        return;
      }

      // 入力欄に文字を打っているときは、何もしない
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      // Cmd+C のコピーなどを横取りしないように、文字のキーだけを押したときに動かす
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const files = diffResult?.files;
      if (!files || files.length === 0) return;

      switch (e.key) {
        case "j":
        case "k": {
          e.preventDefault();
          const idx = files.findIndex((f) => f.file.path === selectedFile);
          const next = e.key === "j"
            ? Math.min(idx + 1, files.length - 1)
            : Math.max(idx - 1, 0);
          setSelectedFile(files[next].file.path);
          break;
        }
        case "n":
        case "N": {
          e.preventDefault();
          // ファイルのヘッダーの間を移動する
          const headers = scrollRef.current?.querySelectorAll(".dv-file-header");
          if (!headers || headers.length === 0) break;
          const container = scrollRef.current!;
          const scrollTop = container.scrollTop;
          const offset = 10; // 今のヘッダーで止まらないように、少し余裕を持たせる

          if (e.key === "n") {
            // 今のスクロール位置より下にある、次のヘッダー
            for (const h of headers) {
              const top = (h as HTMLElement).offsetTop;
              if (top > scrollTop + offset) {
                container.scrollTo({ top, behavior: "smooth" });
                break;
              }
            }
          } else {
            // 今のスクロール位置より上にある、前のヘッダー
            for (let i = headers.length - 1; i >= 0; i--) {
              const top = (headers[i] as HTMLElement).offsetTop;
              if (top < scrollTop - offset) {
                container.scrollTo({ top, behavior: "smooth" });
                break;
              }
            }
          }
          break;
        }
        case "o": {
          // 見ているファイルの全文を、ダイアログで開く
          const filePath = scrollRef.current && findFileInView(scrollRef.current, selectedFile);
          if (!filePath) break;
          e.preventDefault();
          openFullFile(filePath);
          break;
        }
        case "c": {
          // 選択中の行に、コメントの入力欄を開く
          if (commentFormTarget) break; // もう開いている
          const fileDiff = files.find((f) => f.file.path === lineSelection?.file);
          if (lineSelection && fileDiff) {
            e.preventDefault();
            setCommentFormTarget({
              filePath: lineSelection.file,
              range: toLineRange(fileDiff, lineSelection.range),
            });
          }
          break;
        }
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [diffResult, selectedFile, setSelectedFile, lineSelection, commentFormTarget, setCommentFormTarget, isDialogOpen, openFullFile]);

  return (
    <div className={s.wrapper}>
      {searchVisible && (
        <DiffSearchBar
          scrollContainerRef={scrollRef}
          virtualizer={virtualizer}
          diffResult={diffResult}
          onReveal={revealFile}
          onClose={() => setSearchedDiff(null)}
        />
      )}
      <div className={s.scrollContainer} ref={setScrollElement}>
        <div className={s.content}>
          <VirtualizerContext.Provider value={virtualizer}>
            <AllFileDiffs revealedFile={revealedFile} onOpenFullFile={openFullFile} />
          </VirtualizerContext.Provider>
        </div>
      </div>
      {opened && isDialogOpen && (
        <FullFileDialog fileDiff={openedDiff} initialChange={opened.change} onClose={closeFullFile} />
      )}
    </div>
  );
};
