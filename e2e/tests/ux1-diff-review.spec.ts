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

  test("変更の前後に出る行は、git の差分と同じ", async ({ page }) => {
    // 20 行のうち 10 行目を変えたファイル。git は前後 3 行ずつの、7〜13 行目を差分に入れる
    await page.evaluate(() => {
      const text = (n: number) => `const value${n} = ${n};\n`;
      const contents = (line10: string) =>
        Array.from({ length: 20 }, (_, i) => (i === 9 ? line10 : text(i + 1))).join("");
      const same = (n: number) => ({ origin: " ", old_lineno: n, new_lineno: n, content: text(n) });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().setDiffResult({
        files: [
          {
            file: {
              path: "src/values.ts",
              old_path: null,
              status: "modified",
              additions: 1,
              deletions: 1,
              is_binary: false,
              is_generated: false,
            },
            hunks: [
              {
                header: "@@ -7,7 +7,7 @@",
                old_start: 7,
                old_lines: 7,
                new_start: 7,
                new_lines: 7,
                lines: [
                  ...[7, 8, 9].map(same),
                  { origin: "-", old_lineno: 10, new_lineno: null, content: "before\n" },
                  { origin: "+", old_lineno: null, new_lineno: 10, content: "after\n" },
                  ...[11, 12, 13].map(same),
                ],
              },
            ],
            old_content: contents("before\n"),
            new_content: contents("after\n"),
          },
        ],
        stats: { files_changed: 1, additions: 1, deletions: 1 },
      });
    });

    const newSide = page.locator("code[data-additions] [data-line]");
    await expect(newSide.filter({ hasText: "after" })).toBeVisible();
    expect(await newSide.evaluateAll((rows) => rows.map((row) => row.getAttribute("data-line")))).toEqual(
      ["7", "8", "9", "10", "11", "12", "13"],
    );
  });

  test("Unapproved を押すと、承認のあとに変わった所だけが表示される", async ({ page }) => {
    const approved = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
    const changed = page.locator('[data-file-path="src/utils/format-helpers.ts"]');
    await expect(approved).toBeVisible();

    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(approved).toHaveCount(0);
    // All では 24 行足したファイルだが、承認のあとに足したのは 1 行だけ
    await expect(changed.getByText("+1", { exact: true })).toBeVisible();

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
