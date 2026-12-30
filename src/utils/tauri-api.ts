import type { DiffResult, DiffFile, FullContents, CommitInfo, RepoInfo, CommitGateData, PendingCommit, ChangeStatus, ReviewStatus, GateThread, GateDocThread, DiffInspection, CallHierarchyCall } from "../types";
import { mockDiffResult, mockUnapprovedDiffResult, mockPendingCommit, mockPendingDiffResult, mockLockFileContents } from "../__fixtures__/mock-diff-data";
import { mockDocPaths, mockDesignDocNames, mockReviewDocNames, mockDocContents } from "../__fixtures__/mock-doc-data";
import { mockRepoInfo, mockCommitLog, mockHeadSha, mockDiffHash } from "../__fixtures__/mock-repo-data";
import { mockSourceFiles, mockInspectorResults, mockIncomingCalls } from "../__fixtures__/mock-inspector-data";

/**
 * Tauri のバックエンドを呼ぶ関数。
 *
 * Tauri の中では、Rust のコマンドを呼ぶ。
 * ブラウザだけで開いたときは、モックのデータを返す。
 */

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;

/** ブラウザだけで開いたときに返す、モックのデータ */
function mockInvoke<T>(cmd: string, args?: Record<string, unknown>): T {
  switch (cmd) {
    // 差分
    case "get_diff":
      return mockDiffResult as T;
    case "get_unapproved_diff":
      return mockUnapprovedDiffResult as T;
    case "get_pending_commit":
      // ?blocked-commit を付けて開くと、コミットを止めたときの画面になる
      return { ...mockPendingCommit, blocked: location.search === "?blocked-commit" } as T;
    case "get_pending_diff":
      return (args?.unapproved ? mockUnapprovedDiffResult : mockPendingDiffResult) as T;

    case "read_full_file":
      if (args?.path !== "package-lock.json") throw new Error(`No mock content for ${args?.path}`);
      return mockLockFileContents as T;

    // リポジトリの情報
    case "get_repo_info":
      return mockRepoInfo as T;
    case "get_repo_path":
      return "/mock/repo/path" as T;
    case "get_head_sha":
      return mockHeadSha as T;
    case "get_log":
      return mockCommitLog as T;

    // 文書
    case "list_docs":
      return mockDocPaths as T;
    case "read_file": {
      const filePath = args?.filePath as string;
      return (mockDocContents[filePath] ?? mockSourceFiles[filePath] ?? `# ${filePath}\n\nMock content for ${filePath}`) as T;
    }
    case "list_design_docs":
      return mockDesignDocNames as T;
    case "read_design_doc": {
      const filename = args?.filename as string;
      return (mockDocContents[filename] ?? `# ${filename}\n\nMock design doc content`) as T;
    }
    case "list_review_docs":
      return mockReviewDocNames as T;
    case "read_review_doc": {
      const filename = args?.filename as string;
      return (mockDocContents[filename] ?? `# ${filename}\n\nMock review doc content`) as T;
    }

    // リポジトリの外の文書
    case "list_dir_docs":
      return ["example/design-overview.md", "example/api-spec.md"] as T;
    case "read_external_file": {
      const extPath = args?.filePath as string;
      return `# ${extPath}\n\nMock external file content for ${extPath}` as T;
    }

    // レビューの保存
    case "get_diff_hash":
      return mockDiffHash as T;

    // ターミナル(何もしない)
    case "spawn_terminal":
    case "write_terminal":
    case "resize_terminal":
    case "kill_terminal":
      return undefined as T;
    case "is_terminal_alive":
    case "write_to_claude_code":
      return false as T;

    // コミットゲート(何もしない)
    case "write_commit_gate":
      console.log("[mock] writeCommitGate", args);
      return "/mock-repo/.git/tasuki/review.json" as T;
    case "read_commit_gate":
      return null as T;
    case "clear_commit_gate":
    case "update_approvals":
      return undefined as T;

    // Claude Code への送信(ブラウザでは何もしない)
    case "send_to_claude_code":
      console.log("[mock] sendToClaudeCode", args);
      return false as T;
    case "exit_app":
      console.log("[mock] exitApp");
      return undefined as T;

    // LSPサーバーと Inspector
    case "lsp_start":
    case "lsp_stop":
      return undefined as T;
    case "lsp_analyze_diff":
      return { methods: mockInspectorResults, errors: [] } as T;
    case "lsp_incoming_calls":
      return (mockIncomingCalls[args?.filePath as string] ?? []) as T;
    case "lsp_outgoing_calls":
      return [
        {
          name: "formatLineRange",
          kind: "function",
          file_path: "src/utils/format-helpers.ts",
          line: 4,
          character: 16,
          code_snippet: "export function formatLineRange(start: number, end: number): string {",
          call_lines: [],
        },
      ] as T;

    // Zed で開く(何もしない)
    case "open_in_zed":
      console.log("[mock] openInZed", args);
      return undefined as T;

    // 変わったかどうかの確認
    case "check_changes":
      return { head_sha: mockHeadSha, has_changes: true } as T;

    // ファイルの監視(何もしない)
    case "start_watching":
      return undefined as T;

    default:
      console.warn(`[mock] Unknown command: ${cmd}`, args);
      return undefined as T;
  }
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauri) {
    const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
    return tauriInvoke<T>(cmd, args);
  }
  return mockInvoke<T>(cmd, args);
}

export async function getDiff(): Promise<DiffResult> {
  return invoke<DiffResult>("get_diff");
}

export async function getUnapprovedDiff(): Promise<DiffResult> {
  return invoke<DiffResult>("get_unapproved_diff");
}

export async function getPendingCommit(): Promise<PendingCommit | null> {
  return invoke<PendingCommit | null>("get_pending_commit");
}

