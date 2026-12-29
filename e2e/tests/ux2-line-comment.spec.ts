import {
  test,
  expect,
  waitForAppReady,
  openCommentForm,
  submitCommentForm,
  addCommentViaStore,
  showEditedFile,
  expandArrow,
} from "../fixtures/setup";
import type { Locator, Page } from "@playwright/test";

const file = (page: Page) =>
  page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
const lines = (page: Page) => file(page).locator("[data-line]");
const addButton = (page: Page) => file(page).locator("[data-utility-button]");
const form = (page: Page) => page.getByPlaceholder("Write a review comment...");

/**
 * 要素の位置を返す。差分が描き直されている間は取れないので、待ち続けずに失敗させる。
 * toPass の中で呼び、取れるまでくり返す。
 */
async function position(target: Locator) {
  const box = await target.boundingBox({ timeout: 500 });
  expect(box).not.toBeNull();
  return box!;
}

/**
 * 行に「+」ボタンが出るまでマウスを合わせ、ボタンの位置を返す。
 * Pierre はコードの色付けが終わると行を作り直すので、出たボタンも消える。
 * 押す前に消えないように、色付けが終わってから始める。
 * 入力欄を閉じたあとなどにも作り直すので、ボタンが出るまでマウスを動かし直す。
 */
async function hoverUntilAddButton(page: Page, line = lines(page).first()) {
  await expect(lines(page).locator('span[style*="--diffs-token"]').first()).toBeAttached();
  let box = { x: 0, y: 0, width: 0, height: 0 };
  await expect(async () => {
    await page.mouse.move(0, 0);
    await line.hover({ timeout: 1000 });
    await expect(addButton(page)).toBeVisible({ timeout: 500 });
    box = await position(addButton(page));
    const lineBox = await position(line);
    expect(Math.abs(box.y - lineBox.y)).toBeLessThan(lineBox.height / 2);
  }).toPass({ timeout: 8000 });
  return box;
}

