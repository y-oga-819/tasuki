import { test, waitForAppReady } from "../fixtures/setup";
test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "0";
    document.body.append(script);
    return new FontFace("Blocked", "url(https://fonts.example.com/a.woff2)").load().catch(() => {});
  });
  await page.getByText("2 blocked").click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/shots/open.png" });
});
