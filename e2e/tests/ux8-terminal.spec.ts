import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/setup";
import { callsTo, emitFromRust, fakeTauri, holdTerminalWrites, startClaudeCode } from "../fixtures/fake-tauri";

/** シェルに送った文字を、順に返す */
const sent = async (page: Page) =>
  (await callsTo<{ data: string }>(page, "write_terminal")).map(({ data }) => data);

/** ターミナルを開き、シェルが起動するまで待つ */
async function openTerminal(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("tab", { name: "Viewer" }).click();
  await expect.poll(async () => (await callsTo(page, "spawn_terminal")).length).toBe(1);
}

/** シェルの出力を送り、ターミナルが読み終わるまで待つ */
async function output(page: Page, data: string): Promise<void> {
  // 最後に「動いているか」を聞く。返事の \x1b[0n が来れば、そこまで読み終わっている
  await emitFromRust(page, "pty-data", `${data}\x1b[5n`);
  await expect.poll(() => sent(page)).toContain("\x1b[0n");
}

test.describe("UX8: ターミナル", () => {
  test("複数行を貼ると、貼り付けの印を付けてひとまとまりで送る", async ({ page }) => {
    await fakeTauri(page, { clipboard: "echo 1\necho 2\n" });
    await openTerminal(page);
    await output(page, "\x1b[?2004h"); // シェルが、貼り付けの印を受け取れると伝える

    await page.keyboard.press("Meta+v");

    await expect.poll(() => sent(page)).toContain("\x1b[200~echo 1\recho 2\r\x1b[201~");
  });

  test("貼り付けの印を受け取れない相手には、印を付けずに送る", async ({ page }) => {
    await fakeTauri(page, { clipboard: "echo 1\necho 2" });
    await openTerminal(page);
    await output(page, "$ ");

    await page.keyboard.press("Meta+v");

    await expect.poll(() => sent(page)).toContain("echo 1\recho 2");
  });

  test("速く続けて打っても、前の入力を書き終えてから次を送る", async ({ page }) => {
    await fakeTauri(page);
    await openTerminal(page);
    await output(page, "$ ");
    const before = (await sent(page)).length;
    const typed = async () => (await sent(page)).slice(before);

    // Rust は呼び出しを並べて動かすので、書き終わる前に次を送ると、順番が入れ替わる
    const finishWriting = await holdTerminalWrites(page);
    await page.keyboard.type("abc");
    await expect.poll(typed).toEqual(["a"]);

    await finishWriting();
    await expect.poll(typed).toEqual(["a", "bc"]);
  });

  test("シェルが終わっても、Enter で新しいシェルを始められる", async ({ page }) => {
    await fakeTauri(page);
    await openTerminal(page);
    await output(page, "$ exit\r\n");

    await emitFromRust(page, "pty-exit");
    await expect.poll(async () => (await callsTo(page, "kill_terminal")).length).toBe(1);
    const before = (await sent(page)).length;

    // Enter のほかのキーでは始まらず、終わったシェルにも送らない
    await page.keyboard.press("a");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await callsTo(page, "spawn_terminal")).length).toBe(2);
    expect(await sent(page)).toHaveLength(before);

    // 新しいシェルには、打った文字が届く
    await page.keyboard.press("b");
    await expect.poll(() => sent(page)).toContain("b");
  });
});

test.describe("UX8: 判定を、ターミナルの Claude Code に送る", () => {
  const MESSAGE = "approveです。コミットしてください。";
  const PASTED = `\x1b[200~${MESSAGE}\x1b[201~`;

  /** Claude Code に送った文字を、順に返す */
  const sentToClaudeCode = async (page: Page) =>
    (await callsTo<{ data: string }>(page, "write_to_claude_code")).map(({ data }) => data);

  /** Claude Code の入力欄に text が入った画面にする */
  const showInput = (page: Page, text: string) => emitFromRust(page, "pty-data", `\x1b[2J\x1b[H❯ ${text}`);

  test.beforeEach(async ({ page }) => {
    await fakeTauri(page);
    await page.goto("/");
    await page.getByRole("tab", { name: "Terminal" }).click();
    await expect.poll(async () => (await callsTo(page, "spawn_terminal")).length).toBe(1);
    await page.getByRole("tab", { name: "Review" }).click();
  });

  test("承認すると、文と Enter を送り、Terminal を開く", async ({ page }) => {
    await startClaudeCode(page);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => sentToClaudeCode(page)).toEqual([PASTED]);

    await showInput(page, MESSAGE);
    await expect(page.getByRole("tab", { name: "Terminal" })).toHaveAttribute("aria-selected", "true");
    expect(await sentToClaudeCode(page)).toEqual([PASTED, "\r"]);
  });

  test("Claude Code が動いていなければ知らせ、動かしたあとに送り直せる", async ({ page }) => {
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByRole("alert")).toContainText("Start Claude Code in Terminal");

    await startClaudeCode(page);
    await page.getByRole("button", { name: "Send again" }).click();
    await expect.poll(() => sentToClaudeCode(page)).toEqual([PASTED, PASTED]);
    await showInput(page, MESSAGE);
    await expect(page.getByRole("tab", { name: "Terminal" })).toHaveAttribute("aria-selected", "true");

    await page.getByRole("tab", { name: "Review" }).click();
    await expect(page.getByText("Gate: Approved")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("書きかけの文があれば、Enter を押さずに知らせる", async ({ page }) => {
    await startClaudeCode(page);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    await expect.poll(() => sentToClaudeCode(page)).toEqual([PASTED]);
    await showInput(page, `あと、${MESSAGE}`);

    await expect(page.getByRole("alert")).toContainText("Claude Code has other input open");
    expect(await sentToClaudeCode(page)).toEqual([PASTED]);
    await page.getByRole("button", { name: "Open Terminal" }).click();
    await expect(page.getByRole("tab", { name: "Terminal" })).toHaveAttribute("aria-selected", "true");
  });
});
