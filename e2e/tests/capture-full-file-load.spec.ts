/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));
async function shot(page: Page, name: string) {
  await page.waitForTimeout(1500);
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:${name}:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
}
test.use({ viewport: { width: 1440, height: 900 } });

test("撮影: ダイアログの検索と、あとから読む全文", async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await waitForAppReady(page);
  await page.locator("li.file-item").filter({ hasText: "package-lock.json" }).click();
  await page.locator('[data-file-path="package-lock.json"]').first().getByRole("button", { name: "Full file" }).click();
  await shot(page, "generated");
  await page.keyboard.press("Escape");

  await page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), real);
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Full file" }).first().click();
  await page.keyboard.press("Control+f");
  await page.getByPlaceholder("Search in this file...").fill("rootMargin");
  await shot(page, "search");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await page.evaluate((d) => {
    const { new_content } = d.files[0];
    const file = { ...d.files[0].file, path: "src/components/DiffListPane.tsx", old_path: "src/components/DiffPane.tsx", status: "renamed", additions: 0, deletions: 0 };
    (window as any).__zustandStore.getState().setDiffResult({ files: [{ file, hunks: [], old_content: new_content, new_content }], stats: { files_changed: 1, additions: 0, deletions: 0 } });
  }, real);
  await page.getByRole("button", { name: "Full file" }).first().click();
  await shot(page, "renamed");
  console.log("CHECK errors", JSON.stringify(errors));
});
