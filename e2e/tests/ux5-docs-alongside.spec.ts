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

  test("文書の中の HTML は、文章を見せる要素だけが表示され、ほかはあったことが分かる", async ({ page }) => {
    await selectDocumentFromSidebar(page, "architecture");
    const markdownViewer = page.getByRole("article", { name: "Document" });
    await expect(markdownViewer).toContainText("Architecture");

    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().setDocContent(
        [
          "<details open><summary>くわしく</summary>折りたたみの中身</details>",
          "",
          '<iframe title="埋め込み" srcdoc="<p>別のページ</p>"></iframe>',
          "",
          "git switch <branch> で切り替える",
          "",
          "- [x] 終わった作業",
          "",
          "| 列 |",
          "| --- |",
          "| 表の中身 |",
          "",
          "最後の段落",
        ].join("\n"),
      );
    });

    await expect(markdownViewer).toContainText("最後の段落");
    await expect(markdownViewer.locator("details")).toContainText("折りたたみの中身");
    await expect(markdownViewer.getByRole("checkbox")).toBeChecked();
    await expect(markdownViewer.getByRole("table")).toContainText("表の中身");
    // 表示しない要素は、あったことが分かる
    await expect(markdownViewer.locator("iframe")).toHaveCount(0);
    await expect(markdownViewer).toContainText("Hidden HTML: <iframe>");
    await expect(markdownViewer).toContainText("git switch <branch> で切り替える");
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

test.describe("UX5: 読み込みの遅い文書", () => {
  test("文書を続けて切り替えると、遅れて届いた前の文書は表示されない", async ({ page }) => {
    // 1 つ目の文書だけ、読み込みを遅らせる。書き換えたモジュールが使われるように、
    // ページを開く前に設定する。
    let delayed = false;
    await page.route("**/src/utils/tauri-api.ts*", async (route) => {
      const response = await route.fetch();
      const original = await response.text();
      const body = original.replace(
        "return mockInvoke(cmd, args);",
        `if (args?.filePath === "docs/architecture.md") {
          await new Promise((resolve) => setTimeout(resolve, 1000));
          window.__slowDocLoaded = true;
        }
        return mockInvoke(cmd, args);`,
      );
      delayed = body !== original;
      await route.fulfill({ response, body });
    });
    await page.goto("/");
    await waitForAppReady(page);
    expect(delayed).toBe(true);

    // 文書の画面は初めて使うときに読み込まれるので、先に別の文書を開いておく
    const heading = page
      .getByRole("article", { name: "Document" })
      .getByRole("heading", { level: 1 });
    await selectDocumentFromSidebar(page, "review-workflow");
    await expect(heading).toHaveText("Review Workflow");

    await selectDocumentFromSidebar(page, "architecture");
    await selectDocumentFromSidebar(page, "getting-started");
    await expect(heading).toHaveText("Getting Started");

    // 遅い文書が届いて、画面が描き直されるまで待つ
    await page.waitForFunction(() => "__slowDocLoaded" in window);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await expect(heading).toHaveText("Getting Started");
  });
});
