use git2::{
    Delta, DiffFindOptions, DiffFormat, DiffOptions, Index, IndexEntry, IndexTime, Oid, Repository,
    Tree,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::Path;

use crate::error::TasukiError;
use super::approvals::{comparable_approvals, hash_working_file, Approvals, DELETED};
use super::repo::{open_repo, read_working_file};

/// 差分に含まれる、変更されたファイル1つ
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffFile {
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub additions: usize,
    pub deletions: usize,
    pub is_binary: bool,
    pub is_generated: bool,
    /// 画面に出した中身のハッシュ。承認はこの中身に付ける (消したファイルは "deleted")
    #[serde(default)]
    pub content_hash: Option<String>,
}

/// 差分の hunk(変更のまとまり)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffHunk {
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub lines: Vec<DiffLine>,
}

/// 差分の 1 行
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffLine {
    pub origin: char,
    pub old_lineno: Option<u32>,
    pub new_lineno: Option<u32>,
    pub content: String,
}

/// ファイル1つ分の差分
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileDiff {
    pub file: DiffFile,
    pub hunks: Vec<DiffHunk>,
    pub old_content: Option<String>,
    pub new_content: Option<String>,
}

/// 差分全体
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffResult {
    pub files: Vec<FileDiff>,
    pub stats: DiffStats,
}

/// 差分の集計
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiffStats {
    pub files_changed: usize,
    pub additions: usize,
    pub deletions: usize,
}

/// 自動生成とみなすファイル名のパターン
const GENERATED_PATTERNS: &[&str] = &[
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "Cargo.lock",
    "Gemfile.lock",
    "poetry.lock",
    "composer.lock",
    ".min.js",
    ".min.css",
    ".map",
    ".generated.",
    "__generated__",
];
const MAX_INLINE_FILE_BYTES: u64 = 1_000_000;

fn is_generated_file(path: &str) -> bool {
    GENERATED_PATTERNS
        .iter()
        .any(|pattern| path.contains(pattern))
}

fn delta_to_status(delta: Delta) -> &'static str {
    match delta {
        Delta::Added | Delta::Untracked => "added",
        Delta::Deleted => "deleted",
        Delta::Modified => "modified",
        Delta::Renamed => "renamed",
        Delta::Copied => "copied",
        Delta::Typechange => "typechange",
        _ => "unknown",
    }
}

/// 作業ツリーと比べるときの設定。まだ git に入れていないファイルも出す
fn workdir_options() -> DiffOptions {
    let mut opts = DiffOptions::new();
    opts.include_untracked(true);
    opts.recurse_untracked_dirs(true);
    opts.show_untracked_content(true);
    // .git/index には書き込まない。Claude Code が同じリポジトリで git を動かしているかもしれないため。
    opts.update_index(false);
    opts
}

/// 作業ツリーと index の差分(ステージしていない変更)を取得する
pub fn get_working_diff(repo_path: &str) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;
    let mut opts = workdir_options();
    let mut diff = repo.diff_index_to_workdir(None, Some(&mut opts))?;
    parse_diff(&repo, &mut diff, NewSide::WorkingTree)
}

/// ステージした変更の差分(index と HEAD)を取得する
pub fn get_staged_diff(repo_path: &str) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;
    let head = repo.head().and_then(|h| h.peel_to_tree())?;
    let mut diff = repo.diff_tree_to_index(Some(&head), None, None)?;
    parse_diff(&repo, &mut diff, NewSide::Git)
}

/// コミットしていない変更をすべて取得する(ステージ済み、未ステージ、未追跡)
pub fn get_uncommitted_diff(repo_path: &str) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;
    let head_tree = repo.head().and_then(|h| h.peel_to_tree()).ok();

    let mut opts = workdir_options();
    // diff_tree_to_workdir_with_index を使い、HEAD と作業ツリーの差分を 1 回で取得する。
    // merge(staged, working) と違い、未追跡のファイルが残る。
    let mut diff = repo.diff_tree_to_workdir_with_index(head_tree.as_ref(), Some(&mut opts))?;

    parse_diff(&repo, &mut diff, NewSide::WorkingTree)
}

