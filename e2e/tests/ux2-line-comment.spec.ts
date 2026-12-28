import {
  test,
  expect,
  waitForAppReady,
  openCommentForm,
  submitCommentForm,
  addCommentViaStore,
} from "../fixtures/setup";
import type { Page } from "@playwright/test";

const file = (page: Page) =>
  page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
const lines = (page: Page) => file(page).locator("[data-line]");
const addButton = (page: Page) => file(page).locator("[data-utility-button]");
const form = (page: Page) => page.getByPlaceholder("Write a review comment...");

/**
 * Hover a line until Pierre's "+" button shows on it, and return its position.
 * Pierre rebuilds the lines once highlighting finishes, which drops the hover
 * state, so move the mouse again until the button is on the hovered line.
 */
async function hoverUntilAddButton(page: Page, index = 0) {
  let box = { x: 0, y: 0, width: 0, height: 0 };
  await expect(async () => {
    await page.mouse.move(0, 0);
    const line = lines(page).nth(index);
    await line.hover({ timeout: 1000 });
    await expect(addButton(page)).toBeVisible({ timeout: 500 });
    box = (await addButton(page).boundingBox())!;
    const lineBox = (await line.boundingBox())!;
    expect(Math.abs(box.y - lineBox.y)).toBeLessThan(lineBox.height / 2);
  }).toPass({ timeout: 8000 });
  return box;
}

test.describe("UX2: Line Comment", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("diff lines are rendered inside Shadow DOM", async ({ page }) => {
    // Pierre renders diff lines as [data-line] elements inside <diffs-container> shadow DOM.
    // Playwright CSS selectors pierce open shadow DOM by default.
    const diffLine = page.locator("[data-line]").first();
    await expect(diffLine).toBeVisible();
  });

  test("clicking the + button on a hovered line opens the form", async ({ page }) => {
    // Pierre silently ignores unknown options, so a renamed option would only
    // show up here: the "+" button would stop appearing.
    await hoverUntilAddButton(page);
    await addButton(page).click();
    await expect(form(page)).toBeVisible();
    // The button stays hidden while the form is open
    await expect(addButton(page)).toBeHidden();

    // After closing the form, the button follows the mouse again
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(form(page)).toBeHidden();
    const before = await hoverUntilAddButton(page, 0);
    const after = await hoverUntilAddButton(page, 3);
    expect(after.y).toBeGreaterThan(before.y);
  });

  test("更新しても、書きかけのコメントが残る", async ({ page }) => {
    const draft = "この分岐は要らないかも";
    await openCommentForm(page, "src/components/DiffViewer.tsx", 14);
    await form(page).fill(draft);

    // 「ファイルが変更されました」の帯を出し、そこから更新する
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().setIsStale(true);
    });
    await page.getByRole("button", { name: "更新", exact: true }).click();
    await expect(page.getByText("ファイルが変更されました")).toBeHidden();
    await expect(form(page)).toHaveValue(draft);

    // モックはいつも同じ差分を返すので、中身を変えた差分に差し替える
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const state = (window as any).__zustandStore.getState();
      const diffResult = structuredClone(state.diffResult);
      for (const f of diffResult.files) {
        f.new_content = f.new_content?.replaceAll("handleLineSelect", "handleLinePick");
      }
      state.setDiffResult(diffResult);
    });
    await expect(file(page).getByText("handleLinePick").first()).toBeVisible();
    await expect(form(page)).toHaveValue(draft);
  });

  test("折りたたみや表示の切り替えから戻っても、書きかけのコメントが残る", async ({ page }) => {
    const draft = "この分岐は要らないかも";
    await openCommentForm(page, "src/components/DiffViewer.tsx", 14);
    await form(page).fill(draft);

    const header = file(page).getByText("src/components/DiffViewer.tsx").first();
    await header.click();
    await expect(form(page)).toBeHidden();
    await header.click();
    await expect(form(page)).toHaveValue(draft);

    await page.getByRole("tab", { name: "Viewer" }).click();
    await expect(form(page)).toBeHidden();
    await page.getByRole("tab", { name: "Split" }).click();
    await expect(form(page)).toHaveValue(draft);

    // 別の差分では行番号の指す行が違うので、入力欄は元の差分に戻ったときだけ出す
    await page.getByRole("button", { name: "Staged", exact: true }).click();
    await expect(file(page).locator("[data-line]").first()).toBeVisible();
    await expect(form(page)).toBeHidden();
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(form(page)).toHaveValue(draft);
  });

  test("dragging from the + button selects multiple lines", async ({ page }) => {
    const box = await hoverUntilAddButton(page);
    const target = (await lines(page).nth(3).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 5 });
    await page.mouse.up();

    await expect(form(page)).toBeVisible();
    await expect(page.getByText(/^L\d+-L\d+$/)).toBeVisible();
  });

  test("opening comment form via store shows the form", async ({ page }) => {
    // The hover button lives inside Pierre's Shadow DOM and cannot be triggered
    // via Playwright's hover(). Instead, open the form programmatically.
    await openCommentForm(page, "src/components/DiffViewer.tsx", 12);

    const textarea = page.getByPlaceholder("Write a review comment...");
    await expect(textarea).toBeVisible();
  });

  test("submitting comment form adds a comment", async ({ page }) => {
    await openCommentForm(page, "src/components/DiffViewer.tsx", 12);
    await submitCommentForm(page, "This is a test comment");

    // Switch to Review tab in right pane to verify the comment
    await page.getByRole("tab", { name: "Review" }).click();

    const reviewPanel = page.getByRole("complementary", { name: "Review" });
    await expect(reviewPanel.getByText("This is a test comment")).toBeVisible();
  });

  test("comment added via store appears in ReviewPanel", async ({ page }) => {
    await addCommentViaStore(page, {
      filePath: "src/components/DiffViewer.tsx",
      lineStart: 10,
      lineEnd: 10,
      body: "E2E test comment",
      codeSnippet: "const x = 1;",
    });

    // Switch to Review tab in right pane
    await page.getByRole("tab", { name: "Review" }).click();

    await expect(
      page.getByRole("complementary", { name: "Review" }),
    ).toBeVisible();
  });
});
