import { test, expect, waitForAppReady } from "../fixtures/setup";

test("撮影: 消した行へのコメント", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 813 });
  await page.goto("/");
  await waitForAppReady(page);
  const file = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
  const number = file.locator("[data-deletions] [data-column-number='12']").first();
  await expect(number).toBeVisible();
  await page.waitForTimeout(1500);
  const shot = async (name: string) => {
    const b64 = (await page.screenshot()).toString("base64");
    for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT-${name}:${b64.slice(i, i + 4000)}`);
  };
  const write = async (body: string) => {
    await page.keyboard.press("c");
    await page.getByPlaceholder("Write a review comment...").fill(body);
    await page.keyboard.press("Control+Enter");
    await expect(page.getByPlaceholder("Write a review comment...")).toBeHidden();
    await page.waitForTimeout(500);
  };
  await number.click();
  await write("この関数は消して大丈夫？");
  await shot("after");

  // 消した行から足した行まで
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setThreads([]);
  });
  await page.getByRole("button", { name: "Unified" }).click();
  await page.waitForTimeout(1500);
  await file.locator("[data-line-type='change-deletion'][data-column-number='12']").first().click();
  await file.locator("[data-line-type='change-addition'][data-column-number='14']").first().click({ modifiers: ["Shift"] });
  await write("名前を変えた理由は？");
  await shot("mixed");
});
