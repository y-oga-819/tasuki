/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from "node:fs";
import { test, waitForAppReady, openCommentForm, submitCommentForm } from "../fixtures/setup";

const real = JSON.parse(readFileSync(new URL("../fixtures/real-diff.json", import.meta.url), "utf8"));
const path = "src/components/DiffPane.tsx";
test.use({ viewport: { width: 1440, height: 900 } });

test("撮影: コメントの引用の色", async ({ page }) => {
  test.setTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto("/");
  await waitForAppReady(page);
  await page.evaluate((d) => (window as any).__zustandStore.getState().setDiffResult(d), real);
  await page.waitForTimeout(1500);
  await openCommentForm(page, path, 89);
  await submitCommentForm(page, "ここは関数に分けたほうが読みやすい？");
  await openCommentForm(page, path, 81);
  await submitCommentForm(page, "この値は使っている？");
  await page.getByRole("tab", { name: "Review" }).click();
  await page.locator('[class*="commentSnippet"]').first().evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(1500);
  const b = (await page.screenshot()).toString("base64");
  for (let i = 0; i * 4000 < b.length; i++) console.log(`SHOT:snippet:${i}:${b.slice(i * 4000, (i + 1) * 4000)}`);
  console.log("CHECK errors", JSON.stringify(errors));
});
