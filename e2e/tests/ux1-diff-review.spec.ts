import {
  test,
  expect,
  waitForAppReady,
  refreshWithEditedFile,
} from "../fixtures/setup";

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

  test("Unapproved を押すと、承認のあとに変わった所だけが表示される", async ({ page }) => {
    test.setTimeout(30000);
    const approved = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
    const changed = page.locator('[data-file-path="src/utils/format-helpers.ts"]');
    await expect(approved).toBeVisible();
    const shoot = async (name: string) => {
      await page.waitForTimeout(1500);
      const shot = (await page.screenshot()).toString("base64");
      for (let i = 0; i < shot.length; i += 4000) console.log(`SHOT:${name}:${shot.slice(i, i + 4000)}`);
    };
    await page.getByText("format-helpers.ts", { exact: true }).first().click();
    await shoot("all");

    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(approved).toHaveCount(0);
    // All では 24 行足したファイルだが、承認のあとに足したのは 1 行だけ
    await expect(changed.getByText("+1", { exact: true })).toBeVisible();
    await shoot("unapproved");

    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(approved).toBeVisible();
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
});
