import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/setup";
import { callsTo, emitFromRust, fakeTauri } from "../fixtures/fake-tauri";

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
