/* eslint-disable */
import { test, expect, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";

async function shot(page: Page, name: string) {
  const b64 = (await page.screenshot()).toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(`SHOT-${name}:${b64.slice(i, i + 4000)}`);
}
const load = (page: Page, files: number, lines: number) =>
  page.evaluate(({ files, lines }) => {
    const w = window as any;
    const make = (f: number) => {
      const old: string[] = [], now: string[] = [], hl: any[] = [];
      for (let i = 1; i <= lines; i++) {
        const line = `  const value${i} = compute(${f}, "text ${i}"); // sample\n`;
        const next = i % 3 === 0 ? `  const value${i} = computeNext(${f}, "text ${i}"); // sample\n` : line;
        old.push(line); now.push(next);
        if (next !== line) hl.push({ origin: "-", old_lineno: i, new_lineno: null, content: line }, { origin: "+", old_lineno: null, new_lineno: i, content: next });
        else hl.push({ origin: " ", old_lineno: i, new_lineno: i, content: line });
      }
      return {
        file: { path: `src/gen/file${f}.ts`, old_path: null, status: "modified", additions: 1, deletions: 1, is_binary: false, is_generated: false },
        hunks: [{ header: `@@ -1,${lines} +1,${lines} @@`, old_start: 1, old_lines: lines, new_start: 1, new_lines: lines, lines: hl }],
        old_content: old.join(""), new_content: now.join(""),
      };
    };
    const data = Array.from({ length: files }, (_, f) => make(f));
    w.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__long.push(Math.round(e.duration)))).observe({ entryTypes: ["longtask"] });
    return new Promise<number>((resolve) => setTimeout(() => {
      const t = performance.now();
      w.__zustandStore.getState().setDiffResult({ files: data, stats: { files_changed: files, additions: 1, deletions: 1 } });
      const id = setInterval(() => {
        const el = document.querySelector('[data-file-path="src/gen/file0.ts"] diffs-container');
        if (el?.shadowRoot?.querySelector('[data-line] [style*="--diffs-token"]') || performance.now() - t > 60000) { clearInterval(id); resolve(performance.now() - t); }
      }, 20);
    }, 100));
  }, { files, lines });

for (const [files, lines] of [[1, 10000], [100, 300]]) {
  test(`描く速さ ${files}x${lines}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await waitForAppReady(page);
    const coloredMs = Math.round(await load(page, files, lines));
    await page.waitForTimeout(3000);
    const stat = await page.evaluate(() => {
      let rows = 0; document.querySelectorAll("diffs-container").forEach((e) => (rows += e.shadowRoot?.querySelectorAll("[data-line]").length ?? 0));
      return { rows, long: (window as any).__long };
    });
    console.log("MEASURE", files, lines, JSON.stringify({ coloredMs, ...stat }));
    // スクロールの途中で空白が残らないか、最後の行まで届くか
    const last = await page.evaluate(async () => {
      const sc = document.querySelector('[data-file-path="src/gen/file0.ts"]')!.parentElement!.parentElement!.parentElement! as HTMLElement;
      const w = window as any; w.__long.length = 0;
      const heights: number[] = [];
      for (let i = 0; i < 40; i++) { sc.scrollTop += 900; heights.push(sc.scrollHeight); await new Promise((r) => setTimeout(r, 50)); }
      const long = [...w.__long];
      for (let i = 0; i < 20; i++) { sc.scrollTop = sc.scrollHeight; await new Promise((r) => setTimeout(r, 200)); }
      return { cls: sc.className, long, heights: [...new Set(heights)], top: sc.scrollTop, height: sc.scrollHeight, client: sc.clientHeight };
    });
    console.log("MEASURE scroll", files, lines, JSON.stringify(last));
    await shot(page, `end${files}`);
  });
}

test("見た目が変わらない", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.goto("/");
  await waitForAppReady(page);
  await page.waitForTimeout(2500);
  await shot(page, "mock");
  const h = await page.evaluate(() => [...document.querySelectorAll("diffs-container")].map((e) => [e.closest("[data-file-path]")!.getAttribute("data-file-path"), e.getBoundingClientRect().height, [...e.shadowRoot!.querySelectorAll("code")].map((c) => c.getBoundingClientRect().height)]));
  console.log("MEASURE heights", JSON.stringify(h));
  // ファイル一覧から選ぶと、そのファイルへ移動する
  await page.getByRole("tree", { name: "Changed files" }).locator("li.file-item", { hasText: "USAGE_EXAMPLES.md" }).last().click();
  await page.waitForTimeout(2500);
  await shot(page, "jump");
});
