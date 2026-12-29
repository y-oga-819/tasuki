import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const HOOK = resolve("hooks/tasuki-commit-gate.sh");
const PASS = 0;
const BLOCK = 2;

function runHook(command: string, hooksPath = resolve("hooks/tasuki-git-hooks")) {
  const env = {
    ...process.env,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "core.hooksPath",
    GIT_CONFIG_VALUE_0: hooksPath,
  };
  const input = JSON.stringify({ tool_input: { command } });
  const { status, stderr } = spawnSync("bash", [HOOK], { input, env, encoding: "utf8" });
  return { status, stderr };
}

describe("tasuki-commit-gate", () => {
  it.each([
    "git commit --no-verify -m x",
    "git add . && git -C sub commit -m x --no-verify",
    "git commit -n -m x",
    "git commit -anm x",
    "git -c core.hooksPath=/dev/null commit -m x",
    "git commit -m \"$(cat <<'EOF'\n本文\nEOF\n)\" --no-verify",
  ])("検査を飛ばすコミットは止める: %s", (command) => {
    const { status, stderr } = runHook(command);
    expect(status).toBe(BLOCK);
    expect(stderr).toContain("do not skip the approval check");
  });

  it.each([
    "git commit -m x",
    "git commit -mInitial",
    "git commit --amend --no-edit",
    "git commit -m x && grep -n foo a.txt",
    "git push --no-verify",
    "git log -n 3",
  ])("ほかのコマンドは通す: %s", (command) => {
    expect(runHook(command).status).toBe(PASS);
  });

  it("設定が足りず検査が動かないときは、コミットを止めて知らせる", () => {
    const { status, stderr } = runHook("git commit -m x", "/nowhere");
    expect(status).toBe(BLOCK);
    expect(stderr).toContain("not set up");
    expect(runHook("git status", "/nowhere").status).toBe(PASS);
  });
});
