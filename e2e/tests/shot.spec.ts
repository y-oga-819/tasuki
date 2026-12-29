import { test, expect, waitForAppReady } from "../fixtures/setup";

test("撮影: LSPサーバーが動かないとき", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  await expect(page.locator('[class*="methodName"]').first()).toBeVisible();
  for (const [name, error] of [
    ["stopped", "LSP error: rust-analyzer stopped. Press Retry to start it again. If it keeps stopping, run rust-analyzer in a terminal to see why"],
    ["notfound", "LSP error: rust-analyzer was not found. Install it, then press Retry"],
  ]) {
    await page.evaluate(async (e) => {
      const path = "/src/store/inspectorStore.ts";
      const { useInspectorStore } = await import(/* @vite-ignore */ path);
      useInspectorStore.setState({ methods: [], error: e });
    }, error);
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    await page.waitForTimeout(1000);
    const b64 = (await page.screenshot()).toString("base64");
    for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT-${name}:${b64.slice(i, i + 4000)}`);
  }
});
