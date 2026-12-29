import { test, waitForAppReady } from "../fixtures/setup";

test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "shots/1_差分の画面.png" });
  await page.getByRole("button", { name: "Unified", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "shots/2_1列にまとめた画面.png" });
});