/// まだ承認していない変更を取得する。承認したことのあるファイルは承認した中身と、
/// ほかのファイルは HEAD と比べる。
pub fn get_unapproved_diff(repo_path: &str) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;
    let head = repo.head().and_then(|h| h.peel_to_tree()).ok();
    let mut opts = workdir_options();
    let mut changed = repo.diff_tree_to_workdir_with_index(head.as_ref(), Some(&mut opts))?;
    if changed.deltas().len() == 0 {
        // このまま進むとパスの指定が空になり、リポジトリの全ファイルを比べてしまう
        return parse_diff(&repo, &mut changed, NewSide::WorkingTree);
    }

    // 比べる相手を、メモリの中だけの index に並べる
    let approvals = comparable_approvals(&repo, head.as_ref());
    let mut base = Index::new()?;
    let mut opts = workdir_options();
    opts.disable_pathspec_match(true);
    for delta in changed.deltas() {
        let file = delta.new_file();
        let Some(path) = file.path() else {
            continue;
        };
        opts.pathspec(path);
        let mode = u32::from(file.mode());
        if let Some((id, mode)) = reviewed_content(&repo, head.as_ref(), &approvals, path, mode) {
            base.add(&index_entry(path, id, mode))?;
        }
    }
    let mut diff = repo.diff_index_to_workdir(Some(&base), Some(&mut opts))?;
    parse_diff(&repo, &mut diff, NewSide::WorkingTree)
}

/// 比べる相手の中身の番号と mode。承認した中身があればそれを、なければ HEAD の中身を返す。
/// どちらにもないか、消すことを承認していれば None。
fn reviewed_content(
    repo: &Repository,
    head: Option<&Tree<'_>>,
    approvals: &Approvals,
    path: &Path,
    current_mode: u32,
) -> Option<(Oid, u32)> {
    let approved = approvals.get(&*path.to_string_lossy());
    if approved.is_some_and(|hash| hash == DELETED) {
        return None;
    }
    // 承認した中身は、git の掃除 (gc) で消えていることがある
    let saved = approved
        .and_then(|hash| Oid::from_str(hash).ok())
        .filter(|id| repo.find_blob(*id).is_ok());
    if let Some(id) = saved {
        // 消えたファイルには mode がない
        return Some((id, if current_mode == 0 { 0o100644 } else { current_mode }));
    }
    let entry = head?.get_path(path).ok()?;
    Some((entry.id(), entry.filemode() as u32))
}

fn index_entry(path: &Path, id: Oid, mode: u32) -> IndexEntry {
    IndexEntry {
        ctime: IndexTime::new(0, 0),
        mtime: IndexTime::new(0, 0),
        dev: 0,
        ino: 0,
        mode,
        uid: 0,
        gid: 0,
        file_size: 0,
        id,
        flags: 0,
        flags_extended: 0,
        path: path.to_string_lossy().into_owned().into_bytes(),
    }
}

/// 2つの ref(コミット、ブランチ、タグ)の差分を取得する
pub fn get_ref_diff(
    repo_path: &str,
    from_ref: &str,
    to_ref: &str,
) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;

    let from_obj = repo
        .revparse_single(from_ref)
        .map_err(|e| TasukiError::Git(format!("Cannot resolve '{}': {}", from_ref, e.message())))?;
    let to_obj = repo
        .revparse_single(to_ref)
        .map_err(|e| TasukiError::Git(format!("Cannot resolve '{}': {}", to_ref, e.message())))?;

    let from_tree = from_obj.peel_to_tree()?;
    let to_tree = to_obj.peel_to_tree()?;
    let mut diff = repo.diff_tree_to_tree(Some(&from_tree), Some(&to_tree), None)?;
    parse_diff(&repo, &mut diff, NewSide::Git)
}

/// 指定したコミットと、その親との差分を取得する
pub fn get_commit_diff(repo_path: &str, commit_ref: &str) -> Result<DiffResult, TasukiError> {
    let repo = open_repo(repo_path)?;

    let obj = repo.revparse_single(commit_ref).map_err(|e| {
        TasukiError::Git(format!("Cannot resolve '{}': {}", commit_ref, e.message()))
    })?;

    let commit = obj.peel_to_commit()?;
    let commit_tree = commit.tree()?;
    let parent_tree = if commit.parent_count() > 0 {
        Some(commit.parent(0).and_then(|p| p.tree())?)
    } else {
        None
    };

    let mut diff = repo.diff_tree_to_tree(parent_tree.as_ref(), Some(&commit_tree), None)?;
    parse_diff(&repo, &mut diff, NewSide::Git)
}

