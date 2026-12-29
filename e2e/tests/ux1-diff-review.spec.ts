import {
  test,
  expect,
  waitForAppReady,
  refreshWithEditedFile,
  showEditedFile,
  expandArrow,
  shownLineNumbers,
  lineRange,
} from "../fixtures/setup";
import type { Page } from "@playwright/test";

/** 検索で今いる所として、色が付いている文字 */
const currentMatchText = (page: Page) =>
  page.evaluate(() => [...(CSS.highlights.get("diff-search-current") ?? [])].join(""));

/** 行を足しただけのファイルを、いくつも並べた差分に替える。どのファイルにも sharedWord が 1 つある */
const showGeneratedDiff = (page: Page, fileCount: number, lineCount = 60) =>
  page.evaluate(({ fileCount, lineCount }) => {
    const text = (i: number) => (i === 30 ? "const sharedWord = 1;" : `const value${i} = ${i};`);
    const lines = Array.from({ length: lineCount }, (_, i) => text(i + 1));
    const files = Array.from({ length: fileCount }, (_, f) => ({
      file: {
        path: `src/file${f}.ts`,
        old_path: null,
        status: "added",
        additions: lines.length,
        deletions: 0,
        is_binary: false,
        is_generated: false,
      },
      hunks: [
        {
          header: `@@ -0,0 +1,${lines.length} @@`,
          old_start: 0,
          old_lines: 0,
          new_start: 1,
          new_lines: lines.length,
          lines: lines.map((content, i) => ({
            origin: "+",
            old_lineno: null,
            new_lineno: i + 1,
            content,
          })),
        },
      ],
      old_content: null,
      new_content: `${lines.join("\n")}\n`,
    }));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setDiffResult({
      files,
      stats: { files_changed: fileCount, additions: fileCount * lines.length, deletions: 0 },
    });
  }, { fileCount, lineCount });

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
    // 20 行のうち 5 行目を変えたファイル。git は前後 3 行ずつの、2〜8 行目を差分に入れる
    await page.evaluate(() => {
      const text = (n: number) => `const value${n} = ${n};\n`;
      const contents = (line5: string) =>
        Array.from({ length: 20 }, (_, i) => (i === 4 ? line5 : text(i + 1))).join("");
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
                header: "@@ -2,7 +2,7 @@",
                old_start: 2,
                old_lines: 7,
                new_start: 2,
                new_lines: 7,
                lines: [
                  ...[2, 3, 4].map(same),
                  { origin: "-", old_lineno: 5, new_lineno: null, content: "before\n" },
                  { origin: "+", old_lineno: null, new_lineno: 5, content: "after\n" },
                  ...[6, 7, 8].map(same),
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
      ["2", "3", "4", "5", "6", "7", "8"],
    );
  });

  test("帯の矢印を押すと、省いた行がその場で 15 行ずつ開く", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    const shown = () => shownLineNumbers(page);
    const middleBand = page.getByText("43 unmodified lines").filter({ visible: true });
    await expect(middleBand).toBeVisible();
    await expect.poll(shown).toEqual([...lineRange(27, 33), ...lineRange(77, 83)]);

    // ファイルの先頭の帯は変更のすぐ上から、末尾の帯は変更のすぐ下から開く
    await expect(expandArrow(page, 0, "up")).toHaveCount(0);
    await expandArrow(page, 0, "down").click();
    await expect.poll(shown).toEqual([...lineRange(12, 33), ...lineRange(77, 83)]);
    await expect(expandArrow(page, 2, "down")).toHaveCount(0);
    await expandArrow(page, 2, "up").click();
    await expect.poll(shown).toEqual([...lineRange(12, 33), ...lineRange(77, 98)]);
    // 残りが 15 行より少なければ、全部開いて帯が消える
    await expandArrow(page, 2, "up").click();
    await expect.poll(shown).toEqual([...lineRange(12, 33), ...lineRange(77, 100)]);
    await expect(expandArrow(page, 2, "up")).toHaveCount(0);

    // 間の帯は、文字を押すと上と下から 15 行ずつ開く
    await middleBand.click();
    const opened = [...lineRange(12, 48), ...lineRange(62, 100)];
    await expect.poll(shown).toEqual(opened);
    const newSide = page.locator("code[data-additions] [data-line]");
    expect(await newSide.allTextContents()).toEqual(
      opened.map((n) => expect.stringContaining(`value${n} = ${n === 30 || n === 80 ? 1 : 0};`)),
    );

    // 並べ方を変えても、開いたまま
    await page.getByRole("button", { name: "Unified", exact: true }).click();
    await expect(page.locator("code[data-unified]")).toBeVisible();
    await expect.poll(shown).toEqual(opened);
  });

  test("全文を読み込んでいないファイルの帯には、矢印が出ない", async ({ page }) => {
    await showEditedFile(page, [30, 80], { hasContents: false });
    const band = page.getByText("43 unmodified lines").filter({ visible: true });
    await expect(band).toBeVisible();
    await expect(page.locator("[data-expand-button]")).toHaveCount(0);

    await band.click();
    await expect(band).toBeVisible();
    expect(await shownLineNumbers(page)).toEqual([...lineRange(27, 33), ...lineRange(77, 83)]);
  });

  test("更新で変更の場所が変わると、開いた行は閉じる", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    await expandArrow(page, 1, "up").click();
    await expect
      .poll(() => shownLineNumbers(page))
      .toEqual([...lineRange(27, 48), ...lineRange(77, 83)]);

    // 上に変更が増えると、2 番目の帯は別の場所(14〜26 行目)を指す
    await showEditedFile(page, [10, 30, 80]);
    await expect
      .poll(() => shownLineNumbers(page))
      .toEqual([...lineRange(7, 13), ...lineRange(27, 33), ...lineRange(77, 83)]);
  });

  test("Expand を押しても、全文を読み込んでいないファイルは、差分の行が読めるまま", async ({ page }) => {
    // 自動生成のファイルは、全文を読み込まない
    const generated = page.locator('[data-file-path="package-lock.json"]').first();
    await generated.scrollIntoViewIfNeeded();
    await expect(generated.getByText('"beautiful-mermaid": {')).toBeVisible();

    await page.getByRole("button", { name: "Expand", exact: true }).click();
    await generated.scrollIntoViewIfNeeded();
    await expect(generated.getByText('"beautiful-mermaid": {')).toBeVisible();

    // 全文のあるファイルは、変わっていない行も開く
    const loaded = page.locator('[data-file-path="src/components/DiffViewer.tsx"]').first();
    await loaded.scrollIntoViewIfNeeded();
    await expect(loaded.getByText("// State").first()).toBeVisible();
  });

  test("Unapproved を押すと、承認のあとに変わった所だけが表示される", async ({ page }) => {
    const approved = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
    const changed = page.locator('[data-file-path="src/utils/format-helpers.ts"]');
    await expect(approved).toBeVisible();

    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(approved).toHaveCount(0);
    // All では 24 行足したファイルだが、承認のあとに足したのは 1 行だけ
    await expect(changed.getByText("+1", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(approved).toBeVisible();
  });

  test("コミットが止まると、コミットに入るはずだった変更だけが表示される", async ({ page }) => {
    await page.goto("/?blocked-commit");
    await waitForAppReady(page);
    const leftOut = page.locator('[data-file-path="src/hooks/useFileWatcher.ts"]');
    const summary = page.getByRole("button", { name: "Not staged: 3" });
    await expect(summary).toBeVisible();
    await expect(leftOut).toHaveCount(0);

    // 入らない変更は、数を押すと見られる
    await summary.click();
    await expect(leftOut.first()).toBeAttached();
    await expect(summary).toBeHidden();
  });

  test("コミットが止まっていなくても、Staged で今の stage を見られる", async ({ page }) => {
    const leftOut = page.locator('[data-file-path="src/hooks/useFileWatcher.ts"]');
    await expect(leftOut.first()).toBeAttached();
    await page.getByRole("button", { name: "Staged", exact: true }).click();
    await expect(page.getByRole("button", { name: "Not staged: 3" })).toBeVisible();
    await expect(leftOut).toHaveCount(0);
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
    // 下のほうのファイルは、近くまでスクロールするまで描かれない。折りたたみもしておく
    const docs = page.locator('[data-file-path="docs/USAGE_EXAMPLES.md"]').first();
    await expect(docs.locator("[data-line]")).toHaveCount(0);
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().toggleFileCollapse("docs/USAGE_EXAMPLES.md");
    });

    await page.keyboard.press("Control+f");
    await page.getByRole("button", { name: "Skip collapsed" }).click();
    const input = page.getByPlaceholder("Search in diff...");
    await input.fill("cd your-project");
    await expect(page.getByText("1/1", { exact: true })).toBeVisible();
    await expect(docs.getByText("cd your-project")).toBeInViewport();
    // 色分けで行が作り直されたあとも、見つけた文字に色が付いている
    await expect(docs.locator('[style*="--diffs-token"]').first()).toBeVisible();
    await expect.poll(() => currentMatchText(page)).toBe("cd your-project");

    // "import" と "React" は、別々の色で描かれる
    await input.fill("import React");
    await expect(page.getByText(/^1\/\d+$/)).toBeVisible();
    await expect.poll(() => currentMatchText(page)).toBe("import React");

    await input.fill("no such text");
    await expect(page.getByText("No results")).toBeVisible();
  });

  test("検索は、Skip collapsed を外すまで、折りたたんだファイルでは探さない", async ({ page }) => {
    await showGeneratedDiff(page, 3);
    const first = page.locator('[data-file-path="src/file0.ts"]').first();
    await first.locator(".dv-file-header").click();
    await expect(first.locator("diffs-container")).toHaveCount(0);

    await page.keyboard.press("Control+f");
    await page.getByPlaceholder("Search in diff...").fill("sharedWord");
    await expect(page.getByText("1/2", { exact: true })).toBeVisible();
    await expect.poll(() => currentMatchText(page)).toBe("sharedWord");
    await expect(first.locator("diffs-container")).toHaveCount(0);

    // 外すと、折りたたんだファイルでも見つけて、開く
    await page.getByRole("button", { name: "Skip collapsed" }).click();
    await expect(page.getByText("1/3", { exact: true })).toBeVisible();
    await expect(first.getByText("sharedWord")).toBeInViewport();
  });

  test("たくさんのファイルで見つかっても、検索で描くのは移動した先だけ", async ({ page }) => {
    const fileCount = 60;
    await showGeneratedDiff(page, fileCount);
    const drawn = page.locator("diffs-container");
    await expect(drawn.first()).toBeVisible();

    await page.keyboard.press("Control+f");
    const input = page.getByPlaceholder("Search in diff...");
    await input.fill("sharedWord");
    await expect(page.getByText(`1/${fileCount}`, { exact: true })).toBeVisible();

    // 前へ戻ると、いちばん下のファイルへ移動する
    await input.press("Shift+Enter");
    await expect(page.getByText(`${fileCount}/${fileCount}`, { exact: true })).toBeVisible();
    const last = page.locator(`[data-file-path="src/file${fileCount - 1}.ts"]`).first();
    await expect(last.getByText("sharedWord")).toBeInViewport();
    await expect.poll(() => currentMatchText(page)).toBe("sharedWord");
    expect(await drawn.count()).toBeLessThan(fileCount / 2);
  });

  test("行の多いファイルでも、描くのは画面の近くの行だけ", async ({ page }) => {
    const lineCount = 5000;
    await showGeneratedDiff(page, 1, lineCount);
    const file = page.locator('[data-file-path="src/file0.ts"]').first();
    const rows = file.locator("[data-line]");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeLessThan(500);
    // 描いていない行の分も場所を取ってあるので、スクロールバーの長さは変わらない
    const { height } = (await file.locator("diffs-container").boundingBox())!;
    expect(Math.abs(height - lineCount * 21)).toBeLessThan(50);

    // まだ描いていない行にも、検索で移動できる
    await page.keyboard.press("Control+f");
    const input = page.getByPlaceholder("Search in diff...");
    await input.fill("value4321 ");
    await expect(file.getByText("value4321")).toBeInViewport();
    await expect.poll(() => currentMatchText(page)).toBe("value4321 ");
    expect(await rows.count()).toBeLessThan(500);
  });
});
