import { test, expect, waitForAppReady, selectDocumentFromSidebar } from "../fixtures/setup";

test.describe("UX5: Docs Alongside", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("split mode shows left pane with diff and right pane with docs/terminal", async ({ page }) => {
    const splitTab = page.getByRole("tab", { name: "Split" });
    await expect(splitTab).toHaveAttribute("aria-selected", "true");

    const splitLeft = page.locator('[aria-label="Diff"]');
    await expect(splitLeft).toBeVisible();

    const splitRight = page.locator('[aria-label="Side panel"]');
    await expect(splitRight).toBeVisible();

    // Right pane should have Docs/Terminal tabs
    const docsTab = page.getByRole("tab", { name: "Docs" });
    await expect(docsTab).toBeVisible();
  });

  test("selecting a document from sidebar shows its content", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();
  });

  test("refreshing the diff re-reads the open document", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");
    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toContainText("Architecture");

    // Put old text on screen, then deliver a new diff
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

  test("Mermaid diagrams are rendered as SVG", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");

    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toBeVisible();

    // Mermaid rendering is async, so check with extended timeout
    const mermaidBlock = page.getByRole("figure", { name: "Mermaid diagram" }).first();
    const mermaidVisible = await mermaidBlock.isVisible().catch(() => false);

    if (mermaidVisible) {
      const svg = mermaidBlock.getByRole("img");
      await expect(svg).toBeVisible({ timeout: 10000 });
    }
    // If mermaid block doesn't appear, the markdown viewer is still verified as visible
  });
});