/// 変更を検知するために、DiffResult の SHA-256 ハッシュを求める
pub fn compute_diff_hash(diff_result: &DiffResult) -> String {
    let json = serde_json::to_string(diff_result).unwrap_or_default();
    let hash = Sha256::digest(json.as_bytes());
    hash.iter().map(|b| format!("{:02x}", b)).collect()
}

// ---------------------------------------------------------------------------
// DiffParser: diff.print() のコールバックで書き換える状態をまとめる
// ---------------------------------------------------------------------------

struct DiffParser {
    files: Vec<FileDiff>,
    path_to_idx: HashMap<String, usize>,
    current_file_idx: Option<usize>,
    current_hunk_header: String,
    current_hunk_old_start: u32,
    current_hunk_old_lines: u32,
    current_hunk_new_start: u32,
    current_hunk_new_lines: u32,
    current_lines: Vec<DiffLine>,
    additions_count: Vec<usize>,
    deletions_count: Vec<usize>,
}

impl DiffParser {
    fn new(files: Vec<FileDiff>) -> Self {
        let path_to_idx: HashMap<String, usize> = files
            .iter()
            .enumerate()
            .map(|(i, f)| (f.file.path.clone(), i))
            .collect();
        let len = files.len();
        Self {
            files,
            path_to_idx,
            current_file_idx: None,
            current_hunk_header: String::new(),
            current_hunk_old_start: 0,
            current_hunk_old_lines: 0,
            current_hunk_new_start: 0,
            current_hunk_new_lines: 0,
            current_lines: Vec::new(),
            additions_count: vec![0; len],
            deletions_count: vec![0; len],
        }
    }

    fn flush_hunk(&mut self) {
        if let Some(idx) = self.current_file_idx {
            if !self.current_lines.is_empty() {
                self.files[idx].hunks.push(DiffHunk {
                    header: self.current_hunk_header.clone(),
                    old_start: self.current_hunk_old_start,
                    old_lines: self.current_hunk_old_lines,
                    new_start: self.current_hunk_new_start,
                    new_lines: self.current_hunk_new_lines,
                    lines: std::mem::take(&mut self.current_lines),
                });
            }
        }
    }

    fn handle_line(
        &mut self,
        delta: git2::DiffDelta<'_>,
        hunk: Option<git2::DiffHunk<'_>>,
        line: git2::DiffLine<'_>,
    ) -> bool {
        let file_path = delta
            .new_file()
            .path()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        let Some(&file_idx) = self.path_to_idx.get(&file_path) else {
            eprintln!("Skipping diff line for unmatched path: {}", file_path);
            return true;
        };

        if self.current_file_idx != Some(file_idx) {
            self.flush_hunk();
            self.current_file_idx = Some(file_idx);
            self.current_hunk_header.clear();
        }

        if let Some(h) = hunk {
            self.flush_hunk();
            self.current_hunk_header = String::from_utf8_lossy(h.header()).trim().to_string();
            self.current_hunk_old_start = h.old_start();
            self.current_hunk_old_lines = h.old_lines();
            self.current_hunk_new_start = h.new_start();
            self.current_hunk_new_lines = h.new_lines();
        }

        let origin = line.origin();
        let content = String::from_utf8_lossy(line.content()).to_string();

        match origin {
            '+' | '>' => {
                self.additions_count[file_idx] += 1;
            }
            '-' | '<' => {
                self.deletions_count[file_idx] += 1;
            }
            _ => {}
        }

        if matches!(origin, '+' | '-' | ' ') {
            self.current_lines.push(DiffLine {
                origin,
                old_lineno: line.old_lineno(),
                new_lineno: line.new_lineno(),
                content,
            });
        }

        true
    }

    fn finish(mut self, stats: git2::DiffStats) -> DiffResult {
        self.flush_hunk();

        for (i, file) in self.files.iter_mut().enumerate() {
            file.file.additions = self.additions_count[i];
            file.file.deletions = self.deletions_count[i];
        }

        DiffResult {
            stats: DiffStats {
                files_changed: stats.files_changed(),
                additions: stats.insertions(),
                deletions: stats.deletions(),
            },
            files: self.files,
        }
    }
}

/// 差分の変更後の中身がある場所
#[derive(Clone, Copy)]
enum NewSide {
    /// 作業ツリーのファイル
    WorkingTree,
    /// git に保存した中身(index かコミット)
    Git,
}

