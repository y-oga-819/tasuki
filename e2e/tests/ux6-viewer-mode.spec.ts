import { test, expect, waitForAppReady, selectDocumentFromSidebar } from "../fixtures/setup";

test.describe("UX6: Viewer モードと Mermaid の拡大", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("Viewer タブを押すと、Viewer の画面に切り替わる", async ({ page }) => {
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await expect(viewerTab).toBeVisible();
    await viewerTab.click();
    await expect(viewerTab).toHaveAttribute("aria-selected", "true");

    // Viewer の画面が出る(左が Markdown、右がターミナル)
    const viewerLayout = page.getByRole("main", { name: "Viewer" });
    await expect(viewerLayout).toBeVisible();

    // 左側に Markdown が表示される
    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();
  });

  test("Viewer モードでは、差分用のツールバーのボタンが隠れる", async ({ page }) => {
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await viewerTab.click();

    // 差分の並べ方のボタン(Split / Unified)は出ない
    const splitBtn = page.locator("button.layout-btn").filter({ hasText: "Split" });
    await expect(splitBtn).toBeHidden();

    const unifiedBtn = page.locator("button.layout-btn").filter({ hasText: "Unified" });
    await expect(unifiedBtn).toBeHidden();

    // 変更した行数の集計は出ない
    const stats = page.locator('[aria-label="Diff statistics"]');
    await expect(stats).toBeHidden();
  });

  test("Viewer モードでは、サイドバーの Changed Files が隠れる", async ({ page }) => {
    // 最初の Split モードでは、Changed Files が出ている
    const changedSection = page.getByRole("heading", { level: 3 }).filter({ hasText: "Changed Files" });
    await expect(changedSection).toBeVisible();

    // Viewer に切り替える
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await viewerTab.click();

    // Viewer モードでは、Changed Files が隠れる
    await expect(changedSection).toBeHidden();
  });

  test("Viewer モードでは、サイドバーに Add Folder ボタンが出る", async ({ page }) => {
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await viewerTab.click();

    const addFolderBtn = page.getByRole("button", { name: "Add Folder" });
    await expect(addFolderBtn).toBeVisible();
  });

  test("Viewer モードでは、サイドバーに Documents が出る", async ({ page }) => {
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await viewerTab.click();

    const docsSection = page.getByRole("heading", { level: 3 }).filter({ hasText: "Documents" });
    await expect(docsSection).toBeVisible();
  });

  test("Viewer モードでドキュメントを選ぶと、左側に中身が表示される", async ({ page }) => {
    const viewerTab = page.getByRole("tab", { name: "Viewer" });
    await viewerTab.click();

    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();
  });

  test("Mermaid の図を拡大表示で開き、閉じられる", async ({ page }) => {
    // 先にドキュメントを選んで、Markdown を表示する
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();

    const mermaidBlock = page.getByRole("figure", { name: "Mermaid diagram" }).first();
    const mermaidVisible = await mermaidBlock.isVisible().catch(() => false);

    if (!mermaidVisible) {
      test.skip();
      return;
    }

    // SVG が描かれるまで待つ(role="img" で、アイコンではなく Mermaid の SVG を指す)
    const svg = mermaidBlock.getByRole("img");
    await expect(svg).toBeVisible({ timeout: 10000 });

    // 図にマウスを合わせて、拡大ボタンを出す(ふだんは opacity: 0)
    await mermaidBlock.hover();
    const zoomBtn = page.getByTitle("Zoom diagram").first();
    await zoomBtn.click();

    // 拡大表示が開く
    const modal = page.getByRole("dialog", { name: "Diagram zoom" });
    await expect(modal).toBeVisible();

    // 拡大と縮小のボタンがある
    await expect(page.getByTitle("Zoom in")).toBeVisible();
    await expect(page.getByTitle("Zoom out")).toBeVisible();

    // 最初は 100%
    const level = page.getByTitle("Reset zoom");
    await expect(level).toHaveText("100%");

    // 閉じるボタンがある
    await expect(page.getByTitle("Close (Escape)")).toBeVisible();

    // Escape で閉じる
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
  });

  test("Mermaid の図を拡大、縮小できる", async ({ page }) => {
    // 先にドキュメントを選んで、Markdown を表示する
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();

    const mermaidBlock = page.getByRole("figure", { name: "Mermaid diagram" }).first();
    const mermaidVisible = await mermaidBlock.isVisible().catch(() => false);

    if (!mermaidVisible) {
      test.skip();
      return;
    }

    const svg = mermaidBlock.getByRole("img");
    await expect(svg).toBeVisible({ timeout: 10000 });

    // 図にマウスを合わせて拡大ボタンを出し(ふだんは opacity: 0)、拡大表示を開く
    await mermaidBlock.hover();
    const zoomBtn = page.getByTitle("Zoom diagram").first();
    await zoomBtn.click();

    const modal = page.getByRole("dialog", { name: "Diagram zoom" });
    await expect(modal).toBeVisible();

    const level = page.getByTitle("Reset zoom");
    await expect(level).toHaveText("100%");

    // 拡大(+)を押す
    await page.getByTitle("Zoom in").click();
    // 拡大すると、100%より大きくなる
    const afterZoomIn = await level.textContent();
    expect(parseInt(afterZoomIn || "0")).toBeGreaterThan(100);

    // 割合の表示を押して、元の大きさに戻す
    await level.click();
    await expect(level).toHaveText("100%");

    // 縮小(-)を押す
    await page.getByTitle("Zoom out").click();
    const afterZoomOut = await level.textContent();
    expect(parseInt(afterZoomOut || "0")).toBeLessThan(100);

    // 閉じるボタンで閉じる
    await page.getByTitle("Close (Escape)").click();
    await expect(modal).toBeHidden();
  });
});
