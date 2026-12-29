import {
  test,
  expect,
  waitForAppReady,
  refreshWithEditedFile,
} from "../fixtures/setup";
import type { Page } from "@playwright/test";

/** 検索で今いる所として、色が付いている文字 */
const currentMatchText = (page: Page) =>
  page.evaluate(() => [...(CSS.highlights.get("diff-search-current") ?? [])].join(""));

test.describe("UX1: 差分レビュー", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("起動すると、モックの差分が表示される", async ({ page }) => {
    const diffContainers = page.locator("[data-file-path]");
    await expect(diffContainers.first()).toBeVisible();
    expect(await diffContainers.count()).toBeGreaterThan(0);
  });

  test("サイドバーに、変更したファイルが並ぶ", async ({ page }) => {
    const changedFiles = page.getByRole("tree", { name: "Changed files" });
    const fileItems = changedFiles.locator("li.file-item");
    await expect(fileItems.first()).toBeVisible();

    // モックには、変更、追加、削除、名前の変更の 4 種類以上のファイルがある
    const count = await fileItems.count();
    expect(count).toBeGreaterThanOrEqual(4);
  });

  test("ファイルをクリックすると、選択されて差分が表示される", async ({ page }) => {
    const changedFiles = page.getByRole("tree", { name: "Changed files" });
    const fileItem = changedFiles.locator("li.file-item:not(.tree-dir)").first();
    await fileItem.click();

    await expect(fileItem).toHaveClass(/selected/);

    const diffSection = page.locator("[data-file-path]").first();
    await expect(diffSection).toBeVisible();
  });

  test("Split / Unified のボタンで、差分の並べ方が切り替わる", async ({ page }) => {
    const unifiedBtn = page.locator('button.layout-btn[title="Unified view (stacked)"]');
    await unifiedBtn.click();
    await expect(unifiedBtn).toHaveClass(/active/);

    const splitBtn = page.locator('button.layout-btn[title="Split view (side-by-side)"]');
    await splitBtn.click();
    await expect(splitBtn).toHaveClass(/active/);
  });

  test("ファイルが変わったあとに更新すると、新しい中身が表示される", async ({ page }) => {
    const filePath = "src/components/DiffViewer.tsx";
    const diff = page.locator(`[data-file-path="${filePath}"]`);

    // 描いた結果が使い回されるのは、色付けが終わったあとなので、色が付くまで待つ
    await expect(
      diff.locator('[style*="--diffs-token"]', { hasText: "handleLineSelect" }).first(),
    ).toBeVisible();

    await refreshWithEditedFile(page, {
      filePath,
      from: "handleLineSelect",
      to: "handleLinePick",
    });

    await expect(
      diff.locator('[style*="--diffs-token"]', { hasText: "handleLinePick" }).first(),
    ).toBeVisible();
    await expect(diff.getByText("handleLineSelect")).toHaveCount(0);
  });

  test("検索は、まだ描いていないファイルと、色分けをまたぐ文字も見つける", async ({ page }) => {
    // 下のほうのファイルは、近くまでスクロールするまで描かれない
    const docs = page.locator('[data-file-path="docs/USAGE_EXAMPLES.md"]').first();
    await expect(docs.locator("[data-line]")).toHaveCount(0);

    await page.keyboard.press("Control+f");
    const input = page.getByPlaceholder("Search in diff...");
    await input.fill("cd your-project");
    await expect(page.getByText("1/1", { exact: true })).toBeVisible();
    await expect(docs.getByText("cd your-project")).toBeInViewport();
    // 色分けで行が作り直されたあとも、見つけた文字に色が付いている
    await expect(docs.locator('[style*="--diffs-token"]').first()).toBeVisible();
    for (const wait of [0, 500, 1500]) {
      await page.waitForTimeout(wait);
      console.log("MATCH", wait, JSON.stringify(await currentMatchText(page)), await page.evaluate(() => CSS.highlights.get("diff-search")?.size));
    }
    const shot = (await page.screenshot()).toString("base64");
    for (let i = 0; i < shot.length; i += 4000) console.log(`SHOT:${shot.slice(i, i + 4000)}`);
    await expect.poll(() => currentMatchText(page)).toBe("cd your-project");

    // "import" と "React" は、別々の色で描かれる
    await input.fill("import React");
    await expect(page.getByText(/^1\/\d+$/)).toBeVisible();
    await expect.poll(() => currentMatchText(page)).toBe("import React");

    await input.fill("no such text");
    await expect(page.getByText("No results")).toBeVisible();
  });
});
