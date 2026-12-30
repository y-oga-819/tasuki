import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDiffStore } from "../store/diffStore";
import { useReviewStore, type Undelivered } from "../store/reviewStore";
import { useUiStore } from "../store/uiStore";
import { formatReviewPrompt, formatSingleComment } from "../utils/format-review";
import { formatLineRef } from "../utils/diff-utils";
import { copyToClipboard } from "../utils/tauri-api";
import * as api from "../utils/tauri-api";
import { withdrawApproval, writeReview } from "../utils/review-file";
import { shownContents } from "../utils/shown-contents";
import type { ReviewThread, DocComment } from "../types";
import { CodeSnippet } from "./CodeSnippet";
import { useTerminalManager } from "./TerminalManagerContext";
import s from "./ReviewPanel.module.css";

// --- 未解決のスレッドのカード ---

const ThreadCard: React.FC<{
  thread: ReviewThread;
  onCopy: (thread: ReviewThread) => void;
}> = ({ thread, onCopy }) => {
  const { addReply, resolveThread, removeThread } = useReviewStore();
  const [replyText, setReplyText] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // メニューの外を押すと閉じる
  useEffect(() => {
    if (!showMenu) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [showMenu]);

  const c = thread.root;

  const handleReply = () => {
    if (!replyText.trim()) return;
    addReply(c.id, replyText.trim());
    setReplyText("");
  };

  const handleResolve = () => {
    if (replyText.trim()) {
      addReply(c.id, replyText.trim());
    }
    resolveThread(c.id);
    setReplyText("");
  };

  return (
    <li className={s.threadCard}>
      <div className={s.threadHeader}>
        <span className={s.commentLocation}>
          {c.file_path}:{formatLineRef(c)}
        </span>
        <div className={s.threadHeaderActions}>
          <button
            className="btn-icon"
            onClick={() => onCopy(thread)}
            title="Copy this comment"
          >
            {"\u{1F4CB}"}
          </button>
          <div className={s.menuContainer} ref={menuRef}>
            <button
              className="btn-icon"
              onClick={() => setShowMenu(!showMenu)}
              title="More actions"
            >
              {"\u2026"}
            </button>
            {showMenu && (
              <div className={s.menu}>
                <button
                  className={s.menuItemDanger}
                  onClick={() => {
                    removeThread(c.id);
                    setShowMenu(false);
                  }}
                >
                  Delete thread
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <span className={c.author === "claude" ? s.authorClaude : s.authorHuman}>
        {c.author === "claude" ? "Claude" : "Human"}
      </span>
      {c.code_snippet && (
        <CodeSnippet className={s.commentSnippet} code={c.code_snippet} filePath={c.file_path} />
      )}
      <div className={s.commentBody}>{c.body}</div>

      {/* 返信 */}
      {thread.replies.map((reply) => (
        <div
          key={reply.id}
          className={`${s.threadReply} ${reply.author === "claude" ? s.threadReplyClaude : ""}`}
        >
          <div className={s.threadReplyContent}>
            <span className={reply.author === "claude" ? s.authorClaude : s.authorHuman}>
              {reply.author === "claude" ? "Claude" : "Human"}
            </span>
            <div className={s.threadReplyBody}>{reply.body}</div>
          </div>
        </div>
      ))}

      {/* 返信の入力欄とボタン */}
      <div className={s.threadFooter}>
        <textarea
          className={s.threadReplyInput}
          placeholder="Write a reply..."
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleReply();
          }}
          rows={1}
        />
        <div className={s.threadActions}>
          <button
            className="btn btn-xs"
            onClick={handleReply}
            disabled={!replyText.trim()}
          >
            Reply
          </button>
          <button
            className="btn btn-primary btn-xs"
            onClick={handleResolve}
          >
            Resolve
          </button>
        </div>
      </div>
    </li>
  );
};

// --- 解決済みのスレッドの、小さいカード ---

const ResolvedThreadCard: React.FC<{
  thread: ReviewThread;
}> = ({ thread }) => {
  const { unresolveThread } = useReviewStore();
  const c = thread.root;

  return (
    <li className={`${s.threadCard} ${s.threadResolved}`}>
      <div className={s.threadHeader}>
        <span className={s.commentLocation}>
          <span className={s.resolveCheck}>{"\u2713"} </span>
          {c.file_path}:{formatLineRef(c)}
        </span>
        <button
          className="btn-icon"
          onClick={() => {
            unresolveThread(c.id);
            withdrawApproval(c.file_path).catch((err) =>
              console.error("Failed to withdraw approval:", err),
            );
          }}
          title="Reopen thread"
        >
          {"\u21A9"}
        </button>
      </div>
      <span className={c.author === "claude" ? s.authorClaude : s.authorHuman}>
        {c.author === "claude" ? "Claude" : "Human"}
      </span>
      <div className={s.commentBody}>{c.body}</div>
      {thread.replies.map((reply) => (
        <div
          key={reply.id}
          className={`${s.threadReply} ${reply.author === "claude" ? s.threadReplyClaude : ""}`}
        >
          <div className={s.threadReplyContent}>
            <span className={reply.author === "claude" ? s.authorClaude : s.authorHuman}>
              {reply.author === "claude" ? "Claude" : "Human"}
            </span>
            <div className={s.threadReplyBody}>{reply.body}</div>
          </div>
        </div>
      ))}
    </li>
  );
};

// --- ドキュメントへのコメント(スレッドにはしない) ---

const DocCommentItem: React.FC<{
  comment: DocComment;
  onRemove: (id: string) => void;
  onResolve: (id: string) => void;
  onUnresolve: (id: string) => void;
}> = ({ comment, onRemove, onResolve, onUnresolve }) => {
  const c = comment;
  return (
    <li className={`${s.commentItem} ${c.resolved ? s.resolved : ""}`}>
      <div className={s.commentItemHeader}>
        <span className={s.commentLocation}>
          {c.resolved && <span className={s.resolveCheck}>{"\u2713"} </span>}
          {c.file_path}
          {c.section ? ` \u2014 ${c.section}` : ""}
        </span>
        <div className={s.commentActions}>
          {c.resolved ? (
            <button
              className="btn-icon"
              onClick={() => onUnresolve(c.id)}
              title="Reopen"
            >
              {"\u21A9"}
            </button>
          ) : (
            <button
              className="btn-icon"
              onClick={() => onResolve(c.id)}
              title="Resolve"
            >
              {"\u2713"}
            </button>
          )}
          <button
            className="btn-icon"
            onClick={() => onRemove(c.id)}
            title="Remove comment"
          >
            {"\u2715"}
          </button>
        </div>
      </div>
      <div className={s.commentBody}>{c.body}</div>
    </li>
  );
};

// --- 判定を Claude Code に送れなかったときの知らせ ---

const UndeliveredNotice: React.FC<{
  reason: Undelivered["reason"];
  onResend: () => void;
  onOpenTerminal: () => void;
}> = ({ reason, onResend, onOpenTerminal }) => (
  <div className={s.undelivered} role="alert">
    {reason === "not-running" ? (
      <>
        <span>Saved, but not sent. Start Claude Code in Terminal, then send it again.</span>
        <button className="btn btn-xs" onClick={onResend}>Send again</button>
      </>
    ) : (
      <>
        <span>Saved, but not sent. Claude Code has other input open in Terminal.</span>
        <button className="btn btn-xs" onClick={onOpenTerminal}>Open Terminal</button>
      </>
    )}
  </div>
);

// --- ReviewPanel 本体 ---

export const ReviewPanel: React.FC = () => {
  const {
    docComments,
    status,
    setStatus,
    removeDocComment,
    resolveDocComment,
    unresolveDocComment,
    gateStatus,
    setGateStatus,
    getAllThreads,
    threads,
    resolveFiles,
    reopenLastResolved,
    undelivered,
    setUndelivered,
  } = useReviewStore();
  const setRightPaneMode = useUiStore((state) => state.setRightPaneMode);
  const terminal = useTerminalManager();

  // eslint-disable-next-line react-hooks/exhaustive-deps -- threads が変わったら計算し直す
  const allThreads = useMemo(() => getAllThreads(), [threads, getAllThreads]);

  const unresolvedThreads = useMemo(
    () => allThreads.filter((t) => !t.resolved),
    [allThreads],
  );

  const resolvedThreads = useMemo(
    () => allThreads.filter((t) => t.resolved),
    [allThreads],
  );

  const [sending, setSending] = useState(false);

  const totalCount = allThreads.length + docComments.length;

  const unresolvedCount = useMemo(() => {
    const unresolvedDoc = docComments.filter((c) => !c.resolved).length;
    return unresolvedThreads.length + unresolvedDoc;
  }, [unresolvedThreads, docComments]);

  // 最後に書いたのが人なら、Claude Code の返事を待っている
  const waitingCount = unresolvedThreads.filter(
    (t) => (t.replies.at(-1) ?? t.root).author === "human",
  ).length;

  const handleCopyAll = useCallback(async () => {
    const prompt = formatReviewPrompt(allThreads, docComments, status);
    await copyToClipboard(prompt);
  }, [allThreads, docComments, status]);

  const handleCopyThread = useCallback(
    async (thread: ReviewThread) => {
      const prompt = formatSingleComment(thread.root);
      await copyToClipboard(prompt);
    },
    [],
  );

  const writeGate = useCallback(
    async (gateStatus: "approved" | "rejected"): Promise<string> => {
      try {
        // 承認は、今のファイルではなく、押したときに画面に出ていた中身に付ける
        const { diffResult } = useDiffStore.getState();
        await api.updateApprovals(shownContents(diffResult), gateStatus === "approved");
        if (gateStatus === "approved") {
          resolveFiles(diffResult?.files.map((f) => f.file.path) ?? []);
        }
        const gatePath = await writeReview(gateStatus);
        setGateStatus(gateStatus);
        return gatePath;
      } catch (err) {
        console.error("Failed to write commit gate:", err);
        return "";
      }
    },
    [setGateStatus, resolveFiles],
  );

  /** 判定を Claude Code に送る。送れたら、続きが見えるように Terminal を開く */
  const notifyClaudeCode = useCallback(
    async (message: string) => {
      setSending(true);
      const result = await terminal.sendToClaudeCode(message).catch(() => "not-running" as const);
      setSending(false);
      if (result === "sent") {
        setUndelivered(null);
        setRightPaneMode("terminal");
      } else {
        setUndelivered({ message, reason: result });
      }
    },
    [terminal, setUndelivered, setRightPaneMode],
  );

  const handleApprove = useCallback(async () => {
    if (status === "approved") {
      try {
        await api.updateApprovals(shownContents(useDiffStore.getState().diffResult), false);
      } catch { /* 失敗しても、画面の状態は戻す */ }
      reopenLastResolved();
      setStatus("reviewing");
      setGateStatus("none");
    } else {
      const gatePath = await writeGate("approved");
      if (!gatePath) return;
      setStatus("approved");
      await notifyClaudeCode("approveです。コミットしてください。");
    }
  }, [status, setStatus, writeGate, setGateStatus, notifyClaudeCode, reopenLastResolved]);

  const handleReject = useCallback(async () => {
    if (status === "rejected") {
      setStatus("reviewing");
      setGateStatus("none");
    } else {
      const gatePath = await writeGate("rejected");
      if (!gatePath) return;
      setStatus("rejected");
      const msg = `rejectされました。${gatePath} のレビューコメントを確認して修正してください。質問があれば /tasuki-comment で返信できます。`;
      await notifyClaudeCode(msg);
    }
  }, [status, setStatus, writeGate, setGateStatus, notifyClaudeCode]);

  return (
    <div className="review-panel" role="complementary" aria-label="Review">
      <div className={s.header}>
        <span className={s.title}>
          Review Comments
          {totalCount > 0 && (
            <span className="badge">{totalCount}</span>
          )}
        </span>
        <div className={s.headerActions}>
          {gateStatus !== "none" && (
            <span className={
              gateStatus === "approved" ? s.gateApproved :
              gateStatus === "rejected" ? s.gateRejected :
              s.gateInvalidated
            }>
              {gateStatus === "approved" && "Gate: Approved"}
              {gateStatus === "rejected" && "Gate: Rejected"}
              {gateStatus === "invalidated" && "Gate: Invalidated"}
            </span>
          )}
          <button
            className={`btn btn-primary ${s.copyAllBtn}`}
            onClick={handleCopyAll}
            disabled={totalCount === 0 && status === "reviewing"}
            title="Copy all comments as structured review prompt"
          >
            Copy All
          </button>
        </div>
      </div>

      {totalCount === 0 && (
        <div className={s.empty}>
          <p>No comments yet. Click on line numbers in the diff to add comments.</p>
        </div>
      )}

      {/* 未解決のスレッド */}
      {unresolvedThreads.length > 0 && (
        <ul className={s.commentList}>
          {unresolvedThreads.map((t) => (
            <ThreadCard
              key={t.root.id}
              thread={t}
              onCopy={handleCopyThread}
            />
          ))}
        </ul>
      )}

      {/* ドキュメントへのコメント */}
      {docComments.length > 0 && (
        <ul className={s.commentList}>
          {docComments.map((c) => (
            <DocCommentItem
              key={c.id}
              comment={c}
              onRemove={removeDocComment}
              onResolve={resolveDocComment}
              onUnresolve={unresolveDocComment}
            />
          ))}
        </ul>
      )}

      {/* 解決済みのスレッド(開け閉めできる) */}
      {resolvedThreads.length > 0 && (
        <details className={s.resolvedSection}>
          <summary className={s.resolvedHeader}>
            Resolved ({resolvedThreads.length})
          </summary>
          <ul className={s.commentList}>
            {resolvedThreads.map((t) => (
              <ResolvedThreadCard key={t.root.id} thread={t} />
            ))}
          </ul>
        </details>
      )}

      {undelivered && !sending && (
        <UndeliveredNotice
          reason={undelivered.reason}
          onResend={() => notifyClaudeCode(undelivered.message)}
          onOpenTerminal={() => setRightPaneMode("terminal")}
        />
      )}

      {/* 承認と差し戻しの欄 */}
      <div className={s.verdict}>
        <div className={s.verdictInfo}>
          {totalCount > 0 && (
            unresolvedCount > 0 ? (
              <span className={s.unresolvedCount}>
                Unresolved: {unresolvedCount}
                {waitingCount > 0 && ` (${waitingCount} without a reply)`}
              </span>
            ) : (
              <span className={s.allResolved}>
                All threads resolved
              </span>
            )
          )}
        </div>
        <div className={s.verdictButtons}>
          <button
            className={`btn ${s.verdictBtn} ${status === "approved" ? s.verdictBtnActive : ""}`}
            onClick={handleApprove}
            disabled={sending}
            title="Approve the shown files and resolve their comments"
          >
            Approve
          </button>
          <button
            className={`btn ${s.verdictBtn} ${status === "rejected" ? s.verdictBtnRejectActive : ""}`}
            onClick={handleReject}
            disabled={sending}
          >
            Reject
          </button>
        </div>
      </div>
    </div>
  );
};
