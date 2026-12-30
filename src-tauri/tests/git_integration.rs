use git2::{Repository, Signature};
use std::fs;
use std::path::Path;
use tempfile::TempDir;

use tasuki_lib::git;

/// 画面のテスト(e2e/tests/ux1-real-diff.spec.ts)が、見本の代わりに読む差分
const REAL_DIFF: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../e2e/fixtures/real-diff.json");

/// 複数のファイルを最初のコミットに入れた、一時的な git リポジトリを作る
fn setup_repo() -> (TempDir, String) {
    let dir = TempDir::new().unwrap();
    let repo = Repository::init(dir.path()).unwrap();

    // 最初のファイルを作る
    fs::write(dir.path().join("hello.txt"), "hello world\n").unwrap();
    fs::create_dir_all(dir.path().join("src")).unwrap();
    fs::write(dir.path().join("src/main.rs"), "fn main() {}\n").unwrap();

    let mut index = repo.index().unwrap();
    index.add_path(Path::new("hello.txt")).unwrap();
    index.add_path(Path::new("src/main.rs")).unwrap();
    index.write().unwrap();
    let tree_id = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = Signature::now("Test", "test@test.com").unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, "initial commit", &tree, &[])
        .unwrap();

    let path = dir.path().to_string_lossy().to_string();
    (dir, path)
}

/// すべての変更をステージして、コミットする
fn commit_all(dir: &TempDir, message: &str) {
    let repo = Repository::open(dir.path()).unwrap();
    let mut index = repo.index().unwrap();
    index
        .add_all(["*"].iter(), git2::IndexAddOption::DEFAULT, None)
        .unwrap();
    index.write().unwrap();
    let tree_id = index.write_tree().unwrap();
    let tree = repo.find_tree(tree_id).unwrap();
    let sig = Signature::now("Test", "test@test.com").unwrap();
    let head = repo.head().unwrap().peel_to_commit().unwrap();
    repo.commit(Some("HEAD"), &sig, &sig, message, &tree, &[&head])
        .unwrap();
}

#[test]
fn uncommitted_diff_has_correct_hunk_structure() {
    let (dir, repo_path) = setup_repo();

    // 差分に前後の行が出るように、複数行のファイルを足す
    fs::write(
        dir.path().join("multi.txt"),
        "line1\nline2\nline3\nline4\nline5\n",
    )
    .unwrap();
    commit_all(&dir, "add multi.txt");

    // 途中の行を変えて、ステージする
    fs::write(
        dir.path().join("multi.txt"),
        "line1\nline2\nchanged\nline4\nline5\n",
    )
    .unwrap();
    let repo = Repository::open(dir.path()).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(Path::new("multi.txt")).unwrap();
    index.write().unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let file = result
        .files
        .iter()
        .find(|f| f.file.path == "multi.txt")
        .unwrap();

    assert!(!file.hunks.is_empty(), "Should have at least one hunk");
    let hunk = &file.hunks[0];
    assert!(!hunk.lines.is_empty(), "Hunk should have lines");

    // ファイルの集計に、変更が反映されている
    assert!(file.file.additions > 0, "Should have additions");
    assert!(file.file.deletions > 0, "Should have deletions");

    // origin の種類ごとに、行番号の有無が正しいことを確かめる
    for line in &hunk.lines {
        match line.origin {
            '+' => {
                assert!(line.new_lineno.is_some());
                assert!(line.old_lineno.is_none());
            }
            '-' => {
                assert!(line.old_lineno.is_some());
                assert!(line.new_lineno.is_none());
            }
            ' ' => {
                assert!(line.old_lineno.is_some());
                assert!(line.new_lineno.is_some());
            }
            _ => {}
        }
    }
}

#[test]
fn 離れた変更ごとに_1_つの_hunk_にまとめる() {
    let (dir, repo_path) = setup_repo();
    let lines: Vec<String> = (1..=20).map(|n| format!("line{n}\n")).collect();
    fs::write(dir.path().join("multi.txt"), lines.concat()).unwrap();
    commit_all(&dir, "add multi.txt");
    let changed = lines.concat().replace("line2\n", "二\n").replace("line18\n", "十八\n");
    fs::write(dir.path().join("multi.txt"), changed).unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let hunks = &result.files[0].hunks;

    let origins: Vec<String> =
        hunks.iter().map(|hunk| hunk.lines.iter().map(|line| line.origin).collect()).collect();
    assert_eq!(origins, [" -+   ", "   -+  "]);
}

