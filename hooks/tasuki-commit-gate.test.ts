import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HOOK = resolve("hooks/tasuki-commit-gate.sh");
const PASS = 0;
const BLOCK = 2;

let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd: repo,
    encoding: "utf8",
  }).trim();

const write = (path: string, body: string) => writeFileSync(join(repo, path), body);

/** Tasuki で承認したときと同じ記録を作る。deleted は消したファイル */
function approve(paths: string[], deleted: string[] = []) {
  const approvals = Object.fromEntries([
    ...paths.map((path) => [path, git("hash-object", "--", path)]),
    ...deleted.map((path) => [path, "deleted"]),
  ]);
  mkdirSync(join(repo, ".git/tasuki"), { recursive: true });
  write(".git/tasuki/approvals.json", JSON.stringify(approvals));
}

function runHook(command = "git commit -m x") {
  const input = JSON.stringify({ tool_input: { command } });
  const { status, stderr } = spawnSync("bash", [HOOK], { cwd: repo, input, encoding: "utf8" });
  return { status, stderr };
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "tasuki-hook-"));
  git("init", "-q");
  write("a.txt", "1\n");
  write("b.txt", "1\n");
  git("add", ".");
  git("commit", "-qm", "initial");
  write("a.txt", "2\n");
  write("b.txt", "2\n");
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("tasuki-commit-gate", () => {
  it("承認していない変更は止め、ファイルの名前を伝える", () => {
    const { status, stderr } = runHook();
    expect(status).toBe(BLOCK);
    expect(stderr).toContain("  a.txt\n  b.txt\n");
  });

  it("git commit でないコマンドは調べない", () => {
    expect(runHook("git status").status).toBe(PASS);
  });

  it("1回の承認で、分けてコミットでき、失敗しても承認し直さなくてよい", () => {
    approve(["a.txt", "b.txt"]);
    expect(runHook().status).toBe(PASS);
    // コミットが失敗したつもりで、もう一度
    expect(runHook().status).toBe(PASS);
    git("commit", "-qm", "a", "a.txt");
    expect(runHook("git add b.txt && git commit -m b").status).toBe(PASS);
  });

  it("承認のあとに変えたファイルだけを知らせる", () => {
    approve(["a.txt", "b.txt"]);
    appendFileSync(join(repo, "b.txt"), "3\n");
    const { status, stderr } = runHook();
    expect(status).toBe(BLOCK);
    expect(stderr).toContain("  b.txt\n");
    expect(stderr).not.toContain("a.txt");
  });

  it("承認のあとに足したファイルは止める", () => {
    approve(["a.txt", "b.txt"]);
    write("新しい ファイル.txt", "1\n");
    expect(runHook().stderr).toContain("  新しい ファイル.txt\n");
  });

  it("ブランチを切り替えても、承認は残る", () => {
    approve(["a.txt", "b.txt"]);
    git("switch", "-qc", "feature");
    expect(runHook().status).toBe(PASS);
  });

  it("ファイルを消す変更も、承認していれば通る", () => {
    rmSync(join(repo, "b.txt"));
    approve(["a.txt"]);
    expect(runHook().stderr).toContain("  b.txt\n");
    approve(["a.txt"], ["b.txt"]);
    expect(runHook().status).toBe(PASS);
  });

  it("ステージに古い中身が残っていれば止める", () => {
    git("add", "a.txt");
    write("a.txt", "3\n");
    approve(["a.txt", "b.txt"]);
    expect(runHook().stderr).toContain("  a.txt\n");
    git("add", "a.txt");
    expect(runHook().status).toBe(PASS);
  });

  it("承認の記録が壊れていれば止める", () => {
    approve(["a.txt", "b.txt"]);
    write(".git/tasuki/approvals.json", "{");
    expect(runHook().status).toBe(BLOCK);
  });
});
