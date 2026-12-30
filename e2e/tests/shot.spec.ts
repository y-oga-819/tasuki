import { test, waitForAppReady } from "../fixtures/setup";

test("Approve したが送れなかったとき", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Review" }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/1_Claude Codeが動いていないとき.png` });
});
