import type { Page } from "@playwright/test";
import { test, expect } from "../fixtures/setup";
import { fakeTauri, realDiff } from "../fixtures/fake-tauri";

const MARKS: Record<string, string> = { "change-addition": "+", "change-deletion": "-" };

/** 画面に出ているファイルの差分を、`git diff` と同じ書き方で上から順に返す */
const shownDiff = (page: Page, filePath: string) =>
  page
    .locator(`[data-file-path="${filePath}"] code [data-line]`)
    .evaluateAll(
      (rows, marks) =>
        rows.map((row) => {
          const mark = marks[row.getAttribute("data-line-type") ?? ""] ?? " ";
          return `${mark}${row.textContent?.trimEnd()}`;
        }),
      MARKS,
    );

test.describe("UX1: Rust が作った本物の差分", () => {
  test("どの行も、git の差分と同じ中身で出る", async ({ page }) => {
    await fakeTauri(page, { diff: realDiff });
    await page.goto("/");
    await page.getByTitle("Unified view (stacked)").click();

    // 期待する中身は、real-diff.json からではなく、git diff の出力から書いた
    await expect.poll(() => shownDiff(page, "src/values.ts")).toEqual([
      " const value1 = 1;",
      " const value2 = 2;",
      "-const value3 = 3;",
      "+const value3 = 300;",
      "+const added = 1;",
      " const value4 = 4;",
      " const value5 = 5;",
      " const value6 = 6;",
      " const value14 = 14;",
      " const value15 = 15;",
      " const value16 = 16;",
      "-const value17 = 17;",
      " const value18 = 18;",
      " const value19 = 19;",
      " const value20 = 20;",
    ]);
    await expect.poll(() => shownDiff(page, "src/new.ts")).toEqual(["+// 新しいファイル", "+export {};"]);
    await expect.poll(() => shownDiff(page, "hello.txt")).toEqual(["-hello world"]);
  });
});
