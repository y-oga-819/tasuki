/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));
const lock = readFileSync(new URL("../../package-lock.json", import.meta.url), "utf8");

async function shot(page: Page, name: string) {
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:${name}:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
}
const setDiff = (page: Page, diff: unknown) =>
  page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), diff);
const open = (page: Page, path: string | null, style = "split") =>
  page.evaluate(([p, s]) => (window as any).__openFile(p, s), [path, style] as const);

test.use({ viewport: { width: 1440, height: 900 } });

/** 3 か所だけ変わったファイルの差分を作る */
function edited(path: string, text: string) {
  const old = text.split("\n");
  const hunks = [0.1, 0.5, 0.9].map((r) => Math.floor(old.length * r)).filter((at, i, a) => a.indexOf(at) === i).map((at) => {
    const s = Math.max(0, at - 3), e = Math.min(old.length, at + 4), lines: any[] = [];
    for (let i = s; i < e; i++) {
      if (i === at) {
        lines.push({ origin: "-", old_lineno: i + 1, new_lineno: null, content: old[i] });
        lines.push({ origin: "+", old_lineno: null, new_lineno: i + 1, content: `${old[i]} /*x*/` });
      } else lines.push({ origin: " ", old_lineno: i + 1, new_lineno: i + 1, content: old[i] });
    }
    return { at, h: { header: `@@ -${s + 1},${e - s} +${s + 1},${e - s} @@`, old_start: s + 1, old_lines: e - s, new_start: s + 1, new_lines: e - s, lines } };
  });
  const next = [...old];
  for (const { at } of hunks) next[at] += " /*x*/";
  return {
    file: { path, old_path: null, status: "modified", additions: hunks.length, deletions: hunks.length, is_binary: false, is_generated: false },
    hunks: hunks.map((x) => x.h), old_content: text, new_content: next.join("\n"),
  };
}
const one = (f: unknown) => ({ files: [f], stats: { files_changed: 1, additions: 3, deletions: 3 } });
const ts = (n: number) => Array.from({ length: n }, (_, i) => `export const value${i} = compute(${i}, "item-${i}"); // n`).join("\n");

async function measure(page: Page, name: string, f: any) {
  await setDiff(page, one(f));
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async (path) => {
    const long: number[] = [];
    const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
    po.observe({ entryTypes: ["longtask"] });
    const root = () => document.querySelector("[data-spike-scroll] diffs-container")?.shadowRoot;
    const until = async (fn: () => unknown, ms: number) => {
      const t = performance.now();
      while (performance.now() - t < ms) { if (fn()) return true; await new Promise((x) => requestAnimationFrame(x)); }
      return false;
    };
    const t0 = performance.now();
    (window as any).__openFile(path, "split");
    const visible = () => {
      const box = document.querySelector("[data-spike-scroll]")?.getBoundingClientRect();
      const el = root()?.querySelector('[data-line-type="change-addition"][data-line]');
      if (!box || !el) return false;
      const b = el.getBoundingClientRect();
      return b.top >= box.top && b.bottom <= box.bottom;
    };
    const ok = await until(visible, 20000);
    const tShown = performance.now() - t0;
    const colored = await until(() => root()?.querySelector('[data-line] span[style*="--diffs-token"], [data-line] span[style*="color"], [data-line] span[style*="--"]'), 15000);
    const tColor = performance.now() - t0;
    const sc = document.querySelector("[data-spike-scroll]") as HTMLElement;
    const tj = performance.now();
    sc.scrollTop = sc.scrollHeight * 0.7;
    await new Promise((x) => requestAnimationFrame(() => requestAnimationFrame(x)));
    const jump = performance.now() - tj;
    po.disconnect();
    return { ok, tShown: Math.round(tShown), colored, tColor: Math.round(tColor), parse: Math.round((window as any).__parseMs), jump: Math.round(jump),
      longest: Math.round(Math.max(0, ...long)), rows: root()?.querySelectorAll("[data-line]").length, heapMB: Math.round((performance as any).memory.usedJSHeapSize / 1e6) };
  }, f.file.path);
  const json = await page.evaluate((c) => { const t = performance.now(); JSON.parse(JSON.stringify(c)); return Math.round(performance.now() - t); }, [f.old_content, f.new_content]);
  console.log(`MEASURE ${name} lines=${f.new_content?.split("\n").length} KB=${Math.round((f.new_content?.length ?? 0) / 1000)} ${JSON.stringify(r)} json=${json}`);
}

