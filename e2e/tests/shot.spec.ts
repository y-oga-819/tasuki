import { test, waitForAppReady } from "../fixtures/setup";
test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.waitForTimeout(2000);
  const dump = async (at: string) => console.log("BLOCKED", at, await page.evaluate(async () => {
    const path = "/src/store/blockedStore.ts";
    const { useBlockedStore } = await import(/* @vite-ignore */ path);
    return JSON.stringify(useBlockedStore.getState().blocked);
  }));
  await dump("起動後");
  await page.screenshot({ path: "/tmp/shots/start.png" });
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "0";
    document.body.append(script);
    return new FontFace("Blocked", "url(https://fonts.example.com/a.woff2)").load().catch(() => {});
  });
  await dump("入れたあと");
  await page.getByText(/\d+ blocked/).click({ timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/shots/open.png" });
  await page.getByRole("heading", { level: 3 }).filter({ hasText: "Design Docs" }).click();
  await page.locator("li.file-item").filter({ hasText: "0007_html-view-mode.html" }).click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "/tmp/shots/html.png" });
});
