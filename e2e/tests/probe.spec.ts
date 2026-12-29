import { test, expect, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";
const file = (page: Page) => page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
const lines = (page: Page) => file(page).locator("[data-line]");
const add = (page: Page) => file(page).locator("[data-utility-button]");
const colored = (page: Page) => lines(page).locator('span[style*="--diffs-token"]').first();

test("A: 色付けを止めてボタンを出し、色付けを進めると、ボタンはどうなるか", async ({ page }) => {
  test.setTimeout(30000);
  await page.addInitScript(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any; w.__held = []; w.__hold = false; w.__count = 0;
    const Original = window.Worker;
    w.Worker = class extends Original {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      addEventListener(type: string, listener: any, options?: any) {
        if (type !== "message") return super.addEventListener(type, listener, options);
        super.addEventListener(type, (e: MessageEvent) => {
          w.__count++;
          // 準備の返事は通し、色付けの結果だけを止める
          if (e.data?.requestType === "initialize" || /init/i.test(String(e.data?.requestType ?? e.data?.type))) return listener(e);
          w.__log = (w.__log ?? []).concat(JSON.stringify({ t: e.data?.type, r: e.data?.requestType, id: e.data?.id }).slice(0, 120));
          if (w.__hold) w.__held.push(() => listener(e)); else listener(e);
        }, options);
      }
    };
    w.__hold = true;
  });
  await page.goto("/"); await waitForAppReady(page);
  await expect(lines(page).first()).toBeVisible();
  console.log("PROBE A colored before release:", await colored(page).count());
  await expect(async () => { await page.mouse.move(0, 0); await lines(page).first().hover({ timeout: 1000 }); await expect(add(page)).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 8000 });
  const button = await add(page).elementHandle(); const row = await lines(page).first().elementHandle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  console.log("PROBE A messages", await page.evaluate(() => { const w = window as any; return JSON.stringify({ count: w.__count, held: w.__held.length, log: w.__log }); }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await page.evaluate(() => { const w = window as any; w.__hold = false; w.__held.forEach((f: () => void) => f()); });
  await expect(colored(page)).toBeAttached();
  await page.waitForTimeout(300);
  console.log("PROBE A after color: button connected", await button!.evaluate((e) => e.isConnected), "row connected", await row!.evaluate((e) => e.isConnected), "visible", await add(page).isVisible());
});

for (let i = 0; i < 5; i++) test(`B${i}: 開いてから、行がいつ作り直されるか`, async ({ page }) => {
  test.setTimeout(30000);
  await page.goto("/");
  const log = await page.evaluate(() => new Promise<string[]>((resolve) => {
    const start = performance.now(); const out: string[] = []; let last: Element | null = null; let color = false; let lastButton = false;
    const tick = () => {
      const c = document.querySelector('[data-file-path="src/components/DiffViewer.tsx"] diffs-container');
      const row = c?.shadowRoot?.querySelector("[data-line]") ?? null;
      const t = `${Math.round(performance.now() - start)}ms`;
      if (row !== last) { out.push(`${t} row ${last ? "replaced" : "created"}`); last = row; }
      const now = !!row && !!c?.shadowRoot?.querySelector('[data-line] span[style*="--diffs-token"]');
      if (now !== color) { out.push(`${t} color ${now}`); color = now; }
      const b = !!c?.shadowRoot?.querySelector("[data-utility-button]"); if (b !== lastButton) { out.push(`${t} button ${b}`); lastButton = b; }
      if (performance.now() - start < 4000) requestAnimationFrame(tick); else resolve(out);
    };
    tick();
  }));
  console.log("PROBE B", log.join(" | "));
});
