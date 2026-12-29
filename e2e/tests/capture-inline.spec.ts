/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady, expandArrow, showEditedFile, shownLineNumbers } from "../fixtures/setup";
import type { Page } from "@playwright/test";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));

async function shot(page: Page, name: string) {
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:${name}:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
}
const sizes = (page: Page) =>
  page.locator("diffs-container").first().evaluate((el) => {
    const pre = el.shadowRoot!.querySelector("pre")!;
    return { box: el.getBoundingClientRect().height, pre: pre.getBoundingClientRect().height };
  });
const summary = async (page: Page) => {
  const n = await shownLineNumbers(page);
  const out: string[] = [];
  for (let i = 0, s = 0; i < n.length; i++) if (n[i + 1] !== n[i] + 1) { out.push(`${n[s]}-${n[i]}`); s = i + 1; }
  return out.join(",");
};
const current = (page: Page) => page.evaluate(() => [...((CSS as any).highlights.get("diff-search-current") ?? [])].join(""));

test.use({ viewport: { width: 1440, height: 900 } });

test("撮影: 帯を開く", async ({ page }) => {
  test.setTimeout(60000);
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), real);
  await page.waitForTimeout(2500);
  await shot(page, "closed");
  await expandArrow(page, 1, "up").first().click();
  await page.mouse.move(1200, 500);
  await page.waitForTimeout(1500);
  await shot(page, "opened");
});

test("確認: ほかの操作と組み合わせる", async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await waitForAppReady(page);
  await showEditedFile(page, [30, 80]);
  await page.waitForTimeout(1500);
  console.log("CHECK closed", await summary(page), JSON.stringify(await sizes(page)));
  await expandArrow(page, 1, "up").click();
  await page.waitForTimeout(700);
  console.log("CHECK opened", await summary(page), JSON.stringify(await sizes(page)));
  for (const name of ["Unified", "Wrap", "Expand", "Expand", "Scroll", "Split"]) {
    await page.locator(name === "Split" ? `button[title="Split view (side-by-side)"]` : "button").filter({ hasText: new RegExp(name === "Expand" ? "^(Expand|Collapse)$" : `^${name}$`) }).first().click();
    await page.waitForTimeout(700);
    console.log(`CHECK ${name}`, await summary(page), JSON.stringify(await sizes(page)));
  }
  await page.keyboard.press("Control+f");
  const input = page.getByPlaceholder("Search in diff...");
  await input.fill("value80 ");
  await page.waitForTimeout(1800);
  console.log("CHECK search80", JSON.stringify(await current(page)), await page.locator("[data-line]").filter({ hasText: "value80 " }).first().isVisible());
  await input.fill("value40 ");
  await page.waitForTimeout(700);
  console.log("CHECK search40 none=", await page.getByText("No results").isVisible());
  await input.press("Escape");
  const line = page.locator("code[data-additions] [data-line]").filter({ hasText: "value40 " });
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(0, 0);
    await line.hover();
    await page.waitForTimeout(200);
    if (await page.locator("[data-utility-button]").isVisible()) break;
  }
  await page.locator("[data-utility-button]").click();
  await page.waitForTimeout(500);
  console.log("CHECK form", await page.getByPlaceholder("Write a review comment...").isVisible(), await page.getByText("L40", { exact: true }).isVisible());
  await page.getByPlaceholder("Write a review comment...").fill("ここは？");
  await page.keyboard.press("Control+Enter");
  await page.waitForTimeout(500);
  console.log("CHECK snippet", await page.evaluate(() => JSON.stringify([...(window as any).__zustandStore.getState().threads.values()].flat().map((t: any) => t.root))));
  await shot(page, "comment");
  console.log("CHECK errors", JSON.stringify(errors));
});
