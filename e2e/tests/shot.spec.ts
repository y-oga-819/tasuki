import { test, waitForAppReady } from "../fixtures/setup";
test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  await page.waitForTimeout(1500);
  const set = (state: object) => page.evaluate(async (s) => {
    const path = "/src/store/inspectorStore.ts";
    const { useInspectorStore } = await import(/* @vite-ignore */ path);
    useInspectorStore.setState(s);
  }, state);
  await set({ analyzing: true, progress: { done: 0, total: 0 }, methods: [] });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/shots/loading.png" });
  await set({ analyzing: false, error: "LSP error: rust-analyzer is still loading the project. Press Retry to check again" });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "/tmp/shots/timeout.png" });
});
