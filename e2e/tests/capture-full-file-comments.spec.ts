/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady, addCommentViaStore, openCommentForm } from "../fixtures/setup";
import type { Page } from "@playwright/test";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));
const path = "src/components/DiffPane.tsx";
async function shot(page: Page, name: string) {
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:${name}:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
}
test.use({ viewport: { width: 1440, height: 900 } });

test("撮影: ダイアログの中のコメント", async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), real);
  await page.waitForTimeout(2000);
  await page.getByRole("button", { name: "Full file" }).first().click();
  await addCommentViaStore(page, { filePath: path, lineStart: 14, lineEnd: 14, body: "この高さは、折り返しのときも合っている？", codeSnippet: "function estimateHeight(fileDiff: FileDiff): number {" });
  await openCommentForm(page, path, 24);
  await page.getByPlaceholder("Write a review comment...").fill("600px にした理由も書いておきたい");
  await page.waitForTimeout(1500);
  await shot(page, "in-dialog");
  await page.getByPlaceholder("Write a review comment...").press("Escape");
  await page.keyboard.press("Escape");
  await addCommentViaStore(page, { filePath: path, lineStart: 205, lineEnd: 205, body: "離れた行のコメント" });
  await page.waitForTimeout(1500);
  await shot(page, "list-after");
  console.log("CHECK errors", JSON.stringify(errors));
});
