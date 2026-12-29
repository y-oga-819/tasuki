import { test, expect } from "../fixtures/setup";
import { callsTo, emitFromRust, fakeTauri } from "../fixtures/fake-tauri";

test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 420 });
  await fakeTauri(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "Viewer" }).click();
  await expect.poll(async () => (await callsTo(page, "spawn_terminal")).length).toBe(1);
  await emitFromRust(page, "pty-data", "\x1b[32m~/work/tasuki\x1b[0m $ git status\r\nOn branch main\r\nnothing to commit, working tree clean\r\n\x1b[32m~/work/tasuki\x1b[0m $ exit\r\n");
  await emitFromRust(page, "pty-exit");
  await page.waitForTimeout(500);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await callsTo(page, "spawn_terminal")).length).toBe(2);
  await emitFromRust(page, "pty-data", "\x1b[32m~/work/tasuki\x1b[0m $ ");
  await page.waitForTimeout(800);
  const png = (await page.screenshot()).toString("base64");
  for (const [i, part] of (png.match(/.{1,4000}/g) ?? []).entries()) console.log(`SHOT:${i}:${part}`);
});
