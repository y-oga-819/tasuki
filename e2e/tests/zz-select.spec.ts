import { test, expect, waitForAppReady } from "../fixtures/setup";
test("select on line numbers, then +", async ({ page }) => {
  test.setTimeout(30000);
  await page.goto("/"); await waitForAppReady(page);
  const file = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
  await page.waitForTimeout(3000);
  const num = file.locator("[data-column-number]");
  const a = (await num.nth(3).boundingBox())!, b = (await num.nth(6).boundingBox())!;
  await page.mouse.move(a.x + 8, a.y + 8); await page.mouse.down();
  await page.mouse.move(b.x + 8, b.y + 8, { steps: 5 }); await page.mouse.up();
  await file.locator("[data-utility-button]").click();
  await expect(page.getByPlaceholder("Write a review comment...")).toBeVisible();
  console.log("@@@ " + (await page.getByText(/^L\d+(-L\d+)?$/).allTextContents()).join(","));
  await expect(page.getByText(/^L\d+-L\d+$/)).toBeVisible();
});
