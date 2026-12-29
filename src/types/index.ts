/** A single changed file in a diff */
export interface DiffFile {
  path: string;
  old_path: string | null;
  status: "added" | "deleted" | "modified" | "renamed" | "copied" | "typechange" | "unknown";
  additions: number;
  deletions: number;
  is_binary: boolean;
  is_generated: boolean;
  /** 画面に出した中身のハッシュ (消したファイルは "deleted")。取れないときは null */
  content_hash?: string | null;
}

/** A diff hunk (section of changes) */
export interface DiffHunk {
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  lines: DiffLine[];
}

/** A single line in a diff */
export interface DiffLine {
  origin: "+" | "-" | " ";
  old_lineno: number | null;
  new_lineno: number | null;
  content: string;
}

/** Complete diff result for a single file */
export interface FileDiff {
  file: DiffFile;
  hunks: DiffHunk[];
  old_content: string | null;
  new_content: string | null;
}

/** Complete diff result */
export interface DiffResult {
  files: FileDiff[];
  stats: DiffStats;
}

/** Diff statistics */
export interface DiffStats {
  files_changed: number;
  additions: number;
  deletions: number;
}

/** Commit info */
export interface CommitInfo {
  id: string;
  short_id: string;
  message: string;
  author: string;
  time: number;
}

/** どちらのコードの行か。deletions は変更前、additions は変更後 */
export type LineSide = "deletions" | "additions";

/**
 * 差分の中の行の範囲。変更前と変更後では行番号が違うので、どちらの行かも持つ。
 * 消した行から足した行まで選ぶと、最初と最後で side が違う。
 */
export interface LineRange {
  line_start: number;
  start_side: LineSide;
  line_end: number;
  end_side: LineSide;
}

/** Review comment on a diff line */
export interface ReviewComment extends LineRange {
  id: string;
  file_path: string;
  code_snippet: string;
  body: string;
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
  /** Who authored this comment */
  author: "human" | "claude";
}

/** Thread = root comment + flat replies + resolution state */
export interface ReviewThread {
  root: ReviewComment;
  replies: ReviewComment[];
  resolved: boolean;
  resolved_at: number | null;
}

/** Review comment on a document section */
export interface DocComment {
  id: string;
  file_path: string;
  section: string;
  body: string;
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
  /** Who authored this comment */
  author: "human" | "claude";
  /** Whether this comment has been resolved */
  resolved: boolean;
  /** Timestamp when resolved, null if unresolved */
  resolved_at: number | null;
}

// ---- Gate File v3 types ----

/** A single comment in a gate file thread */
export interface GateComment {
  id: string;
  body: string;
  author: "human" | "claude";
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
}

/** A code review thread in the gate file */
export interface GateThread {
  id: string;
  file: string;
  line_start: number;
  /** 前の版で書いたファイルにはない。ないときは変更後の行 */
  start_side?: LineSide;
  line_end: number;
  end_side?: LineSide;
  code_snippet: string;
  resolved: boolean;
  resolved_at: number | null;
  comments: GateComment[];
}

/** A document review thread in the gate file */
export interface GateDocThread {
  id: string;
  file: string;
  section: string;
  resolved: boolean;
  resolved_at: number | null;
  comments: GateComment[];
}

/** Display mode for the main content area */
export type DisplayMode = "diff" | "split" | "viewer";

/** Which content is shown in the right pane of split mode */
export type RightPaneMode = "docs" | "terminal" | "review" | "inspector";

/** Diff view layout (matches Pierre's diffStyle naming) */
export type DiffLayout = "split" | "unified";

/** Repository information */
export interface RepoInfo {
  repo_name: string;
  branch_name: string | null;
  is_worktree: boolean;
}

/** Commit gate status */
export type GateStatus = "none" | "approved" | "rejected" | "invalidated";

/** レビューの判定。まだ判定していないか、判定のあとに中身が変わったら reviewing */
export type ReviewStatus = "reviewing" | "approved" | "rejected";

/** Commit gate file data (v3) */
export interface CommitGateData {
  version: number;
  status: ReviewStatus;
  timestamp: string;
  threads: GateThread[];
  doc_threads: GateDocThread[];
}

/** Lightweight change status from check_changes command */
export interface ChangeStatus {
  head_sha: string;
  has_changes: boolean;
}

/** 次のコミットに入る中身 */
export interface PendingCommit {
  /** 中身の番号。中身が変わると変わる */
  tree: string;
  /** 止めたコミットのものか。今の stage なら false */
  blocked: boolean;
  /** 変わっているのに、このコミットには入らないファイルの数 */
  left_out: number;
}

/** Diff source specification */
export type DiffSource =
  /** 次のコミットに入る変更 */
  | { type: "pending"; unapproved?: true }
  /** コミットしていない変更すべて。unapproved を付けると、まだ承認していない分だけにする */
  | { type: "uncommitted"; unapproved?: true }
  | { type: "commit"; ref: string }
  | { type: "range"; from: string; to: string };

// ---- LSP / Inspector types ----

/** LSP location result */
export interface LspLocation {
  file_path: string;
  line: number;
  character: number;
  end_line: number;
  end_character: number;
}

/** LSP document symbol */
export interface DocumentSymbolInfo {
  name: string;
  kind: string;
  file_path: string;
  start_line: number;
  start_character: number;
  end_line: number;
  end_character: number;
  /** 名前の位置 (行、文字)。どちらも0始まり */
  name_position: [number, number];
  children: DocumentSymbolInfo[];
}

/** Call hierarchy entry */
export interface CallHierarchyCall {
  name: string;
  kind: string;
  file_path: string;
  line: number;
  character: number;
  code_snippet: string;
  /** 呼び出し元の中で、実際に呼んでいる行 (0始まり)。呼び出し先では空 */
  call_lines: number[];
}

/** Result of automatic diff analysis — one per changed method */
export interface MethodInspectionResult {
  name: string;
  file_path: string;
  start_line: number;
  end_line: number;
  changed_lines: number[];
  change_type: "added" | "deleted" | "modified";
  definition_code: string;
  callers: CallHierarchyCall[];
  callees: CallHierarchyCall[];
  hover_info: string | null;
  /** この関数を使っている、変わった関数 */
  used_by: ChangedUse[];
}

/** 変わった関数が、別の変わった関数を使っている所 */
export interface ChangedUse {
  /** 使っている側が、解析結果の何番目か */
  method_index: number;
  /** 使っている行 (0始まり) */
  lines: number[];
}

/** Progress event from backend analysis */
export interface InspectorProgress {
  done: number;
  total: number;
}
