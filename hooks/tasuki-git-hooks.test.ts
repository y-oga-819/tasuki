import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Claude Code の設定の env と同じもの */
const GATE = {
  GIT_CONFIG_COUNT: "1",
  GIT_CONFIG_KEY_0: "core.hooksPath",
  GIT_CONFIG_VALUE_0: resolve("hooks/tasuki-git-hooks"),
};

/** コミットを止めても本物の Tasuki が開かないように、PATH から外す */
const PATH = (process.env.PATH ?? "")
  .split(":")
  .filter((dir) => !existsSync(join(dir, "tasuki")))
  .join(":");

let repo: string;

const options = () => ({ cwd: repo, encoding: "utf8" as const });
const user = ["-c", "user.name=t", "-c", "user.email=t@example.com"];

/** 自分でターミナルから動かす git */
const git = (...args: string[]) => execFileSync("git", [...user, ...args], options()).trim();

/** Claude Code が動かす git。止められたら、その理由を返す */
function claudeGit(...args: string[]) {
  // bin は、偽物の tasuki を置くためのフォルダ
  const env = { ...process.env, ...GATE, PATH: `${join(repo, ".git/bin")}:${PATH}` };
  const { status, stderr } = spawnSync("git", [...user, ...args], { ...options(), env });
  return status === 0 ? "通った" : stderr;
}

const write = (path: string, body: string) => {
  mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, path), body);
};

/** 呼ばれたら hook-log に名前を残す hook を作る */
function addHook(path: string) {
  write(path, `#!/bin/sh\necho "${basename(path)} $*" >> hook-log\n`);
  chmodSync(join(repo, path), 0o755);
}

/** Tasuki で承認したときと同じ記録を作る。deleted は消したファイル */
function approve(paths: string[], deleted: string[] = []) {
  const approvals = Object.fromEntries([
    ...paths.map((path) => [path, git("hash-object", "--", path)]),
    ...deleted.map((path) => [path, "deleted"]),
  ]);
  write(".git/tasuki/approvals.json", JSON.stringify(approvals));
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "tasuki-hook-"));
  git("init", "-q", "-b", "main");
  write("a.txt", "1\n");
  write("b.txt", "1\n");
  git("add", ".");
  git("commit", "-qm", "initial");
  write("a.txt", "2\n");
  write("b.txt", "2\n");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("承認していない中身を止める", () => {
  it("止めたファイルの名前を伝える", () => {
    expect(claudeGit("commit", "-qam", "x")).toContain("  a.txt\n  b.txt\n");
  });

  it("自分で動かした git は止めない", () => {
    git("commit", "-qam", "x");
    expect(git("log", "-1", "--format=%s")).toBe("x");
  });

  it("コミットに入れないファイルは、承認していなくてもよい", () => {
    approve(["a.txt"]);
    write("memo.txt", "1\n");
    expect(claudeGit("commit", "-qm", "a", "a.txt")).toBe("通った");
    expect(claudeGit("commit", "-qm", "b", "b.txt")).toContain("  b.txt\n");
  });

  it("1回の承認で、分けてコミットできる", () => {
    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qm", "a", "a.txt")).toBe("通った");
    expect(claudeGit("commit", "-qam", "b")).toBe("通った");
    expect(claudeGit("commit", "-q", "--amend", "-m", "b2")).toBe("通った");
  });

  it("承認のあとに変えたファイルだけを知らせる", () => {
    approve(["a.txt", "b.txt"]);
    appendFileSync(join(repo, "b.txt"), "3\n");
    const reason = claudeGit("commit", "-qam", "x");
    expect(reason).toContain("  b.txt\n");
    expect(reason).not.toContain("a.txt");
  });

  it("ステージに残った古い中身は止める", () => {
    git("add", "a.txt");
    write("a.txt", "3\n");
    approve(["a.txt"]);
    expect(claudeGit("commit", "-qm", "x")).toContain("  a.txt\n");
    git("add", "a.txt");
    expect(claudeGit("commit", "-qm", "x")).toBe("通った");
  });

  it("新しいファイルと消したファイルも調べる", () => {
    write("新しい ファイル.txt", "1\n");
    rmSync(join(repo, "b.txt"));
    git("add", "-A");
    approve(["a.txt"]);
    expect(claudeGit("-c", "core.quotePath=false", "commit", "-qm", "x")).toContain(
      "  b.txt\n  新しい ファイル.txt\n",
    );
    approve(["a.txt", "新しい ファイル.txt"], ["b.txt"]);
    expect(claudeGit("commit", "-qm", "x")).toBe("通った");
  });

  it("承認の記録が壊れていれば止める", () => {
    write(".git/tasuki/approvals.json", "{");
    expect(claudeGit("commit", "-qam", "x")).toContain("could not compare");
  });

  it("衝突を直したマージでは、自分で直したファイルだけを調べる", () => {
    git("commit", "-qam", "main 側");
    git("switch", "-qc", "other", "HEAD~1");
    write("a.txt", "other\n");
    write("only-other.txt", "1\n");
    git("add", ".");
    git("commit", "-qm", "other 側");
    git("switch", "-q", "main");
    expect(() => git("merge", "-q", "other")).toThrow();
    write("a.txt", "直した\n");
    git("add", "a.txt");

    const reason = claudeGit("commit", "-qm", "merge");
    expect(reason).toContain("  a.txt\n");
    expect(reason).not.toContain("only-other.txt");
    approve(["a.txt"]);
    expect(claudeGit("commit", "-qm", "merge")).toBe("通った");
  });
});