test.describe("UX2: 行コメント", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("差分の行が、Shadow DOM の中に描かれる", async ({ page }) => {
    // Pierre は差分の行を、<diffs-container> の Shadow DOM の中に [data-line] として描く。
    // Playwright の CSS セレクタは、open な Shadow DOM の中まで届く。
    const diffLine = page.locator("[data-line]").first();
    await expect(diffLine).toBeVisible();
  });

  test("マウスを合わせた行の「+」ボタンを押すと、入力欄が開く", async ({ page }) => {
    // Pierre は知らないオプションを黙って無視する。オプションの名前が変わると、
    // 「+」ボタンが出なくなるだけなので、このボタンを使うテストでしか気づけない。
    await hoverUntilAddButton(page);
    await addButton(page).click();
    await expect(form(page)).toBeVisible();
    // 入力欄が開いている間は、ボタンが出ない
    await expect(addButton(page)).toBeHidden();

    // 入力欄を閉じると、ボタンはまたマウスのある行に出る
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(form(page)).toBeHidden();
    const before = await hoverUntilAddButton(page);
    const after = await hoverUntilAddButton(page, lines(page).nth(3));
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
    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(file(page)).toHaveCount(0);
    await expect(form(page)).toBeHidden();
    await page.getByRole("button", { name: "Unapproved", exact: true }).click();
    await expect(form(page)).toHaveValue(draft);
  });

  test("コメントの引用に、差分と同じようにコードの色が付く", async ({ page }) => {
    await showEditedFile(page, [30]);
    await openCommentForm(page, "src/values.ts", 30);
    await submitCommentForm(page, "この値でよい？");

    // const と 1 は、違う色になる
    const colorsIn = (area: string) =>
      page
        .locator(`${area} [class*="commentSnippet"] .line span`)
        .evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size);
    await expect.poll(() => colorsIn('[data-file-path="src/values.ts"]')).toBeGreaterThan(1);

    await page.getByRole("tab", { name: "Review" }).click();
    await expect.poll(() => colorsIn('[aria-label="Side panel"]')).toBeGreaterThan(1);
  });

  test("帯から開いた行にもコメントでき、折りたたみや更新のあとも隠れない", async ({ page }) => {
    await showEditedFile(page, [30, 80]);
    await expandArrow(page, 1, "up").click();
    const values = page.locator('[data-file-path="src/values.ts"]').first();
    const line = values.locator("code[data-additions] [data-line]").filter({ hasText: "value45 " });
    await expect(line).toBeVisible();
    await openCommentForm(page, "src/values.ts", 45);
    await form(page).fill("この値は使っている？");

    // 折りたたむと、開いた行は閉じる。入力欄のある行までは、開いた形で戻る
    const header = values.locator(".dv-file-header");
    await header.click();
    await expect(form(page)).toBeHidden();
    await header.click();
    await expect(form(page)).toHaveValue("この値は使っている？");

    await submitCommentForm(page, "この値は使っている？");
    await expect(values.getByText("この値は使っている？")).toBeVisible();
    await showEditedFile(page, [10, 30, 80]);
    await expect(line).toBeVisible();
    await expect(values.getByText("この値は使っている？")).toBeVisible();
  });

  test("「+」ボタンからドラッグすると、複数の行を選べる", async ({ page }) => {
    const box = await hoverUntilAddButton(page);
    const target = (await lines(page).nth(3).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + target.height / 2, { steps: 5 });
    await page.mouse.up();

    await expect(form(page)).toBeVisible();
    // 左の列(変更前のコード)で選んでいる
    await expect(page.getByText(/^L\d+-\d+ \(old\)$/)).toBeVisible();
  });

  test("消した行にコメントすると、消したコードがその行の下に出る", async ({ page }) => {
    // 変更前の 12 行目は handleClick。変更後の 12 行目は useState で、別のコード
    const removed = lines(page).filter({ hasText: "handleClick" });
    await hoverUntilAddButton(page, removed);
    await addButton(page).click();
    await expect(page.getByText("L12 (old)", { exact: true })).toBeVisible();
    await submitCommentForm(page, "この関数は消して大丈夫？");

    await page.getByRole("tab", { name: "Review" }).click();
    const panel = page.getByRole("complementary", { name: "Review" });
    await expect(panel.getByText("src/components/DiffViewer.tsx:L12 (old)")).toBeVisible();
    await expect(panel.getByText("const handleClick = () => {")).toBeVisible();

    // 差分の中でも、付けた行の下に出る
    await expect(async () => {
      const comment = await position(file(page).getByText("この関数は消して大丈夫？"));
      expect(comment.y).toBeGreaterThan((await position(removed)).y);
    }).toPass({ timeout: 5000 });
  });

  test("ストアから入力欄を開ける", async ({ page }) => {
    // 「+」ボタンを使わずに、ストアから直接開く
    await openCommentForm(page, "src/components/DiffViewer.tsx", 12);

    const textarea = page.getByPlaceholder("Write a review comment...");
    await expect(textarea).toBeVisible();
  });

  test("行を選んでコピーしても、コメントの入力欄は開かない", async ({ page }) => {
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore
        .getState()
        .setLineSelection({ start: 12, end: 14, side: "additions" }, "src/components/DiffViewer.tsx");
    });

    await page.keyboard.press("Control+c");
    await page.keyboard.press("Meta+c");
    await expect(form(page)).toBeHidden();

    // c だけを押すと、選んだ行に入力欄が開く
    await page.keyboard.press("c");
    await expect(form(page)).toBeVisible();
  });

  test("入力欄から送信すると、コメントが足される", async ({ page }) => {
    await openCommentForm(page, "src/components/DiffViewer.tsx", 12);
    await submitCommentForm(page, "This is a test comment");

    // 右側を Review タブに切り替えて、コメントを確かめる
    await page.getByRole("tab", { name: "Review" }).click();

    const reviewPanel = page.getByRole("complementary", { name: "Review" });
    await expect(reviewPanel.getByText("This is a test comment")).toBeVisible();
  });

  test("ストアからコメントを足しても、Review パネルを開ける", async ({ page }) => {
    await addCommentViaStore(page, {
      filePath: "src/components/DiffViewer.tsx",
      lineStart: 10,
      lineEnd: 10,
      body: "E2E test comment",
      codeSnippet: "const x = 1;",
    });

    // 右側を Review タブに切り替える
    await page.getByRole("tab", { name: "Review" }).click();

    await expect(
      page.getByRole("complementary", { name: "Review" }),
    ).toBeVisible();
  });

  test("直ったコメントは 1 件ずつ解決でき、承認すると残りもまとめて解決になる", async ({ page }) => {
    for (const body of ["直してください", "ここも直してください"]) {
      await addCommentViaStore(page, {
        filePath: "src/components/DiffViewer.tsx",
        lineStart: 12,
        lineEnd: 12,
        body,
      });
    }
    await page.getByRole("tab", { name: "Review" }).click();
    const panel = page.getByLabel("Side panel");
    await expect(panel.getByText("Unresolved: 2 (2 without a reply)")).toBeVisible();

    await panel.getByRole("button", { name: "Resolve", exact: true }).first().click();
    await expect(panel.getByText("Unresolved: 1 (1 without a reply)")).toBeVisible();
    await expect(panel.getByText("Resolved (1)")).toBeVisible();

    await panel.getByRole("button", { name: "Approve" }).click();
    await expect(panel.getByText("Resolved (2)")).toBeVisible();
    await expect(panel.getByText("All threads resolved")).toBeVisible();
  });
});
