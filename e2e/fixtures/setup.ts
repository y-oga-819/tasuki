import { test as base, expect, type Page } from "@playwright/test";

/** クリップボードを使える権限を付けたテストの土台 */
export const test = base.extend({
  context: async ({ browser }, use) => {
    const context = await browser.newContext({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    const page = await context.newPage();
    await use(page);
  },
});

export { expect };

/** 画面の見出しが出て、.loading-spinner が消えるまで待つ */
export async function waitForAppReady(page: Page): Promise<void> {
  await page.getByRole("heading", { level: 1 }).waitFor({ state: "visible" });
  await page
    .locator(".loading-spinner")
    .waitFor({ state: "hidden" })
    .catch(() => {});
}

/**
 * 指定したファイルの行で、コメントの入力欄を開く。
 *
 * 「+」ボタンを押して開く操作は ux2 のテストで確かめている。ここでは
 * `setCommentFormTarget` を呼び、ストアから直接開く。
 */
export async function openCommentForm(
  page: Page,
  filePath: string,
  lineNumber: number,
  side: "additions" | "deletions" = "additions",
): Promise<void> {
  await page.evaluate(
    ({ filePath, lineNumber, side }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const store = (window as any).__zustandStore;
      if (!store) throw new Error("Zustand store not exposed on window");
      store.getState().setCommentFormTarget({
        filePath,
        range: { line_start: lineNumber, start_side: side, line_end: lineNumber, end_side: side },
      });
    },
    { filePath, lineNumber, side },
  );
}

/** ストアから直接、レビューのスレッドを足す。 */
export async function addCommentViaStore(
  page: Page,
  opts: {
    filePath: string;
    lineStart: number;
    lineEnd: number;
    body: string;
    codeSnippet?: string;
  },
): Promise<void> {
  await page.evaluate(
    ({ filePath, lineStart, lineEnd, body, codeSnippet }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const store = (window as any).__zustandStore;
      if (!store) throw new Error("Zustand store not exposed on window");
      store.getState().addThread(filePath, {
        id: crypto.randomUUID(),
        file_path: filePath,
        line_start: lineStart,
        start_side: "additions",
        line_end: lineEnd,
        end_side: "additions",
        code_snippet: codeSnippet ?? "",
        body,
        type: "comment",
        created_at: Date.now(),
        author: "human",
      });
    },
    opts,
  );
}

/** 閉じているサイドバーの欄を、見出しをクリックして開く。 */
export async function expandSidebarSection(
  page: Page,
  sectionName: string,
): Promise<void> {
  const heading = page.getByRole("heading", { level: 3 }).filter({ hasText: sectionName });
  await expect(heading).toBeVisible();
  await heading.click();
}

/** サイドバーでドキュメントを選ぶ。Documents の欄が閉じていれば、先に開く。 */
export async function selectDocumentFromSidebar(
  page: Page,
  docName: string,
): Promise<void> {
  const docItem = page.locator("li.file-item").filter({ hasText: docName });
  const isVisible = await docItem.first().isVisible().catch(() => false);
  if (!isVisible) {
    await expandSidebarSection(page, "Documents");
  }
  await expect(docItem.first()).toBeVisible();
  await docItem.first().click();
}
/**
 * 入力欄に文字を入れ、「Add Comment」ボタンを dispatchEvent で押す。
 *
 * Pierre の <diffs-container> の Shadow DOM がポインターのイベントを受け取るため、
 * Playwright の click() ではボタンを押せない。dispatchEvent("click") なら、
 * ボタンの処理が直接動く。Ctrl+Enter を使うより、実際の操作に近い。
 */
export async function submitCommentForm(
  page: Page,
  body: string,
): Promise<void> {
  const textarea = page.getByPlaceholder("Write a review comment...");
  await expect(textarea).toBeVisible();
  await textarea.fill(body);

  const submitBtn = page.getByRole("button", { name: /Add Comment/ });
  await expect(submitBtn).toBeEnabled();
  await submitBtn.dispatchEvent("click");
}

/**
 * ファイルの中身を書き換えた差分に差し替える。
 *
 * AI がファイルを直したあとの「更新」と同じ順序 (読み込み中 → 新しい差分) を、
 * store 経由で再現する。
 */
export async function refreshWithEditedFile(
  page: Page,
  opts: { filePath: string; from: string; to: string },
): Promise<void> {
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (window as any).__zustandStore.getState().setIsLoading(true);
  });
  await page.locator("[data-file-path]").first().waitFor({ state: "detached" });

  await page.evaluate(({ filePath, from, to }) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const state = (window as any).__zustandStore.getState();
    const diffResult = structuredClone(state.diffResult);
    const target = diffResult.files.find(
      (f: { file: { path: string } }) => f.file.path === filePath,
    );
    if (!target) throw new Error(`File not found in the mock diff: ${filePath}`);
    target.new_content = target.new_content.replaceAll(from, to);
    state.setDiffResult(diffResult);
    state.setIsLoading(false);
  }, opts);
}