describe("止めたコミットを Tasuki で見る", () => {
  const record = () => join(repo, ".git/tasuki/pending-commit.json");

  it.each([
    ["git add してからのコミット", ["commit", "-qm", "x"], "a.txt\nnew.txt"],
    ["-a を付けたコミット", ["commit", "-qam", "x"], "a.txt\nb.txt\nnew.txt"],
    ["ファイル名を付けたコミット", ["commit", "-qm", "x", "b.txt"], "b.txt"],
  ])("%s に入るはずだった中身を残す", (_, args, files) => {
    write("new.txt", "1\n");
    git("add", "a.txt", "new.txt");
    expect(claudeGit(...args)).toContain("Ask the user to review");

    const { head, tree } = JSON.parse(readFileSync(record(), "utf8"));
    expect(head).toBe(git("rev-parse", "HEAD"));
    expect(git("diff", "--name-only", head, tree)).toBe(files);
  });

  it("コミットできたら、残した中身を消す", () => {
    claudeGit("commit", "-qam", "x");
    expect(existsSync(record())).toBe(true);
    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qam", "x")).toBe("通った");
    expect(existsSync(record())).toBe(false);
  });

  it("コミットを止めたリポジトリで tasuki を開く", async () => {
    const opened = join(repo, ".git/opened");
    write(".git/bin/tasuki", `#!/bin/sh\necho "$PWD index=$GIT_INDEX_FILE" > .git/opened\n`);
    chmodSync(join(repo, ".git/bin/tasuki"), 0o755);
    expect(claudeGit("commit", "-qam", "x")).toContain("Tasuki is open");

    // このコミットだけの index を、開いた Tasuki に使わせない
    await vi.waitFor(() =>
      expect(readFileSync(opened, "utf8")).toBe(`${realpathSync(repo)} index=\n`),
    );
  });
});

describe("コメントの記録", () => {
  const review = () => join(repo, ".git/tasuki/review.json");
  const writeReview = (status: string, threads: { id: string; resolved: boolean }[] = []) => {
    mkdirSync(dirname(review()), { recursive: true });
    writeFileSync(review(), JSON.stringify({ status, threads, doc_threads: [] }));
  };

  it("差し戻されていたら、承認した中身でも止める", () => {
    approve(["a.txt", "b.txt"]);
    writeReview("rejected");
    expect(claudeGit("commit", "-qam", "x")).toContain("review was rejected");
    // コミットの前にブランチを作っても、判定は残る
    git("switch", "-qc", "feature");
    expect(claudeGit("commit", "-qam", "x")).toContain("review was rejected");
  });

  it("コミットできたら、解決した指摘と判定だけを消す", () => {
    const [open, done] = [{ id: "1", resolved: false }, { id: "2", resolved: true }];
    writeReview("approved", [open, done]);
    approve(["a.txt", "b.txt"]);
    claudeGit("commit", "-qam", "x");
    expect(JSON.parse(readFileSync(review(), "utf8"))).toEqual({
      status: "reviewing",
      threads: [open],
      doc_threads: [],
    });
  });

  it("残す指摘がなければ、コミットできたときだけファイルを消す", () => {
    writeReview("approved");
    claudeGit("commit", "-qam", "x");
    expect(existsSync(review())).toBe(true);
    approve(["a.txt", "b.txt"]);
    claudeGit("commit", "-qam", "x");
    expect(existsSync(review())).toBe(false);
  });
});

describe("リポジトリにもともとある hook", () => {
  it.each([
    [".git/hooks", null],
    [".husky", ".husky"],
  ])("%s の hook も動く", (dir, hooksPath) => {
    if (hooksPath) git("config", "core.hooksPath", hooksPath);
    for (const name of ["pre-commit", "commit-msg", "post-commit"]) addHook(`${dir}/${name}`);
    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qam", "x")).toBe("通った");
    expect(execFileSync("cat", ["hook-log"], options())).toBe(
      "pre-commit \ncommit-msg .git/COMMIT_EDITMSG\npost-commit \n",
    );
  });

  it("もとの hook が失敗したら、コミットも止まる", () => {
    write(".git/hooks/pre-commit", "#!/bin/sh\necho lint error >&2\nexit 1\n");
    chmodSync(join(repo, ".git/hooks/pre-commit"), 0o755);
    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qam", "x")).toContain("lint error");
  });

  it("もとの hook が整形したら、整形したあとの中身を調べる", () => {
    write(".git/hooks/pre-commit", "#!/bin/sh\necho 整形した > a.txt\ngit add a.txt\n");
    chmodSync(join(repo, ".git/hooks/pre-commit"), 0o755);
    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qam", "x")).toContain("  a.txt\n");

    approve(["a.txt", "b.txt"]);
    expect(claudeGit("commit", "-qam", "x")).toBe("通った");
    expect(git("show", "HEAD:a.txt")).toBe("整形した");
  });
});
