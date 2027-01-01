import { test, waitForAppReady } from "../fixtures/setup";

test("差分", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/1_差分の画面.png` });
});

test("Inspector", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  await page.screenshot({ path: `${process.env.SHOTS_DIR}/2_Inspector.png` });
});
