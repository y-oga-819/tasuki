import {
  test,
  expect,
  waitForAppReady,
  showEditedFile,
  shownLineNumbers,
  openCommentForm,
  submitCommentForm,
  addCommentViaStore,
} from "../fixtures/setup";
import type { Page } from "@playwright/test";

const dialog = (page: Page) => page.getByRole("dialog", { name: "Full file" });
const count = (page: Page) => dialog(page).getByLabel("Current change");
/** n 行目の、変更後の行。モックのファイルは、n 行目が `value{n}` になっている */
const lineIn = (page: Page, container: string, n: number) =>
  page.locator(`${container} code[data-additions] [data-line="${n}"]`);
const LIST = '[class*="scrollContainer"]';
const DIALOG = '[role="dialog"]';
/** 名前だけを変えたファイルの差分に差し替える。contents が null なら、全文は開いたときに読む */
const showUnchangedFile = (page: Page, contents: string | null) =>
  page.evaluate((contents) => {
    const file = {
      path: "src/new-name.ts",
      old_path: "src/old-name.ts",
      status: "renamed",
      additions: 0,
      deletions: 0,
      is_binary: false,
      is_generated: false,
      content_hash: "111",
      old_hash: "111",
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setDiffResult({
      files: [{ file, hunks: [], old_content: contents, new_content: contents }],
      stats: { files_changed: 1, additions: 0, deletions: 0 },
    });
  }, contents);
const listScrollTop = (page: Page) => page.locator(LIST).evaluate((el) => el.scrollTop);

test.describe("UX8: 1 つのファイルを通して読む", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("「Full file」で全文が開き、変更の間を移動できる", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    await expect.poll(() => shownLineNumbers(page)).not.toContain(50);
    await page.getByRole("button", { name: "Full file" }).click();

    // 最初の変更が見えていて、一覧では省かれている行もある
    await expect(count(page)).toHaveText("1 / 2");
    await expect(lineIn(page, DIALOG, 30)).toBeInViewport();
    await expect(lineIn(page, DIALOG, 24)).toBeInViewport();
    await expect(lineIn(page, DIALOG, 80)).not.toBeInViewport();

    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(count(page)).toHaveText("2 / 2");
    await expect(lineIn(page, DIALOG, 80)).toBeInViewport();
    await page.keyboard.press("Shift+N");
    await expect(count(page)).toHaveText("1 / 2");
    await expect(lineIn(page, DIALOG, 30)).toBeInViewport();
  });

  test("n を続けて押すと、押した回数だけ進む。スクロールしたあとは、見ている所から進む", async ({ page }) => {
    await showEditedFile(page, [10, 50, 70, 80, 90]);
    await page.getByRole("button", { name: "Full file" }).click();
    await expect(count(page)).toHaveText("1 / 5");
    for (let i = 0; i < 3; i++) await page.keyboard.press("n");
    await expect(count(page)).toHaveText("4 / 5");
    await expect(lineIn(page, DIALOG, 80)).toBeInViewport();

    await page.keyboard.press("Home");
    await expect(lineIn(page, DIALOG, 1)).toBeInViewport();
    await page.keyboard.press("n");
    await expect(count(page)).toHaveText("2 / 5");
    await expect(lineIn(page, DIALOG, 50)).toBeInViewport();
  });

  test("一覧で見ていた変更から開き、閉じると一覧は元の位置のまま", async ({ page }) => {
    await showEditedFile(page, [10, 20, 30, 40, 50, 60, 70, 80, 90]);
    await lineIn(page, LIST, 57).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await expect(lineIn(page, LIST, 60)).toBeInViewport();
    const scrollTop = await listScrollTop(page);
    expect(scrollTop).toBeGreaterThan(0);

    await page.keyboard.press("o");
    await expect(count(page)).toHaveText("6 / 9");
    await expect(lineIn(page, DIALOG, 60)).toBeInViewport();

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    expect(await listScrollTop(page)).toBe(scrollTop);
  });

  test("ダイアログの中でコメントを書ける", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    await page.getByRole("button", { name: "Full file" }).click();
    // 一覧では省かれている行に付ける
    await openCommentForm(page, "src/values.ts", 50);
    const form = page.getByPlaceholder("Write a review comment...");
    await expect(form).toHaveCount(1);
    await expect(dialog(page).getByPlaceholder("Write a review comment...")).toBeVisible();

    // 入力欄の n は変更の移動にならず、Escape は入力欄だけを閉じる
    await form.focus();
    await page.keyboard.type("n");
    await expect(form).toHaveValue("n");
    await expect(count(page)).toHaveText("1 / 2");
    await page.keyboard.press("Escape");
    await expect(form).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();

    // 書きかけで閉じると、続きは一覧で書ける
    await openCommentForm(page, "src/values.ts", 50);
    await form.fill("この値は使っている？");
    await page.getByTitle("Close (Escape)").click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(form).toHaveValue("この値は使っている？");
    await page.getByRole("button", { name: "Full file" }).click();
    await submitCommentForm(page, "この値は使っている？");
    await expect(dialog(page).getByText("この値は使っている？")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator(LIST).getByText("この値は使っている？")).toBeVisible();
  });

  test("Cmd/Ctrl+F で、変わっていない行も含めて、このファイルの中を探せる", async ({ page }) => {
    await showEditedFile(page, [10]);
    await page.getByRole("button", { name: "Full file" }).click();
    await page.keyboard.press("Control+f");
    const input = page.getByPlaceholder("Search in this file...");
    await input.fill("value70 ");
    await expect(dialog(page).getByText("1/1", { exact: true })).toBeVisible();
    await expect(lineIn(page, DIALOG, 70)).toBeInViewport();
    // 折りたたみは関係ないので、一覧にあるボタンは出さない
    await expect(page.getByRole("button", { name: "Skip collapsed" })).toHaveCount(0);

    // Escape は、検索、ダイアログの順に閉じる
    await page.keyboard.press("Escape");
    await expect(input).toHaveCount(0);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("変更から離れた行のコメントは、一覧では件数だけを出す", async ({ page }) => {
    await showEditedFile(page, [10]);
    await addCommentViaStore(page, {
      filePath: "src/values.ts",
      lineStart: 70,
      lineEnd: 70,
      body: "離れた行のコメント",
    });
    const open = page.getByRole("button", { name: "Full file · 1 hidden comment" });
    await expect(open).toBeVisible();
    expect(await shownLineNumbers(page)).not.toContain(70);
    await open.click();
    await expect(dialog(page).getByText("離れた行のコメント")).toBeVisible();
  });

  test("自動生成のファイルは、開いたときに全文を読み込む", async ({ page }) => {
    await page.locator("li.file-item").filter({ hasText: "package-lock.json" }).click();
    const file = page.locator(`${LIST} [data-file-path="package-lock.json"]`).first();
    await file.getByRole("button", { name: "Full file" }).click();

    await expect(count(page)).toHaveText("1 / 1");
    await expect(lineIn(page, DIALOG, 146)).toBeInViewport();
    // 差分に出ていない行も読める
    await page.keyboard.press("Home");
    await expect(lineIn(page, DIALOG, 2)).toContainText('"package-1"');

    // 一覧では開けない行のコメントは、書きかけも含めて件数を出す
    await openCommentForm(page, "package-lock.json", 2);
    await submitCommentForm(page, "この版でよい？");
    await openCommentForm(page, "package-lock.json", 3);
    await page.getByTitle("Close (Escape)").click();
    await expect(file.getByRole("button", { name: "Full file · 2 hidden comments" })).toBeVisible();
  });

  test("名前だけを変えたファイルも、1 列で読めて、コメントを書ける", async ({ page }) => {
    await showUnchangedFile(page, "const a = 1;\nconst b = 2;\n");
    await page.getByRole("button", { name: "Full file" }).click();
    const rows = page.locator(`${DIALOG} code[data-unified] [data-line]`);
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("const b = 2;");
    // 変わった所がないので、移動のボタンは出さない
    await expect(page.getByRole("button", { name: "Next", exact: true })).toHaveCount(0);

    await openCommentForm(page, "src/new-name.ts", 2);
    await submitCommentForm(page, "使っている？");
    await expect(dialog(page).getByText("使っている？")).toBeVisible();
  });

  test("全文を読み込めないときは、理由を出す", async ({ page }) => {
    await showUnchangedFile(page, null);
    await page.getByRole("button", { name: "Full file" }).click();
    await expect(dialog(page).getByText(/Cannot show the full file\. .*No mock content/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("全文も中身のハッシュもないファイルには、開くボタンがない", async ({ page }) => {
    await showEditedFile(page, [30, 80], { hasContents: false });
    await expect(page.getByText("43 unmodified lines").filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Full file" })).toHaveCount(0);
    await page.keyboard.press("o");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("更新でファイルが差分からなくなると、ダイアログも閉じる", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    await page.getByRole("button", { name: "Full file" }).click();
    await expect(dialog(page)).toBeVisible();
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore
        .getState()
        .setDiffResult({ files: [], stats: { files_changed: 0, additions: 0, deletions: 0 } });
    });
    await expect(dialog(page)).toHaveCount(0);
  });
});
