/* eslint-disable */
import { test, expect, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";

async function shot(page: Page, name: string) {
  const b64 = (await page.screenshot()).toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT-${name}:${b64.slice(i, i + 4000)}`);
}

test("撮影", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto("/");
  await waitForAppReady(page);
  const first = page.locator('[data-file-path="src/components/DiffViewer.tsx"]').first();
  await expect(first.locator('[style*="--diffs-token"]').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await shot(page, "context");
  await first.locator(".dv-file-header").click();
  await page.keyboard.press("Control+f");
  await page.getByRole("button", { name: "Skip collapsed" }).click();
  await page.getByPlaceholder("Search in diff...").fill("format");
  await page.waitForTimeout(2500);
  await shot(page, "skip");
});

test("1 万行のファイルを描く速さ", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("/");
  await waitForAppReady(page);
  const result = await page.evaluate(async () => {
    const lines = 10000;
    const old: string[] = [], now: string[] = [], hl: any[] = [];
    for (let i = 1; i <= lines; i++) {
      const line = `  const value${i} = compute("text ${i}"); // sample\n`;
      const next = i % 3 === 0 ? `  const value${i} = computeNext("text ${i}"); // sample\n` : line;
      old.push(line); now.push(next);
      if (next !== line) hl.push({ origin: "-", old_lineno: i, new_lineno: null, content: line }, { origin: "+", old_lineno: null, new_lineno: i, content: next });
      else hl.push({ origin: " ", old_lineno: i, new_lineno: i, content: line });
    }
    const fd = {
      file: { path: "src/gen/big.ts", old_path: null, status: "modified", additions: 3333, deletions: 3333, is_binary: false, is_generated: false },
      hunks: [{ header: `@@ -1,${lines} +1,${lines} @@`, old_start: 1, old_lines: lines, new_start: 1, new_lines: lines, lines: hl }],
      old_content: old.join(""), new_content: now.join(""),
    };
    const id = "/@id/@pierre/diffs";
    const lib = await import(id);
    const utils = "/src/utils/diff-utils.ts";
    const { toPierreDiff } = await import(utils);
    let t = performance.now();
    lib.parseDiffFromFile({ name: "a.ts", contents: fd.old_content }, { name: "a.ts", contents: fd.new_content });
    const before = performance.now() - t;
    t = performance.now();
    toPierreDiff(fd);
    const after = performance.now() - t;
    const long: number[] = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(Math.round(e.duration)))).observe({ entryTypes: ["longtask"] });
    t = performance.now();
    (window as any).__zustandStore.getState().setDiffResult({ files: [fd], stats: { files_changed: 1, additions: 1, deletions: 1 } });
    const count = () => document.querySelector("diffs-container")?.shadowRoot?.querySelectorAll("[data-line]").length ?? 0;
    let shown = 0;
    while (performance.now() - t < 60000) {
      await new Promise((r) => setTimeout(r, 50));
      if (!shown && document.querySelector('[data-file-path="src/gen/big.ts"]') && count() > 0) shown = performance.now() - t;
      if (shown && performance.now() - t > shown + 8000) break;
    }
    return { calcBeforeMs: before, calcAfterMs: after, shownMs: shown, rows: count(), long };
  });
  console.log("MEASURE", JSON.stringify(result));
});
