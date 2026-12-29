import React, { useMemo, useCallback } from "react";
import { FileDiff as PierreFileDiff } from "@pierre/diffs/react";
import type {
  DiffLineAnnotation,
} from "@pierre/diffs/react";
import type {
  SelectedLineRange,
  FileDiffOptions,
} from "@pierre/diffs";
import { useUiStore } from "../store/uiStore";
import { useDiffStore } from "../store/diffStore";
import { useEditorStore } from "../store/editorStore";
import { useReviewStore } from "../store/reviewStore";
import type { CommentFormTarget } from "../store/editorStore";
import { CodeSnippet } from "./CodeSnippet";
import s from "./DiffViewer.module.css";

const isMac =
  typeof navigator !== "undefined" && navigator.platform.includes("Mac");
import type { FileDiff, LineRange, ReviewThread } from "../types";
import {
  canOpenFullFile,
  formatLineRef,
  getCodeSnippet,
  hasChangedLines,
  hasFullContents,
  isNearDiff,
  toLineRange,
  toPierreDiff,
} from "../utils/diff-utils";
import { DIFF_METRICS } from "../utils/diff-virtualizer";
import { withdrawApproval } from "../utils/review-file";

// --- 変更の種類のアイコン(@pierre/diffs のもの) ---

const changeTypeIcons: Record<string, React.ReactNode> = {
  modified: (
    <svg viewBox="0 0 16 16" className={s.changeIconModified}>
      <path d="M1.5 8c0 1.613.088 2.806.288 3.704.196.88.478 1.381.802 1.706s.826.607 1.706.802c.898.2 2.091.288 3.704.288s2.806-.088 3.704-.288c.88-.195 1.381-.478 1.706-.802s.607-.826.802-1.706c.2-.898.288-2.091.288-3.704s-.088-2.806-.288-3.704c-.195-.88-.478-1.381-.802-1.706s-.826-.606-1.706-.802C10.806 1.588 9.613 1.5 8 1.5s-2.806.088-3.704.288c-.88.196-1.381.478-1.706.802s-.606.826-.802 1.706C1.588 5.194 1.5 6.387 1.5 8M0 8c0-6.588 1.412-8 8-8s8 1.412 8 8-1.412 8-8 8-8-1.412-8-8m8 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6" fill="currentColor"/>
    </svg>
  ),
  added: (
    <svg viewBox="0 0 16 16" className={s.changeIconAdded}>
      <path d="M8 4a.75.75 0 0 1 .75.75v2.5h2.5a.75.75 0 0 1 0 1.5h-2.5v2.5a.75.75 0 0 1-1.5 0v-2.5h-2.5a.75.75 0 0 1 0-1.5h2.5v-2.5A.75.75 0 0 1 8 4" fill="currentColor"/><path d="M1.788 4.296c.196-.88.478-1.381.802-1.706s.826-.606 1.706-.802C5.194 1.588 6.387 1.5 8 1.5s2.806.088 3.704.288c.88.196 1.381.478 1.706.802s.607.826.802 1.706c.2.898.288 2.091.288 3.704s-.088 2.806-.288 3.704c-.195.88-.478 1.381-.802 1.706s-.826.607-1.706.802c-.898.2-2.091.288-3.704.288s-2.806-.088-3.704-.288c-.88-.195-1.381-.478-1.706-.802s-.606-.826-.802-1.706C1.588 10.806 1.5 9.613 1.5 8s.088-2.806.288-3.704M8 0C1.412 0 0 1.412 0 8s1.412 8 8 8 8-1.412 8-8-1.412-8-8-8" fill="currentColor"/>
    </svg>
  ),
  deleted: (
    <svg viewBox="0 0 16 16" className={s.changeIconDeleted}>
      <path d="M4 8a.75.75 0 0 1 .75-.75h6.5a.75.75 0 0 1 0 1.5h-6.5A.75.75 0 0 1 4 8" fill="currentColor"/><path d="M1.788 4.296c.196-.88.478-1.381.802-1.706s.826-.606 1.706-.802C5.194 1.588 6.387 1.5 8 1.5s2.806.088 3.704.288c.88.196 1.381.478 1.706.802s.607.826.802 1.706c.2.898.288 2.091.288 3.704s-.088 2.806-.288 3.704c-.195.88-.478 1.381-.802 1.706s-.826.607-1.706.802c-.898.2-2.091.288-3.704.288s-2.806-.088-3.704-.288c-.88-.195-1.381-.478-1.706-.802s-.606-.826-.802-1.706C1.588 10.806 1.5 9.613 1.5 8s.088-2.806.288-3.704M8 0C1.412 0 0 1.412 0 8s1.412 8 8 8 8-1.412 8-8-1.412-8-8-8" fill="currentColor"/>
    </svg>
  ),
  renamed: (
    <svg viewBox="0 0 16 16" className={s.changeIconRenamed}>
      <path d="M1.788 4.296c.196-.88.478-1.381.802-1.706s.826-.606 1.706-.802C5.194 1.588 6.387 1.5 8 1.5s2.806.088 3.704.288c.88.196 1.381.478 1.706.802s.607.826.802 1.706c.2.898.288 2.091.288 3.704s-.088 2.806-.288 3.704c-.195.88-.478 1.381-.802 1.706s-.826.607-1.706.802c-.898.2-2.091.288-3.704.288s-2.806-.088-3.704-.288c-.88-.195-1.381-.478-1.706-.802s-.606-.826-.802-1.706C1.588 10.806 1.5 9.613 1.5 8s.088-2.806.288-3.704M8 0C1.412 0 0 1.412 0 8s1.412 8 8 8 8-1.412 8-8-1.412-8-8-8" fill="currentColor"/><path d="M8.495 4.695a.75.75 0 0 0-.05 1.06L10.486 8l-2.041 2.246a.75.75 0 0 0 1.11 1.008l2.5-2.75a.75.75 0 0 0 0-1.008l-2.5-2.75a.75.75 0 0 0-1.06-.051m-4 0a.75.75 0 0 0-.05 1.06l2.044 2.248-1.796 1.995a.75.75 0 0 0 1.114 1.004l2.25-2.5a.75.75 0 0 0-.002-1.007l-2.5-2.75a.75.75 0 0 0-1.06-.05" fill="currentColor"/>
    </svg>
  ),
};

