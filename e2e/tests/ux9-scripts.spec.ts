import type { Page } from "@playwright/test";
import { test, expect, waitForAppReady, selectDocumentFromSidebar } from "../fixtures/setup";

/** .html の設計書の中身を `html` にして開く */
async function openHtmlDocument(page: Page, html: string) {
  await page.getByRole("heading", { level: 3 }).filter({ hasText: "Design Docs" }).click();
  await page.locator("li.file-item").filter({ hasText: "0007_html-view-mode.html" }).click();
  const frame = page.frameLocator('iframe[title*="0007_html-view-mode.html"]');
  await expect(frame.getByRole("heading", { level: 1 })).toContainText("HTML View Mode");

  await page.evaluate((html) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setDocContent(html);
  }, html);
  return frame;
}

test.describe("UX9: 画面で動かせるスクリプト", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("画面に紛れたスクリプトは動かない", async ({ page }) => {
    const blocked = await page.evaluate(async () => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => violations.push(e.effectiveDirective));

      const script = document.createElement("script");
      script.textContent = "window.ran = 'script'";
      document.body.append(script);

      const image = document.createElement("div");
      image.innerHTML = `<img src="data:," onerror="window.ran = 'onerror'">`;
      document.body.append(image);

      await new Promise((resolve) => setTimeout(resolve, 500));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { ran: (window as any).ran, violations: violations.sort() };
    });

    expect(blocked).toEqual({ ran: undefined, violations: ["script-src-attr", "script-src-elem"] });
  });

  test("止めたものがあると Docs の右上で分かり、押すと中身が見える", async ({ page }) => {
    const viewer = page.getByRole("article", { name: "Document" });
    const notice = viewer.getByText("2 blocked");
    // コードの色付けや図も動かしたあとで、何も止めていないことを確かめる
    await expect(page.locator("diffs-container").first()).toBeVisible();
    await selectDocumentFromSidebar(page, "architecture");
    await expect(viewer).toContainText("Architecture");
    await page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).__zustandStore.getState().setDocContent("```mermaid\ngraph LR\n  A --> B\n```");
    });
    await expect(page.getByTitle("Zoom diagram")).toBeVisible();
    await expect(page.getByText(/\d+ blocked/)).toBeHidden();

    await page.evaluate(() => {
      for (let i = 0; i < 2; i++) {
        const script = document.createElement("script");
        script.textContent = "0";
        document.body.append(script);
      }
      return new FontFace("Blocked", "url(https://fonts.example.com/a.woff2)").load().catch(() => {});
    });

    await notice.click();
    await expect(viewer.getByRole("listitem")).toHaveText([/Script inline\s*script-src/, /Font https:\/\/fonts\.example\.com\/a\.woff2\s*font-src/]);

    // Docs を見ていない間は出さず、.html の文書でも、Docs に戻れば見える
    await page.getByRole("tab", { name: "Review" }).click();
    await expect(page.getByText("2 blocked")).toBeHidden();
    await openHtmlDocument(page, "<p>文書</p>");
    await expect(notice).toBeVisible();
  });

  test(".html の文書の中では、文書のスクリプトと、よそから読むスクリプトが動く", async ({ page }) => {
    await page.route("https://cdn.example.com/lib.js", (route) =>
      route.fulfill({ contentType: "text/javascript", body: "window.fromCdn = 'CDN';" }),
    );

    const frame = await openHtmlDocument(
      page,
      `<!doctype html>
      <script src="https://cdn.example.com/lib.js"></script>
      <p id="result">まだ</p>
      <script>
        addEventListener("DOMContentLoaded", () => {
          document.getElementById("result").textContent = window.fromCdn + " と文書のスクリプト";
        });
      </script>`,
    );

    await expect(frame.locator("#result")).toHaveText("CDN と文書のスクリプト");
  });

  test("背景を書いていない .html の文書は、白い背景に出る", async ({ page }) => {
    const frame = await openHtmlDocument(page, "<!doctype html><h1>背景を書いていない</h1>");
    await expect(frame.getByRole("heading", { level: 1 })).toHaveText("背景を書いていない");
    await expect(page.locator('iframe[title*="0007_html-view-mode.html"]')).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
  });

  test(".html の文書から、tasuki の画面には触れない", async ({ page }) => {
    const frame = await openHtmlDocument(
      page,
      `<!doctype html>
      <p id="result">まだ</p>
      <script>
        let result = "触れた";
        try { parent.document.title; } catch { result = "触れない"; }
        document.getElementById("result").textContent = result;
      </script>`,
    );

    await expect(frame.locator("#result")).toHaveText("触れない");
  });
});
