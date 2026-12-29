/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady } from "../fixtures/setup";
import type { Page } from "@playwright/test";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));
async function shot(page: Page, name: string) {
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:${name}:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
}
test.use({ viewport: { width: 1440, height: 900 } });

test("撮影: 全文のダイアログ", async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), real);
  await page.waitForTimeout(2500);
  await shot(page, "list");
  await page.getByRole("button", { name: "Full file" }).first().click();
  await page.waitForTimeout(1500);
  await shot(page, "dialog-open");
  await page.keyboard.press("n");
  await page.waitForTimeout(1500);
  await shot(page, "dialog-next");
  await page.keyboard.press("Escape");
  for (const name of ["Unified", "Wrap"]) await page.getByRole("button", { name, exact: true }).click();
  await page.getByRole("button", { name: "Full file" }).first().click();
  await page.keyboard.press("n");
  await page.waitForTimeout(1500);
  await shot(page, "dialog-unified");
  const b = await page.locator('[role="dialog"] [tabindex="-1"]').boundingBox();
  console.log("CHECK body", JSON.stringify(b), "errors", JSON.stringify(errors));
});