const arrowRightIcon = (
  <svg viewBox="0 0 16 16" className={s.renameArrow}>
    <path d="M8.47 4.22a.75.75 0 0 0 0 1.06l1.97 1.97H3.75a.75.75 0 0 0 0 1.5h6.69l-1.97 1.97a.75.75 0 1 0 1.06 1.06l3.25-3.25a.75.75 0 0 0 0-1.06L9.53 4.22a.75.75 0 0 0-1.06 0" fill="currentColor"/>
  </svg>
);

// --- 差分の行に付けるデータの型 ---

type AnnotationMeta =
  | { kind: "comment"; thread: ReviewThread }
  | { kind: "form"; target: CommentFormTarget };

// --- 差分の行(一覧と、全文のダイアログで使う) ---

interface DiffBodyProps {
  fileDiff: FileDiff;
  /** 変わっていない行も、すべて出す */
  showAllLines?: boolean;
  /** コメントの入力欄を出さない。同じファイルをダイアログで開いていて、入力欄はそちらに出すとき */
  hideCommentForm?: boolean;
}

export const DiffBody: React.FC<DiffBodyProps> = ({
  fileDiff,
  showAllLines = false,
  hideCommentForm = false,
}) => {
  const filePath = fileDiff.file.path;
  const commentFormTarget = useEditorStore(
    useCallback(
      (s) => s.commentFormTarget?.filePath === filePath ? s.commentFormTarget : null,
      [filePath],
    ),
  );
  const setCommentFormTarget = useEditorStore((s) => s.setCommentFormTarget);
  const lineSelection = useEditorStore((s) => s.lineSelection);
  const setLineSelection = useEditorStore((s) => s.setLineSelection);
  const fileThreads = useReviewStore(
    useCallback((s) => s.threads.get(filePath) ?? EMPTY_THREADS, [filePath]),
  );
  const addThread = useReviewStore((s) => s.addThread);

  const pierreDiff = useMemo(() => toPierreDiff(fileDiff), [fileDiff]);

  // --- 行に付けるもの: 保存したスレッドと、開いている入力欄 ---
  const lineAnnotations = useMemo(
    () => buildAnnotations(fileThreads, hideCommentForm ? null : commentFormTarget, filePath),
    [fileThreads, hideCommentForm, commentFormTarget, filePath],
  );

  // --- 行の選択 ---
  const handleLineSelected = useCallback(
    (range: SelectedLineRange | null) => {
      setLineSelection(range, range ? filePath : null);
    },
    [setLineSelection, filePath],
  );

  // --- 行番号の横に出る、Pierre の「+」ボタン ---
  const handleGutterUtilityClick = useCallback(
    (range: SelectedLineRange) => {
      setCommentFormTarget({ filePath, range: toLineRange(fileDiff, range) });
    },
    [fileDiff, filePath, setCommentFormTarget],
  );

  // --- 行に付けたものを描く ---
  const renderAnnotation = useCallback(
    (annotation: DiffLineAnnotation<AnnotationMeta>) => {
      if (annotation.metadata.kind === "comment") {
        return <ThreadDisplay thread={annotation.metadata.thread} />;
      }

      if (annotation.metadata.kind === "form") {
        const { range } = annotation.metadata.target;
        return (
          <CommentFormInline
            range={range}
            onSubmit={(body) => {
              addThread(filePath, {
                ...range,
                id: crypto.randomUUID(),
                file_path: filePath,
                code_snippet: getCodeSnippet(fileDiff, range),
                body,
                type: "comment",
                created_at: Date.now(),
                author: "human",
              });
              withdrawApproval(filePath).catch((err) =>
                console.error("Failed to withdraw approval:", err),
              );
              setCommentFormTarget(null);
              setLineSelection(null);
            }}
            onCancel={() => {
              setCommentFormTarget(null);
              // Pierre は、選択が消えるまで「+」ボタンをその行に残す
              setLineSelection(null);
            }}
          />
        );
      }

      return null;
    },
    [fileDiff, filePath, addThread, setCommentFormTarget, setLineSelection],
  );

  // --- 選択中の行 ---
  const selectedLines = useMemo(() => {
    if (commentFormTarget) {
      return {
        start: commentFormTarget.range.line_start,
        side: commentFormTarget.range.start_side,
        end: commentFormTarget.range.line_end,
        endSide: commentFormTarget.range.end_side,
      } satisfies SelectedLineRange;
    }
    if (lineSelection?.file === filePath) {
      return lineSelection.range;
    }
    return null;
  }, [lineSelection, commentFormTarget, filePath]);

  // 開いた行は、ファイルを折りたたんだり更新したりすると閉じる。そのときも、コメントが隠れないように、
  // 付いている行までは開く。変更から離れた行は、一覧が長くなるので開かず、ヘッダーに件数を出す
  const revealedLines = useMemo(
    () =>
      lineAnnotations.filter(
        ({ lineNumber, side, metadata }) =>
          metadata.kind === "form" || isNearDiff(fileDiff, lineNumber, side),
      ),
    [lineAnnotations, fileDiff],
  );

  // --- Pierre のオプション(画面の設定か、入力欄の開閉が変わったときだけ作り直す) ---
  const options = usePierreOptions(
    handleLineSelected,
    handleGutterUtilityClick,
    commentFormTarget === null,
    showAllLines,
    !pierreDiff.isPartial,
    hasChangedLines(fileDiff),
    revealedLines,
  );

  return (
    <PierreFileDiff<AnnotationMeta>
      // Pierre は、開いた帯を「上から何番目か」で覚えている。更新で変更の場所が動くと
      // 別の帯が開いてしまうので、場所が変わったら作り直して、すべて閉じた形に戻す
      key={fileDiff.hunks.map((hunk) => hunk.header).join()}
      fileDiff={pierreDiff}
      options={options}
      metrics={DIFF_METRICS}
      selectedLines={selectedLines}
      lineAnnotations={lineAnnotations}
      renderAnnotation={renderAnnotation}
    />
  );
};

