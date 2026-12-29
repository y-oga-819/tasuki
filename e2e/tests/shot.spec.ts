import { test, expect, waitForAppReady } from "../fixtures/setup";

for (const [name, mode, text] of [
  ["before", "empty", "No changed methods detected"],
  ["after", "dead", "Language server stopped"],
]) {
  test(`撮影: 言語サーバーが落ちたとき ${name}`, async ({ page }) => {
    await page.addInitScript((m) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__shot = m;
    }, mode);
    await page.setViewportSize({ width: 1440, height: 813 });
    await page.goto("/");
    await waitForAppReady(page);
    await page.getByRole("tab", { name: "Inspector" }).click();
    await expect(page.getByText(text)).toBeVisible();
    await page.waitForTimeout(1500);
    const b64 = (await page.screenshot()).toString("base64");
    for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT-${name}:${b64.slice(i, i + 4000)}`);
  });
}
