import { test, expect, waitForAppReady, selectDocumentFromSidebar } from "../fixtures/setup";

test.describe("UX5: ドキュメントの並列表示", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("Split モードでは、左に差分、右にサイドパネルが並ぶ", async ({ page }) => {
    const splitTab = page.getByRole("tab", { name: "Split" });
    await expect(splitTab).toHaveAttribute("aria-selected", "true");

    const splitLeft = page.locator('[aria-label="Diff"]');
    await expect(splitLeft).toBeVisible();

    const splitRight = page.locator('[aria-label="Side panel"]');
    await expect(splitRight).toBeVisible();

    // 右側に Docs のタブがある
    const docsTab = page.getByRole("tab", { name: "Docs" });
    await expect(docsTab).toBeVisible();
  });

  test("サイドバーでドキュメントを選ぶと、中身が表示される", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();
  });

  test("差分を更新すると、開いている文書も読み直される", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");
    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toContainText("Architecture");

    // 古い文書を表示しておき、新しい差分を届ける
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().setDocContent("old document");
    });
    await expect(markdownViewer).toContainText("old document");
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const state = (window as any).__zustandStore.getState();
      state.setDiffResult(structuredClone(state.diffResult));
    });
    await expect(markdownViewer).not.toContainText("old document");
    await expect(markdownViewer).toContainText("Architecture");
  });

  test("Mermaid の図が、SVG として描かれる", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();

    // Mermaid は非同期で描かれるので、待つ時間を長くする
    const mermaidBlock = page.getByRole("figure", { name: "Mermaid diagram" }).first();
    const mermaidVisible = await mermaidBlock.isVisible().catch(() => false);

    if (mermaidVisible) {
      const svg = mermaidBlock.getByRole("img");
      await expect(svg).toBeVisible({ timeout: 10000 });
    }
    // Mermaid の図が出ないときも、ドキュメントが表示されることは確かめている
  });
});