// --- 一覧のファイル 1 つ分(ヘッダーと、差分の行) ---

interface DiffViewerProps {
  fileDiff: FileDiff;
  /** このファイルの全文を、ダイアログで開く */
  onOpenFullFile: (filePath: string) => void;
  /** このファイルを、ダイアログで開いているか */
  isInDialog: boolean;
}

export const DiffViewer = React.memo<DiffViewerProps>(function DiffViewer({
  fileDiff,
  onOpenFullFile,
  isInDialog,
}) {
  const filePath = fileDiff.file.path;

  // ほかのファイルの変化で描き直さないように、このファイルの分だけを購読する
  const isCollapsed = useDiffStore(
    useCallback((s) => s.collapsedFiles.has(filePath), [filePath]),
  );
  const toggleFileCollapse = useDiffStore((s) => s.toggleFileCollapse);
  const fileThreads = useReviewStore(
    useCallback((s) => s.threads.get(filePath) ?? EMPTY_THREADS, [filePath]),
  );
  // 全文か差分の行がないと、省いた行を開けず、ダイアログで書きかけた入力欄も一覧に出せない
  const canReveal = hasFullContents(fileDiff) && fileDiff.hunks.length > 0;
  const isFormHidden = useEditorStore(({ commentFormTarget: target }) =>
    target?.filePath === filePath &&
    !canReveal &&
    !isNearDiff(fileDiff, target.range.line_end, target.range.end_side),
  );
  const hiddenComments =
    fileThreads.filter(
      ({ root, resolved }) => !resolved && !isNearDiff(fileDiff, root.line_end, root.end_side),
    ).length + (isFormHidden ? 1 : 0);

  // --- ファイルのヘッダー(折りたたんでいるときも使う) ---
  const fileStatus = fileDiff.file.status;
  const changeIcon = changeTypeIcons[fileStatus] ?? changeTypeIcons.modified;

  const fileHeader = (
    <div className="dv-file-header" onClick={() => toggleFileCollapse(filePath)}>
      <div className={s.headerLeft}>
        <span className={s.toggle}>{isCollapsed ? "\u25B6" : "\u25BC"}</span>
        {changeIcon}
        {fileDiff.file.old_path && (
          <>
            <span className={s.filePath}>{fileDiff.file.old_path}</span>
            {arrowRightIcon}
          </>
        )}
        <span className={s.filePath}>{filePath}</span>
      </div>
      <div className={s.headerRight}>
        <span className={s.stats}>
          {fileDiff.file.additions > 0 && (
            <span className={s.statAdd}>+{fileDiff.file.additions}</span>
          )}
          {fileDiff.file.deletions > 0 && (
            <span className={s.statDel}>-{fileDiff.file.deletions}</span>
          )}
        </span>
        {fileDiff.file.is_generated && (
          <span className={s.generated}>Generated</span>
        )}
        {canOpenFullFile(fileDiff) && (
          <button
            type="button"
            className={s.openFull}
            title={
              hiddenComments > 0
                ? "Read the full file, including comments on lines hidden here (o)"
                : "Read the full file (o)"
            }
            onClick={(e) => {
              e.stopPropagation();
              onOpenFullFile(filePath);
            }}
          >
            Full file
            {hiddenComments > 0 && ` · ${hiddenComments} hidden comment${hiddenComments > 1 ? "s" : ""}`}
          </button>
        )}
      </div>
    </div>
  );

  // --- バイナリファイル ---
  if (fileDiff.file.is_binary) {
    return (
      <div className={s.binary}>
        {fileHeader}
        {!isCollapsed && (
          <div className={s.binaryBody}>Binary file changed</div>
        )}
      </div>
    );
  }

  return (
    <div>
      {fileHeader}
      {!isCollapsed && (
        <DiffBody fileDiff={fileDiff} hideCommentForm={isInDialog} />
      )}
    </div>
  );
});