export async function getPendingDiff(unapproved: boolean): Promise<DiffResult> {
  return invoke<DiffResult>("get_pending_diff", { unapproved });
}

/** 差分に全文が入っていないファイルの全文を読む。差分を出したあとに中身が変わっていると、エラーになる */
export async function readFullFile({ path, old_hash, content_hash }: DiffFile): Promise<FullContents> {
  return invoke<FullContents>("read_full_file", { path, oldHash: old_hash, contentHash: content_hash });
}

export async function getLog(maxCount?: number): Promise<CommitInfo[]> {
  return invoke<CommitInfo[]>("get_log", { maxCount });
}

export async function listDocs(): Promise<string[]> {
  return invoke<string[]>("list_docs");
}

export async function readFile(filePath: string): Promise<string> {
  return invoke<string>("read_file", { filePath });
}

export async function startWatching(): Promise<void> {
  return invoke<void>("start_watching");
}

export async function getRepoInfo(): Promise<RepoInfo> {
  return invoke<RepoInfo>("get_repo_info");
}

export async function getRepoPath(): Promise<string> {
  return invoke<string>("get_repo_path");
}

export async function getHeadSha(): Promise<string> {
  return invoke<string>("get_head_sha");
}

export async function checkChanges(): Promise<ChangeStatus> {
  return invoke<ChangeStatus>("check_changes");
}

export async function getDiffHash(diffResult: DiffResult): Promise<string> {
  return invoke<string>("get_diff_hash", { diffResult });
}

export async function listDesignDocs(): Promise<string[]> {
  return invoke<string[]>("list_design_docs");
}

export async function readDesignDoc(filename: string): Promise<string> {
  return invoke<string>("read_design_doc", { filename });
}

export async function listReviewDocs(): Promise<string[]> {
  return invoke<string[]>("list_review_docs");
}

export async function readReviewDoc(filename: string): Promise<string> {
  return invoke<string>("read_review_doc", { filename });
}

export async function spawnTerminal(cols: number, rows: number): Promise<void> {
  return invoke<void>("spawn_terminal", { cols, rows });
}

export async function writeTerminal(data: string): Promise<void> {
  return invoke<void>("write_terminal", { data });
}

/** ターミナルで Claude Code が動いているときだけ書き込み、書き込んだかを返す */
export async function writeToClaudeCode(data: string): Promise<boolean> {
  return invoke<boolean>("write_to_claude_code", { data });
}

export async function resizeTerminal(cols: number, rows: number): Promise<void> {
  return invoke<void>("resize_terminal", { cols, rows });
}

export async function killTerminal(): Promise<void> {
  return invoke<void>("kill_terminal");
}

export async function isTerminalAlive(): Promise<boolean> {
  return invoke<boolean>("is_terminal_alive");
}

// ---- コミットゲート ----

export async function writeCommitGate(
  status: ReviewStatus,
  threads: GateThread[],
  docThreads: GateDocThread[],
): Promise<string> {
  return invoke<string>("write_commit_gate", {
    status,
    threads: JSON.stringify(threads),
    docThreads: JSON.stringify(docThreads),
  });
}

export async function readCommitGate(): Promise<CommitGateData | null> {
  const json = await invoke<string | null>("read_commit_gate");
  if (json === null) return null;
  return JSON.parse(json) as CommitGateData;
}

export async function clearCommitGate(): Promise<void> {
  return invoke<void>("clear_commit_gate");
}

/** 画面に出ていた中身を承認する。approved が false なら承認を外す */
export async function updateApprovals(
  shown: Record<string, string>,
  approved: boolean,
): Promise<void> {
  return invoke<void>("update_approvals", { shown, approved });
}

// ---- Claude Code への送信 ----

export async function sendToClaudeCode(message: string): Promise<boolean> {
  return invoke<boolean>("send_to_claude_code", { message });
}

export async function exitApp(): Promise<void> {
  return invoke<void>("exit_app");
}

// ---- リポジトリの外の文書 ----

export async function listDirDocs(dirPath: string): Promise<string[]> {
  return invoke<string[]>("list_dir_docs", { dirPath });
}

export async function readExternalFile(filePath: string): Promise<string> {
  return invoke<string>("read_external_file", { filePath });
}

export async function pickFolder(): Promise<string | null> {
  if (isTauri) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const result = await open({ directory: true, multiple: false });
    return result as string | null;
  }
  // ブラウザでは、仮のパスを返す
  return "/mock/external/docs";
}

// ---- Zed で開く ----

export async function openInZed(filePath?: string, line?: number): Promise<void> {
  return invoke<void>("open_in_zed", { filePath: filePath ?? null, line: line ?? null });
}

export async function readFromClipboard(): Promise<string> {
  if (isTauri) {
    const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
    return await readText();
  }
  return await navigator.clipboard.readText();
}

export async function copyToClipboard(text: string): Promise<void> {
  if (isTauri) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
  } else {
    await navigator.clipboard.writeText(text);
  }
}

// ---- LSPサーバーと Inspector ----

export async function lspStart(languageId: string): Promise<void> {
  return invoke<void>("lsp_start", { languageId });
}

export interface ChangedFileInfo {
  file_path: string;
  added_lines: number[];
  deleted_lines: number[];
}

export async function lspAnalyzeDiff(changedFiles: ChangedFileInfo[]): Promise<DiffInspection> {
  return invoke<DiffInspection>("lsp_analyze_diff", { changedFiles });
}

export async function lspIncomingCalls(
  filePath: string,
  line: number,
  character: number,
): Promise<CallHierarchyCall[]> {
  return invoke<CallHierarchyCall[]>("lsp_incoming_calls", { filePath, line, character });
}

export async function lspStop(): Promise<void> {
  return invoke<void>("lsp_stop");
}