/// git2::Diff を DiffResult に変換する
fn parse_diff(
    repo: &Repository,
    diff: &mut git2::Diff,
    new_side: NewSide,
) -> Result<DiffResult, TasukiError> {
    // 名前の変更とコピーを検出する(未追跡のファイルも、変更後の候補に入れる)
    let mut find_opts = DiffFindOptions::new();
    find_opts.renames(true);
    find_opts.copies(true);
    find_opts.for_untracked(true);
    diff.find_similar(Some(&mut find_opts))?;

    let mut files: Vec<FileDiff> = Vec::new();
    // files と同じ順の、変更前と変更後の中身の番号
    let mut blob_ids: Vec<(Oid, Oid)> = Vec::new();
    let stats = diff.stats()?;

    let num_deltas = diff.deltas().len();
    for i in 0..num_deltas {
        let delta = diff.get_delta(i).unwrap();
        let new_file_path = delta
            .new_file()
            .path()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default();

        // .worktrees/ の中(git worktree のファイル)は飛ばす
        if new_file_path.starts_with(".worktrees/") {
            continue;
        }

        let old_path = if delta.status() == Delta::Renamed {
            delta
                .old_file()
                .path()
                .map(|p| p.to_string_lossy().to_string())
        } else {
            None
        };

        let is_binary = delta.new_file().is_binary() || delta.old_file().is_binary();

        let diff_file = DiffFile {
            path: new_file_path.clone(),
            old_path,
            status: delta_to_status(delta.status()).to_string(),
            additions: 0,
            deletions: 0,
            is_binary,
            is_generated: is_generated_file(&new_file_path),
            content_hash: content_hash(repo, &delta, &new_file_path),
        };

        files.push(FileDiff {
            file: diff_file,
            hunks: Vec::new(),
            old_content: None,
            new_content: None,
        });
        blob_ids.push((delta.old_file().id(), delta.new_file().id()));
    }

    // DiffParser で、hunk と行を読み取る
    let mut parser = DiffParser::new(files);

    diff.print(DiffFormat::Patch, |delta, hunk, line| {
        parser.handle_line(delta, hunk, line)
    })?;

    let mut result = parser.finish(stats);

    for (file_diff, (old_id, new_id)) in result.files.iter_mut().zip(blob_ids) {
        (file_diff.old_content, file_diff.new_content) =
            load_contents(repo, &file_diff.file, old_id, new_id, new_side);
    }

    Ok(result)
}

/// 変更後の中身のハッシュ。中身を読むより先に求めるので、読んでいる間にファイルが
/// 変わっても、見ていない中身を承認したことにはならない。
fn content_hash(repo: &Repository, delta: &git2::DiffDelta<'_>, path: &str) -> Option<String> {
    if delta.status() == Delta::Deleted {
        return Some(DELETED.to_string());
    }
    let id = delta.new_file().id();
    if !id.is_zero() {
        return Some(id.to_string());
    }
    // 作業ツリーのファイルには、まだ番号が付いていないことがある
    hash_working_file(repo.workdir()?, path)
}

/// 変更前後の全文を、差分が比べた中身そのものから読む。
///
/// 自動生成のファイルと、片方でも読めない(大きすぎるなど)ファイルは、全文なしで
/// hunk だけを表示する。片方だけを渡すと、すべての行が変わったように見えるため。
fn load_contents(
    repo: &Repository,
    file: &DiffFile,
    old_id: Oid,
    new_id: Oid,
    new_side: NewSide,
) -> (Option<String>, Option<String>) {
    if file.is_binary || file.is_generated {
        return (None, None);
    }
    let old = (file.status != "added").then(|| read_blob(repo, old_id));
    let new = (file.status != "deleted").then(|| match new_side {
        NewSide::WorkingTree => read_small_working_file(repo, &file.path),
        NewSide::Git => read_blob(repo, new_id),
    });
    match (old.transpose(), new.transpose()) {
        (Ok(old), Ok(new)) => (old, new),
        _ => (None, None),
    }
}

fn read_small_working_file(repo: &Repository, path: &str) -> Result<String, TasukiError> {
    if let Some(workdir) = repo.workdir() {
        if let Ok(meta) = std::fs::metadata(workdir.join(path)) {
            check_size(meta.len())?;
        }
    }
    read_working_file(repo, path)
}

