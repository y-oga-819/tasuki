import { test, waitForAppReady } from "../fixtures/setup";

test("Inspector", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  await page.locator('#panel-inspector [class*="sectionTitle"]').first().waitFor();
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/1_Inspector.png` });
});

test("直す前にない画面", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByTestId("try-shot").waitFor({ timeout: 5000 });
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/2_足した文字.png`, clip: { x: 0, y: 0, width: 700, height: 200 } });
});
