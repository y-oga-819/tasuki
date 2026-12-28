import {
  test,
  expect,
  waitForAppReady,
  refreshWithEditedFile,
} from "../fixtures/setup";

test.describe("UX1: Diff Review", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("displays mock diff data on load", async ({ page }) => {
    const diffContainers = page.locator("[data-file-path]");
    await expect(diffContainers.first()).toBeVisible();
    expect(await diffContainers.count()).toBeGreaterThan(0);
  });

  test("shows changed files in sidebar", async ({ page }) => {
    const changedFiles = page.getByRole("tree", { name: "Changed files" });
    const fileItems = changedFiles.locator("li.file-item");
    await expect(fileItems.first()).toBeVisible();

    // Mock data has at least 4 files: modified, added, deleted, renamed
    const count = await fileItems.count();
    expect(count).toBeGreaterThanOrEqual(4);
  });

  test("clicking a file scrolls to its diff", async ({ page }) => {
    const changedFiles = page.getByRole("tree", { name: "Changed files" });
    const fileItem = changedFiles.locator("li.file-item:not(.tree-dir)").first();
    await fileItem.click();

    await expect(fileItem).toHaveClass(/selected/);

    const diffSection = page.locator("[data-file-path]").first();
    await expect(diffSection).toBeVisible();
  });

  test("split/unified toggle switches diff layout", async ({ page }) => {
    const unifiedBtn = page.locator('button.layout-btn[title="Unified view (stacked)"]');
    await unifiedBtn.click();
    await expect(unifiedBtn).toHaveClass(/active/);

    const splitBtn = page.locator('button.layout-btn[title="Split view (side-by-side)"]');
    await splitBtn.click();
    await expect(splitBtn).toHaveClass(/active/);
  });

  test("refreshing after a file changed shows the new content", async ({ page }) => {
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
});
