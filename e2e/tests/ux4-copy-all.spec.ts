import {
  test,
  expect,
  waitForAppReady,
  addCommentViaStore,
} from "../fixtures/setup";

test.describe("UX4: 全コメントのコピー", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("Copy All ボタンは、最初は押せない", async ({
    page,
  }) => {
    // 右側を Review タブに切り替える
    await page.getByRole("tab", { name: "Review" }).click();

    const copyAllBtn = page.getByRole("button", { name: "Copy All" });
    await expect(copyAllBtn).toBeVisible();
    await expect(copyAllBtn).toHaveText("Copy All");
    await expect(copyAllBtn).toBeDisabled();
  });

  test("コメントを足すと、Copy All でレビュー全体をコピーできる", async ({
    page,
  }) => {
    await addCommentViaStore(page, {
      filePath: "src/components/DiffViewer.tsx",
      lineStart: 12,
      lineEnd: 12,
      body: "First comment",
      codeSnippet: "const x = 1;",
    });

    // 右側を Review タブに切り替える
    await page.getByRole("tab", { name: "Review" }).click();

    await page.getByLabel("Side panel").getByText("First comment").waitFor();

    const copyAllBtn = page.getByRole("button", { name: "Copy All" });
    await expect(copyAllBtn).toBeEnabled();
    await copyAllBtn.click();

    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText(),
    );
    expect(clipboardText).toContain("## Review Result:");
    expect(clipboardText).toContain("First comment");
  });
});
