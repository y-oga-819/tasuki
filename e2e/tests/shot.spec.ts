import { test, expect, waitForAppReady } from "../fixtures/setup";
const name = process.env.SHOT === "before" ? "1_直す前" : "2_直したあと";
test.setTimeout(60000);
test("Inspector", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  const panel = page.locator('[role="tabpanel"][id="panel-inspector"]');
  await expect(panel.locator('[class*="methodName"]').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await panel.locator('[class*="cardHeader"]').filter({ hasText: "handleCommentSubmit" }).evaluate((el) => el.parentElement!.scrollIntoView({ block: "start" }));
  await page.waitForTimeout(500);
  await panel.screenshot({ path: `/tmp/shots/285/${name}_Inspector.png` });
  await panel.locator('[class*="cardHeader"]').filter({ hasText: "formatLineRange()" }).locator("..").getByRole("button", { name: "DiffViewer()" }).click();
  await page.waitForTimeout(1500);
  await page.getByRole("dialog", { name: "Code preview" }).locator('[class*="container"]').screenshot({ path: `/tmp/shots/285/${name}_コードの小窓.png` });
});
test("html", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 600 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Docs" }).click();
  await page.getByRole("heading", { level: 3 }).filter({ hasText: "Design Docs" }).click();
  await page.locator("li.file-item").filter({ hasText: "0007_html-view-mode.html" }).click();
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setDocContent("<!doctype html><meta charset='utf-8'><h1>背景を書いていない文書</h1><p>文字の色も背景の色も、書いていません。</p><ul><li>項目 1</li><li>項目 2</li></ul>");
  });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `/tmp/shots/284/${name}.png` });
});
