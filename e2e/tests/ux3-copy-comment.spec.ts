import {
  test,
  expect,
  waitForAppReady,
  addCommentViaStore,
} from "../fixtures/setup";

test.describe("UX3: コメントのコピー", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("コピーボタンで、コメント 1 件をクリップボードにコピーできる", async ({
    page,
  }) => {
    await addCommentViaStore(page, {
      filePath: "src/components/DiffViewer.tsx",
      lineStart: 12,
      lineEnd: 12,
      body: "Review: extract this to a constant",
      codeSnippet: "const x = 1;",
    });

    // 右側を Review タブに切り替える
    await page.getByRole("tab", { name: "Review" }).click();

    const copyBtn = page
      .locator('button.btn-icon[title="Copy this comment"]')
      .first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();

    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(clipboardText).toContain("Review: extract this to a constant");
  });

  test("コピーした内容が、決まった形になっている", async ({ page }) => {
    await addCommentViaStore(page, {
      filePath: "src/components/DiffViewer.tsx",
      lineStart: 10,
      lineEnd: 10,
      body: "Needs refactoring",
      codeSnippet: "const x = 1;",
    });

    // 右側を Review タブに切り替える
    await page.getByRole("tab", { name: "Review" }).click();

    const copyBtn = page
      .locator('button.btn-icon[title="Copy this comment"]')
      .first();
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();

    // 形: {ファイル}:L{行}\n> {コード}\n\n{本文}
    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(clipboardText).toContain(":L");
    expect(clipboardText).toContain("Needs refactoring");
  });
});