// --- 定数 ---
const EMPTY_THREADS: ReviewThread[] = [];

// --- スレッドと開いている入力欄から、行に付けるものを作る ---
function buildAnnotations(
  fileThreads: ReviewThread[],
  commentFormTarget: CommentFormTarget | null,
  filePath: string,
): DiffLineAnnotation<AnnotationMeta>[] {
  const annotations: DiffLineAnnotation<AnnotationMeta>[] = [];

  for (const thread of fileThreads) {
    annotations.push({
      side: thread.root.end_side,
      lineNumber: thread.root.line_end,
      metadata: { kind: "comment", thread },
    });
  }

  if (commentFormTarget && commentFormTarget.filePath === filePath) {
    annotations.push({
      side: commentFormTarget.range.end_side,
      lineNumber: commentFormTarget.range.line_end,
      metadata: { kind: "form", target: commentFormTarget },
    });
  }

  return annotations;
}

/** 帯の矢印を 1 回押したときに開く行数 */
const EXPANSION_LINE_COUNT = 15;

// --- Pierre のオプションを作る hook ---
function usePierreOptions(
  onLineSelected: (range: SelectedLineRange | null) => void,
  onGutterUtilityClick: (range: SelectedLineRange) => void,
  enableGutterUtility: boolean,
  showAllLines: boolean,
  isExpandable: boolean,
  hasChanges: boolean,
  revealedLines: DiffLineAnnotation<AnnotationMeta>[],
): FileDiffOptions<AnnotationMeta, undefined> {
  const diffLayout = useUiStore((s) => s.diffLayout);
  // 名前だけを変えたファイルは、並べても左右が同じになるので、1 列で出す
  const diffStyle = hasChanges ? diffLayout : "unified";
  const overflow = useUiStore((s) => s.diffOverflow);
  // 全文がないと開く行がなく、Pierre はエラーになる。差分の行だけを出したままにする
  const expandUnchanged = showAllLines && isExpandable;

  return useMemo(() => ({
    diffStyle,
    theme: { dark: "github-dark", light: "github-light" },
    themeType: "dark",
    disableFileHeader: true,
    enableLineSelection: true,
    onLineSelected,
    enableGutterUtility,
    onGutterUtilityClick,
    expandUnchanged,
    diffIndicators: "bars",
    lineDiffType: "word-alt",
    overflow,
    // 省いた行の帯に矢印を出し、押すとその場で開く。全文がないファイルでは、矢印が出ない
    hunkSeparators: "line-info",
    expansionLineCount: EXPANSION_LINE_COUNT,
    onPostRender: (_node, diff, phase) => {
      if (phase === "unmount") return;
      for (const { lineNumber, side } of revealedLines) diff.revealLine(lineNumber, side);
    },
    // 差分に入っていない行は、1 行だけでも出さない(Pierre は、1 行なら開いて出す)
    collapsedContextThreshold: 0,
  }), [diffStyle, overflow, expandUnchanged, onLineSelected, onGutterUtilityClick, enableGutterUtility, revealedLines]);
}

