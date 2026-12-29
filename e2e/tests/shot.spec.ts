import { test, waitForAppReady } from "../fixtures/setup";

test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "shots/1枚目の写真.png" });
});