/// Rust の出力が変わると落ちる。`UPDATE_REAL_DIFF=1` を付けて動かすと、画面のテストが読む差分を作り直す
#[test]
fn 画面のテストが読む差分は_今の_rust_が作るものと同じ() {
    let (dir, repo_path) = setup_repo();
    let values = dir.path().join("src/values.ts");
    let before: String = (1..=20).map(|n| format!("const value{n} = {n};\n")).collect();
    fs::write(&values, &before).unwrap();
    commit_all(&dir, "add values.ts");
    // 離れた 2 か所で行の増減を変え、変更の前後で行番号がずれるようにする
    let after = before
        .replace("const value3 = 3;\n", "const value3 = 300;\nconst added = 1;\n")
        .replace("const value17 = 17;\n", "");
    fs::write(&values, after).unwrap();
    fs::remove_file(dir.path().join("hello.txt")).unwrap();
    fs::write(dir.path().join("src/new.ts"), "// 新しいファイル\nexport {};\n").unwrap();

    let diff = git::get_uncommitted_diff(&repo_path).unwrap();
    let actual = serde_json::to_string_pretty(&diff).unwrap() + "\n";

    if std::env::var_os("UPDATE_REAL_DIFF").is_some() {
        fs::write(REAL_DIFF, &actual).unwrap();
    }
    assert!(
        fs::read_to_string(REAL_DIFF).unwrap() == actual,
        "e2e/fixtures/real-diff.json が古いです。`UPDATE_REAL_DIFF=1 cargo test` で作り直し、\
         画面のテスト(npm run test:e2e)も通ることを確かめてください。今の出力:\n{actual}"
    );
}

#[test]
fn 末尾の改行の有無を知らせる印は_行数に入れない() {
    let (dir, repo_path) = setup_repo();
    // 変更前: 末尾に改行のないファイルと、あるファイルをコミットしておく
    fs::write(dir.path().join("newline_added.txt"), "one\ntwo").unwrap();
    fs::write(dir.path().join("newline_removed.txt"), "三\n四\n").unwrap();
    commit_all(&dir, "add files");
    // 変更後: 末尾の改行だけを、片方には足し、片方からは消す。末尾に改行のない新しいファイルも作る
    fs::write(dir.path().join("newline_added.txt"), "one\ntwo\n").unwrap();
    fs::write(dir.path().join("newline_removed.txt"), "三\n四").unwrap();
    fs::write(dir.path().join("no_newline.txt"), "新しいファイルの 1 行目").unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let counts: Vec<_> = result
        .files
        .iter()
        .map(|f| (f.file.path.as_str(), f.file.additions, f.file.deletions))
        .collect();

    // 改行だけが変わった行は、git と同じく、消して足したと数える
    assert_eq!(
        counts,
        [("newline_added.txt", 1, 1), ("newline_removed.txt", 1, 1), ("no_newline.txt", 1, 0)]
    );
    assert_eq!((result.stats.additions, result.stats.deletions), (3, 2));
}

#[test]
fn uncommitted_diff_includes_staged_working_and_untracked() {
    let (dir, repo_path) = setup_repo();

    // 変更をステージする
    fs::write(dir.path().join("hello.txt"), "staged change\n").unwrap();
    let repo = Repository::open(dir.path()).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(Path::new("hello.txt")).unwrap();
    index.write().unwrap();

    // 別のファイルを変えて、ステージしない
    fs::write(
        dir.path().join("src/main.rs"),
        "fn main() { println!(\"hi\"); }\n",
    )
    .unwrap();

    // 未追跡のファイルを作る
    fs::write(dir.path().join("new_file.txt"), "new\n").unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();

    let staged = result.files.iter().find(|f| f.file.path == "hello.txt");
    assert!(staged.is_some(), "Staged file should appear");

    let working = result.files.iter().find(|f| f.file.path == "src/main.rs");
    assert!(working.is_some(), "Working tree change should appear");

    let untracked = result.files.iter().find(|f| f.file.path == "new_file.txt");
    assert!(untracked.is_some(), "Untracked file should appear");
    assert_eq!(untracked.unwrap().file.status, "added");
}

