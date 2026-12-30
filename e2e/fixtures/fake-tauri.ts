import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";

/** Tauri の公式のモック。ブラウザで動くように、1 つの関数で包む */
const mocks = readFileSync(createRequire(import.meta.url).resolve("@tauri-apps/api/mocks"), "utf8");

/** Rust が本物の git リポジトリから作った差分。Rust の出力とずれると、Rust のテスト(git_integration.rs)が落ちる */
export const realDiff: unknown = JSON.parse(
  readFileSync(new URL("./real-diff.json", import.meta.url), "utf8"),
);

const noDiff = { files: [], stats: { files_changed: 0, additions: 0, deletions: 0 } };

/**
 * Mac の Tauri の中で動いているように見せる。page.goto の前に呼ぶ。
 *
 * ターミナルは Tauri の中でしか動かないので、Rust の代わりに、
 * 呼ばれたコマンドを覚え、イベントを送れるようにする。
 */
export async function fakeTauri(
  page: Page,
  { clipboard, diff = noDiff }: { clipboard?: string; diff?: unknown } = {},
): Promise<void> {
  await page.addInitScript(`(() => { const exports = {}; ${mocks}\nwindow.__tauriMocks = exports; })()`);
  await page.addInitScript(({ clipboard, diff }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    Object.defineProperty(navigator, "platform", { value: "MacIntel" });
    w.__TAURI__ = {};
    w.__tauriCalls = [];
    w.__tauriMocks.mockWindows("main");
    w.__tauriMocks.mockIPC(
      (cmd: string, args: unknown) => {
        w.__tauriCalls.push({ cmd, args });
        if (cmd === "write_terminal") return w.__writing;
        if (cmd === "write_to_claude_code") return w.__claudeCodeRunning ?? false;
        if (cmd === "write_commit_gate") return "/repo/.git/tasuki/review.json";
        if (cmd === "plugin:clipboard-manager|read_text") return clipboard;
        if (cmd === "get_diff") return diff;
        return cmd.startsWith("list_") ? [] : null;
      },
      { shouldMockEvents: true },
    );
  }, { clipboard, diff });
}

/** Rust から届くイベントを送る */
export async function emitFromRust(page: Page, event: string, payload?: unknown): Promise<void> {
  await page.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (args) => (window as any).__TAURI_INTERNALS__.invoke("plugin:event|emit", args),
    { event, payload },
  );
}

/** ターミナルで Claude Code が動いていることにする */
export async function startClaudeCode(page: Page): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.evaluate(() => ((window as any).__claudeCodeRunning = true));
}

/** これからのターミナルへの書き込みを、返した関数を呼ぶまで終わらせない */
export async function holdTerminalWrites(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    w.__writing = new Promise<void>((resolve) => (w.__finishWriting = resolve));
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return () => page.evaluate(() => (window as any).__finishWriting());
}

/** これまでに `cmd` が呼ばれたときの引数を、順に返す */
export async function callsTo<T>(page: Page, cmd: string): Promise<T[]> {
  return page.evaluate(
    (cmd) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__tauriCalls
        .filter((call: { cmd: string }) => call.cmd === cmd)
        .map((call: { args: unknown }) => call.args),
    cmd,
  );
}
