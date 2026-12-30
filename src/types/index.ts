/** 差分の中の、変わったファイル 1 つ */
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
  /** 変更前の中身のハッシュ。足したファイルは null */
  old_hash?: string | null;
}

/** 変更前と変更後の全文。足したファイルには変更前が、消したファイルには変更後がない */
export type FullContents = Pick<FileDiff, "old_content" | "new_content">;

/** 差分のひとまとまり(hunk) */
export interface DiffHunk {
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  lines: DiffLine[];
}

/** 差分の 1 行 */
export interface DiffLine {
  origin: "+" | "-" | " ";
  old_lineno: number | null;
  new_lineno: number | null;
  content: string;
}

/** ファイル 1 つ分の差分 */
export interface FileDiff {
  file: DiffFile;
  hunks: DiffHunk[];
  old_content: string | null;
  new_content: string | null;
}

/** 差分の全体 */
export interface DiffResult {
  files: FileDiff[];
  stats: DiffStats;
}

/** 差分のファイル数と行数 */
export interface DiffStats {
  files_changed: number;
  additions: number;
  deletions: number;
}

/** コミット */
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

/** 差分の行に付けたコメント */
export interface ReviewComment extends LineRange {
  id: string;
  file_path: string;
  code_snippet: string;
  body: string;
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
  /** 書いた人 */
  author: "human" | "claude";
}

/** スレッド。最初のコメント、返信、解決したかを持つ */
export interface ReviewThread {
  root: ReviewComment;
  replies: ReviewComment[];
  resolved: boolean;
  resolved_at: number | null;
}

/** 文書の見出しに付けたコメント */
export interface DocComment {
  id: string;
  file_path: string;
  section: string;
  body: string;
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
  /** 書いた人 */
  author: "human" | "claude";
  /** 解決したか */
  resolved: boolean;
  /** 解決した時刻。解決していなければ null */
  resolved_at: number | null;
}

// ---- ゲートのファイル(v3) ----

/** ゲートのファイルに書く、コメント 1 つ */
export interface GateComment {
  id: string;
  body: string;
  author: "human" | "claude";
  type: "comment" | "suggestion" | "question" | "approval";
  created_at: number;
}

/** ゲートのファイルに書く、コードへのスレッド */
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

/** ゲートのファイルに書く、文書へのスレッド */
export interface GateDocThread {
  id: string;
  file: string;
  section: string;
  resolved: boolean;
  resolved_at: number | null;
  comments: GateComment[];
}

/** 画面の中央の表示のしかた */
export type DisplayMode = "diff" | "split" | "viewer";

/** Split で、右側に出すもの */
export type RightPaneMode = "docs" | "terminal" | "review" | "inspector";

/** 差分の並べ方(名前は Pierre の diffStyle に合わせている) */
export type DiffLayout = "split" | "unified";

/** リポジトリの情報 */
export interface RepoInfo {
  repo_name: string;
  branch_name: string | null;
  is_worktree: boolean;
}

/** コミットゲートの状態 */
export type GateStatus = "none" | "approved" | "rejected" | "invalidated";

/** レビューの判定。まだ判定していないか、判定のあとに中身が変わったら reviewing */
export type ReviewStatus = "reviewing" | "approved" | "rejected";

/** コミットゲートのファイルの中身(v3) */
export interface CommitGateData {
  version: number;
  status: ReviewStatus;
  timestamp: string;
  threads: GateThread[];
  doc_threads: GateDocThread[];
}

/** check_changes が返す、変わったかどうか */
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

/** 差分をどこから取るか */
export type DiffSource =
  /** 次のコミットに入る変更 */
  | { type: "pending"; unapproved?: true }
  /** コミットしていない変更すべて。unapproved を付けると、まだ承認していない分だけにする */
  | { type: "uncommitted"; unapproved?: true };

// ---- LSPサーバーと Inspector ----

/** LSPサーバーが返した位置 */
export interface LspLocation {
  file_path: string;
  line: number;
  character: number;
  end_line: number;
  end_character: number;
}

/** LSPサーバーが返した、関数や型など */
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

/** 呼び出し元、または呼び出し先 */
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

/** 差分を自動で調べた結果。変わった関数ごとに 1 つ */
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
  /** 変わっていない関数を間にはさんで、この関数を使っている、変わった関数 */
  used_indirectly_by: IndirectUse[];
  /** 使っている所が多すぎて、間接のつながりを途中で調べるのをやめたか */
  has_unchecked_users: boolean;
}

/** 差分を調べた結果 */
export interface DiffInspection {
  methods: MethodInspectionResult[];
  /** 調べられなかった言語の、理由と次にすること。調べられた言語の結果は methods に入る */
  errors: string[];
}

/** 変わった関数が、別の変わった関数を使っている所 */
export interface ChangedUse {
  /** 使っている側が、解析結果の何番目か */
  method_index: number;
  /** 使っている行 (0始まり) */
  lines: number[];
}

/** 変わった関数が、変わっていない関数を間にはさんで、別の変わった関数を使っている所 */
export interface IndirectUse {
  /** 使っている側が、解析結果の何番目か */
  method_index: number;
  /** 間にある関数。使っている側に近い順 */
  between: FunctionBetween[];
}

/** 変わった関数の間にある、変わっていない関数 */
export interface FunctionBetween {
  name: string;
  file_path: string;
  /** 関数の名前がある位置 (0始まり) */
  line: number;
  character: number;
}

/** 調べている途中の、進み具合 */
export interface InspectorProgress {
  done: number;
  total: number;
}