#[test]
fn old_content_and_new_content_set_for_modified_file() {
    let (dir, repo_path) = setup_repo();

    fs::write(dir.path().join("hello.txt"), "updated content\n").unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let file = result
        .files
        .iter()
        .find(|f| f.file.path == "hello.txt")
        .unwrap();

    assert!(
        file.old_content.is_some(),
        "Modified file should have old_content"
    );
    assert!(
        file.new_content.is_some(),
        "Modified file should have new_content"
    );
    assert!(file.old_content.as_ref().unwrap().contains("hello world"));
    assert!(file
        .new_content
        .as_ref()
        .unwrap()
        .contains("updated content"));
}

#[test]
fn added_file_has_no_old_content() {
    let (dir, repo_path) = setup_repo();

    fs::write(dir.path().join("brand_new.txt"), "brand new\n").unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let file = result
        .files
        .iter()
        .find(|f| f.file.path == "brand_new.txt")
        .unwrap();

    assert_eq!(file.file.status, "added");
    assert!(
        file.old_content.is_none(),
        "Added file should have no old_content"
    );
    assert!(
        file.new_content.is_some(),
        "Added file should have new_content"
    );
}

#[test]
fn deleted_file_has_no_new_content() {
    let (dir, repo_path) = setup_repo();

    // 追跡しているファイルを消して、ステージする
    fs::remove_file(dir.path().join("hello.txt")).unwrap();
    let repo = Repository::open(dir.path()).unwrap();
    let mut index = repo.index().unwrap();
    index.remove_path(Path::new("hello.txt")).unwrap();
    index.write().unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();
    let file = result
        .files
        .iter()
        .find(|f| f.file.path == "hello.txt")
        .unwrap();

    assert_eq!(file.file.status, "deleted");
    assert!(
        file.old_content.is_some(),
        "Deleted file should have old_content"
    );
    assert!(
        file.new_content.is_none(),
        "Deleted file should have no new_content"
    );
}

/// 差分に含まれるファイルの、変更前と変更後の全文
fn contents_of(result: &git::DiffResult, path: &str) -> (Option<String>, Option<String>) {
    let file = result.files.iter().find(|f| f.file.path == path).unwrap();
    (file.old_content.clone(), file.new_content.clone())
}

fn text(s: &str) -> Option<String> {
    Some(s.to_string())
}

#[test]
fn 次のコミットに入る差分の全文は_作業ツリーではなく_stage_の中身になる() {
    let (dir, repo_path) = setup_repo();
    fs::write(dir.path().join("hello.txt"), "stage した中身\n").unwrap();
    let repo = Repository::open(dir.path()).unwrap();
    let mut index = repo.index().unwrap();
    index.add_path(Path::new("hello.txt")).unwrap();
    index.write().unwrap();
    fs::write(dir.path().join("hello.txt"), "あとで変えた中身\n").unwrap();

    let result = git::get_pending_diff(&repo_path, false).unwrap();

    assert_eq!(
        contents_of(&result, "hello.txt"),
        (text("hello world\n"), text("stage した中身\n"))
    );
}

#[test]
fn 名前を変えたファイルの変更前は_元の名前の中身になる() {
    let (dir, repo_path) = setup_repo();
    fs::rename(dir.path().join("hello.txt"), dir.path().join("renamed.txt")).unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();

    assert_eq!(
        contents_of(&result, "renamed.txt"),
        (text("hello world\n"), text("hello world\n"))
    );
}

#[test]
fn 変更前が大きすぎるファイルは_全文なしで_hunk_だけにする() {
    let (dir, repo_path) = setup_repo();
    fs::write(dir.path().join("hello.txt"), "大きいファイル\n".repeat(60_000)).unwrap();
    commit_all(&dir, "大きくする");
    fs::write(dir.path().join("hello.txt"), "小さくした\n").unwrap();

    let result = git::get_uncommitted_diff(&repo_path).unwrap();

    assert_eq!(contents_of(&result, "hello.txt"), (None, None));
    assert!(!result.files[0].hunks.is_empty());
}