/// git に保存した中身を、番号で読む
fn read_blob(repo: &Repository, id: Oid) -> Result<String, TasukiError> {
    let blob = repo.find_blob(id)?;
    if blob.is_binary() {
        return Err(TasukiError::Git("Binary file".to_string()));
    }
    check_size(blob.size() as u64)?;
    Ok(String::from_utf8_lossy(blob.content()).to_string())
}

fn check_size(bytes: u64) -> Result<(), TasukiError> {
    if bytes > MAX_INLINE_FILE_BYTES {
        return Err(TasukiError::Git(format!(
            "File too large: {} bytes (limit: {} bytes)",
            bytes, MAX_INLINE_FILE_BYTES
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::has_changes;
    use git2::Repository as Git2Repo;
    use std::fs;
    use std::path::Path;
    use tempfile::TempDir;

    fn setup_repo() -> (TempDir, String) {
        let dir = TempDir::new().unwrap();
        let repo = Git2Repo::init(dir.path()).unwrap();
        let file_path = dir.path().join("hello.txt");
        fs::write(&file_path, "hello world\n").unwrap();
        let mut index = repo.index().unwrap();
        index.add_path(Path::new("hello.txt")).unwrap();
        index.write().unwrap();
        let tree_id = index.write_tree().unwrap();
        let tree = repo.find_tree(tree_id).unwrap();
        let sig = git2::Signature::now("Test", "test@test.com").unwrap();
        repo.commit(Some("HEAD"), &sig, &sig, "initial", &tree, &[])
            .unwrap();
        let path = dir.path().to_string_lossy().to_string();
        (dir, path)
    }

    #[test]
    fn test_untracked_file_appears_in_diff() {
        let (dir, repo_path) = setup_repo();
        fs::write(dir.path().join("new_file.txt"), "new content\n").unwrap();

        let result = get_uncommitted_diff(&repo_path).unwrap();
        let new_file = result.files.iter().find(|f| f.file.path == "new_file.txt");
        assert!(new_file.is_some(), "Untracked file should appear in diff");
        assert_eq!(new_file.unwrap().file.status, "added");
    }

    #[test]
    fn test_workdir_diffs_do_not_write_index() {
        let (dir, repo_path) = setup_repo();
        let index_path = dir.path().join(".git/index");
        // 中身は同じで更新日時だけが変わると、index の記録が古くなる。
        std::thread::sleep(std::time::Duration::from_millis(1100));
        fs::write(dir.path().join("hello.txt"), "hello world\n").unwrap();
        let before = fs::read(&index_path).unwrap();

        get_uncommitted_diff(&repo_path).unwrap();
        get_working_diff(&repo_path).unwrap();
        has_changes(&open_repo(&repo_path).unwrap()).unwrap();

        assert_eq!(before, fs::read(&index_path).unwrap());
    }

    #[test]
    fn test_rename_detected() {
        let (dir, repo_path) = setup_repo();
        fs::rename(
            dir.path().join("hello.txt"),
            dir.path().join("hello_renamed.txt"),
        )
        .unwrap();

        let result = get_uncommitted_diff(&repo_path).unwrap();
        let renamed = result.files.iter().find(|f| f.file.status == "renamed");
        assert!(
            renamed.is_some(),
            "Rename should be detected by find_similar"
        );
        assert_eq!(renamed.unwrap().file.path, "hello_renamed.txt");
        assert_eq!(renamed.unwrap().file.old_path.as_deref(), Some("hello.txt"));
    }

    #[test]
    fn test_is_generated_file() {
        assert!(is_generated_file("package-lock.json"));
        assert!(is_generated_file("node_modules/foo/package-lock.json"));
        assert!(is_generated_file("dist/app.min.js"));
        assert!(is_generated_file("styles.min.css"));
        assert!(is_generated_file("Cargo.lock"));
        assert!(!is_generated_file("src/main.rs"));
        assert!(!is_generated_file("README.md"));
        assert!(!is_generated_file("package.json"));
    }

    #[test]
    fn test_compute_diff_hash_deterministic() {
        let result = DiffResult {
            files: vec![],
            stats: DiffStats {
                files_changed: 0,
                additions: 0,
                deletions: 0,
            },
        };
        let hash1 = compute_diff_hash(&result);
        let hash2 = compute_diff_hash(&result);
        assert_eq!(hash1, hash2, "Same input should produce same hash");
        assert!(!hash1.is_empty());
    }
}