test("撮影: ファイルの窓", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/");
  await waitForAppReady(page);
  await setDiff(page, real);
  await page.waitForTimeout(2500);
  await shot(page, "now");
  const scroller = page.locator('[data-file-path="src/components/DiffPane.tsx"]').first().locator("xpath=../../..");
  await scroller.evaluate((el) => { el.scrollTop = 700; });
  await page.waitForTimeout(500);
  const before = await scroller.evaluate((el) => [el.className, el.scrollTop, el.scrollHeight]);
  await open(page, "src/components/DiffPane.tsx");
  await page.waitForTimeout(2000);
  await shot(page, "dialog");
  await page.getByRole("button", { name: "Next change" }).click();
  await page.waitForTimeout(1200);
  await shot(page, "dialognext");
  await open(page, null);
  await page.waitForTimeout(500);
  console.log(`MEASURE scroll before=${before} after=${await scroller.evaluate((el) => el.scrollTop)}`);
  await open(page, "src/components/DiffPane.tsx", "unified");
  await page.waitForTimeout(2000);
  await shot(page, "dialogunified");
  await open(page, null);
  await page.getByRole("button", { name: "Expand", exact: true }).click();
  await page.waitForTimeout(2000);
  console.log(`MEASURE expandHeight=${await scroller.evaluate((el) => el.scrollHeight)}`);
});

test("撮影: その場で少し開く", async ({ page }) => {
  test.setTimeout(60000);
  await page.goto("/?inline");
  await waitForAppReady(page);
  await setDiff(page, real);
  await page.waitForTimeout(2500);
  await shot(page, "inline0");
  const c = page.locator('[data-file-path="src/components/DiffPane.tsx"] diffs-container').first();
  const buttons = c.locator("[data-expand-button]");
  console.log(`MEASURE inline buttons=${await buttons.count()} rows=${await c.locator("[data-line]").count()} html=${(await c.locator("[data-separator]").nth(1).evaluate((e) => e.outerHTML)).slice(0, 1500)}`);
  await buttons.nth(0).click();
  await page.waitForTimeout(1000);
  console.log(`MEASURE inline after rows=${await c.locator("[data-line]").count()}`);
  await shot(page, "inline1");
});

test("計測: 大きさ", async ({ page }) => {
  test.setTimeout(300000);
  await page.goto("/");
  await waitForAppReady(page);
  await measure(page, "warm", edited("src/w.ts", ts(300)));
  await open(page, null);
  for (const n of [2000, 20000, 50000, 100000, 200000]) {
    await measure(page, `ts${n}`, edited(`src/a${n}.ts`, ts(n)));
    await open(page, null);
  }
  await measure(page, "package-lock", edited("package-lock.json", lock));
  await shot(page, "lock");
  await open(page, null);
  const min = `var a=${JSON.stringify("x".repeat(100))};`.repeat(5000);
  await measure(page, "min1line", edited("dist/app.min.js", `/* a */\n${min}\n/* b */`));
  await shot(page, "min");
});

test("計測: ほかの種類", async ({ page }) => {
  test.setTimeout(60000);
  await page.goto("/");
  await waitForAppReady(page);
  const text = real.files[0].new_content;
  const rename = { file: { path: "src/b.tsx", old_path: "src/a.tsx", status: "renamed", additions: 0, deletions: 0, is_binary: false, is_generated: false }, hunks: [], old_content: text, new_content: text };
  await setDiff(page, one(rename));
  await page.waitForTimeout(1000);
  const main = await page.evaluate(() => document.querySelector("diffs-container")?.shadowRoot?.querySelectorAll("[data-line]").length);
  await open(page, "src/b.tsx");
  await page.waitForTimeout(1500);
  const n = await page.evaluate(() => document.querySelector("[data-spike-scroll] diffs-container")?.shadowRoot?.querySelectorAll("[data-line]").length);
  console.log(`MEASURE rename main=${main} dialog=${n}`);
  await shot(page, "rename");
});
