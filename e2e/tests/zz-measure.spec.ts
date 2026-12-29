import { test, expect, waitForAppReady } from "../fixtures/setup";

test.describe.configure({ mode: "serial" });

for (const [files, lines] of [[100, 300], [300, 300], [3, 10000]]) {
  test(`検索の速さ: ${files} ファイル x ${lines} 行`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("/");
    await waitForAppReady(page);
    await page.evaluate(({ files, lines }) => {
      const w = window as any;
      const make = (f: number) => {
        const old: string[] = []; const now: string[] = []; const hl: any[] = [];
        for (let i = 1; i <= lines; i++) {
          const line = `  const value${i} = compute(${f}, "text ${i}"); // sample`;
          old.push(line);
          const changed = i % 3 === 0;
          const next = changed ? `  const value${i} = computeNext(${f}, "text ${i}"); // sample` : line;
          now.push(next);
          if (changed) {
            hl.push({ origin: "-", old_lineno: i, new_lineno: null, content: line });
            hl.push({ origin: "+", old_lineno: null, new_lineno: i, content: next });
          } else hl.push({ origin: " ", old_lineno: i, new_lineno: i, content: line });
        }
        if (f === files - 1) now[2] = "  const onlyInLastFile = 1;";
        return {
          file: { path: `src/gen/file${f}.ts`, old_path: null, status: "modified", additions: lines / 3, deletions: lines / 3, is_binary: false, is_generated: false },
          hunks: [{ header: "@@", old_start: 1, old_lines: lines, new_start: 1, new_lines: lines, lines: hl }],
          old_content: old.join("\n") + "\n", new_content: now.join("\n") + "\n",
        };
      };
      w.__long = [];
      new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__long.push([e.startTime, e.duration]))).observe({ entryTypes: ["longtask"] });
      const s = w.__zustandStore.getState();
      s.setDiffResult({ files: Array.from({ length: files }, (_, f) => make(f)), stats: { files_changed: files, additions: 1, deletions: 1 } });
    }, { files, lines });
    await page.waitForTimeout(4000);
    await page.keyboard.press("Control+f");
    const input = page.getByPlaceholder("Search in diff...");
    await expect(input).toBeVisible();

    for (const query of ["onlyInLastFile", "computeNext"]) {
      const result = await input.evaluate(async (el: HTMLInputElement, q) => {
        const w = window as any;
        w.__long.length = 0;
        const t0 = performance.now();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, q);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const read = () => el.parentElement!.querySelector("span")?.textContent ?? "";
        let last = ""; let first = 0; let changedAt = t0;
        while (performance.now() - changedAt < 4000 && performance.now() - t0 < 50000) {
          await new Promise((r) => setTimeout(r, 50));
          const now = read();
          if (now !== last) { last = now; changedAt = performance.now(); if (!first && /\d/.test(now)) first = changedAt - t0; }
        }
        const long = w.__long.map((e: number[]) => e[1]);
        return { q, count: last, firstMs: Math.round(first), settledMs: Math.round(changedAt - t0), blockedMs: Math.round(long.reduce((a: number, b: number) => a + b, 0)), longestMs: Math.round(Math.max(0, ...long)) };
      }, query);
      const nodes = await page.evaluate(() => { let n = 0; document.querySelectorAll("diffs-container").forEach((e) => (n += e.shadowRoot?.querySelectorAll("[data-line]").length ?? 0)); return n; });
      console.log("MEASURE", files, lines, JSON.stringify({ ...result, nodes }));
    }
    const scan = await page.evaluate(() => {
      const fs = (window as any).__zustandStore.getState().diffResult.files; const t = performance.now(); let n = 0;
      for (const f of fs) for (const h of f.hunks) for (const l of h.lines) if (l.content.toLowerCase().includes("computenext")) n++;
      return { n, ms: performance.now() - t };
    });
    console.log("MEASURE scan", files, lines, JSON.stringify(scan));
  });
}