// --- 小さい部品 ---

const ThreadDisplay: React.FC<{ thread: ReviewThread }> = ({ thread }) => {
  const { removeThread } = useReviewStore();
  const comment = thread.root;

  return (
    <div className={`${s.comment} ${thread.resolved ? s.resolved : ""}`}>
      <div className={s.commentHeader}>
        <span className={s.commentLocation}>
          {formatLineRef(comment)}
        </span>
        <span className={s.commentType}>{comment.type}</span>
        <button
          className={s.commentDelete}
          onClick={() => removeThread(comment.id)}
          title="Remove comment"
        >
          {"\u00D7"}
        </button>
      </div>
      {comment.code_snippet && !thread.resolved && (
        <CodeSnippet
          className={s.commentSnippet}
          code={comment.code_snippet}
          filePath={comment.file_path}
        />
      )}
      <div className={s.commentBody}>{comment.body}</div>
      {thread.replies.map((reply) => (
        <div key={reply.id} className={s.commentReply}>
          <span className={s.replyArrow}>{"\u21B3"}</span>
          <span className={s.replyBody}>{reply.body}</span>
          <span className={s.replyAuthor}>{reply.author}</span>
        </div>
      ))}
    </div>
  );
};

const CommentFormInline: React.FC<{
  range: LineRange;
  onSubmit: (body: string) => void;
  onCancel: () => void;
}> = ({ range, onSubmit, onCancel }) => {
  // 折りたたみや表示の切り替えで入力欄が破棄されても残るように、文字はストアに置く
  const text = useEditorStore((s) => s.commentDraft);
  const setText = useEditorStore((s) => s.setCommentDraft);

  return (
    <div className={s.commentForm}>
      <div className={s.formHeader}>
        {formatLineRef(range)}
      </div>
      <textarea
        className={s.formTextarea}
        autoFocus
        placeholder="Write a review comment..."
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (text.trim()) onSubmit(text.trim());
          }
          if (e.key === "Escape") {
            // ダイアログの中では、入力欄だけを閉じる
            e.stopPropagation();
            onCancel();
          }
        }}
        rows={3}
      />
      <div className={s.formActions}>
        <button className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button
          className="btn btn-primary"
          onClick={() => text.trim() && onSubmit(text.trim())}
          disabled={!text.trim()}
        >
          Add Comment
          <kbd>{isMac ? "Cmd" : "Ctrl"}+Enter</kbd>
        </button>
      </div>
    </div>
  );
};
