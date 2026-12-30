import { test, expect, waitForAppReady } from "../fixtures/setup";

/** Helper to scope queries to the Inspector panel (right pane tabpanel). */
function inspectorPanel(page: import("@playwright/test").Page) {
  return page.locator('[role="tabpanel"][id="panel-inspector"]');
}

/** Click the Inspector tab and wait for method cards to load. */
async function openInspectorWithCards(page: import("@playwright/test").Page) {
  const inspectorTab = page.getByRole("tab", { name: "Inspector" });
  await inspectorTab.click();
  // Wait for mock analysis to complete — method names appear in cards
  const panel = inspectorPanel(page);
  await expect(panel.locator('[class*="methodName"]').first()).toBeVisible({ timeout: 5000 });
}

test.describe("UX7: Code Inspector", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
  });

  test("Inspector tab is visible in split mode right pane", async ({ page }) => {
    const inspectorTab = page.getByRole("tab", { name: "Inspector" });
    await expect(inspectorTab).toBeVisible();
  });

  test("clicking Inspector tab shows inspector panel with tabpanel", async ({ page }) => {
    const inspectorTab = page.getByRole("tab", { name: "Inspector" });
    await inspectorTab.click();
    await expect(inspectorTab).toHaveAttribute("aria-selected", "true");

    const panel = inspectorPanel(page);
    await expect(panel).toBeVisible();
  });

  test("method cards are displayed after analysis", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // Should show method names from mock data
    await expect(panel.locator('[class*="methodName"]')).toHaveCount(6);
  });

  test("method cards show change type badges", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // DiffViewer のほかは、新しく足した関数
    const addedBadges = panel.locator('[class*="changeAdded"]');
    expect(await addedBadges.count()).toBeGreaterThan(0);
  });

  test("clicking card header collapses/expands the card independently", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // Each card is a parent div that contains a cardHeader child.
    // Use cardHeader to locate cards, then go to parent.
    const firstCard = panel.locator('[class*="cardHeader"]').first().locator('..');
    const secondCard = panel.locator('[class*="cardHeader"]').nth(1).locator('..');

    const firstHeader = firstCard.locator('[class*="cardHeader"]');
    const firstDef = firstCard.locator('[class*="sectionTitle"]').filter({ hasText: "Definition" });
    const secondDef = secondCard.locator('[class*="sectionTitle"]').filter({ hasText: "Definition" });

    // Both initially expanded
    await expect(firstDef).toBeVisible();
    await expect(secondDef).toBeVisible();

    // Collapse first card — second card stays open
    await firstHeader.click();
    await expect(firstDef).not.toBeVisible();
    await expect(secondDef).toBeVisible();

    // Expand first card again — both visible
    await firstHeader.click();
    await expect(firstDef).toBeVisible();
    await expect(secondDef).toBeVisible();
  });

  test("callers section shows caller entries", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // At least one card has callers
    await expect(panel.locator('[class*="sectionTitle"]').filter({ hasText: "Callers" }).first()).toBeVisible();
    // DiffViewer is a caller of handleLineSelect
    await expect(panel.locator('[class*="callName"]').filter({ hasText: "DiffViewer()" }).first()).toBeVisible();
  });

  test("callees section shows callee entries", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // handleCommentSubmit has callees (formatLineRange)
    await expect(panel.locator('[class*="sectionTitle"]').filter({ hasText: "Callees" }).first()).toBeVisible();
    await expect(panel.locator('[class*="callName"]').filter({ hasText: "formatLineRange()" }).first()).toBeVisible();
  });

  test("clicking a caller/callee opens code preview modal", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // Click on a callee item (formatLineRange)
    const calleeItem = panel.locator('[class*="callItemClickable"]').filter({ hasText: "formatLineRange()" }).first();
    await expect(calleeItem).toBeVisible();
    await calleeItem.click();

    // Modal should appear (it's rendered at the page level, not inside the panel)
    const modal = page.getByRole("dialog", { name: "Code preview" });
    await expect(modal).toBeVisible();

    // Modal should show function name and file path in the header
    await expect(modal.locator('[class*="funcName"]')).toContainText("formatLineRange()");
    await expect(modal.locator('[class*="location"]')).toContainText("format-helpers.ts");
  });

  test("code preview modal shows code with pre block", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // Click on copyToClipboard callee (inside handleCopyComment card)
    const calleeItem = panel.locator('[class*="callItemClickable"]').filter({ hasText: "copyToClipboard()" }).first();
    await calleeItem.click();

    const modal = page.getByRole("dialog", { name: "Code preview" });
    await expect(modal).toBeVisible();

    // Should contain a <pre> block with code
    const codeBlock = modal.locator("pre");
    await expect(codeBlock).toBeVisible({ timeout: 5000 });
  });

  test("code preview modal highlights the target line", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    const calleeItem = panel.locator('[class*="callItemClickable"]').filter({ hasText: "formatLineRange()" }).first();
    await calleeItem.click();

    const modal = page.getByRole("dialog", { name: "Code preview" });
    await expect(modal).toBeVisible();

    // Wait for code to load
    await expect(modal.locator("pre")).toBeVisible({ timeout: 5000 });

    // Check that a line is highlighted
    const highlightedLine = modal.locator('[data-highlight="true"]');
    await expect(highlightedLine).toBeVisible();
  });

  test("呼び出し元を1段ずつたどれ、呼んでいる行が highlight される", async ({ page }) => {
    await openInspectorWithCards(page);
    // formatLineRange のカードの呼び出し元から始める
    await inspectorPanel(page)
      .locator('[class*="cardHeader"]')
      .filter({ hasText: "formatLineRange()" })
      .locator("..")
      .getByRole("button", { name: "DiffViewer()" })
      .click();

    const modal = page.getByRole("dialog", { name: "Code preview" });
    const highlighted = modal.locator('[data-highlight="true"]');
    await expect(highlighted).toHaveText(/const range = formatLineRange\(/);

    await modal.getByRole("button", { name: "App()" }).click();
    await expect(modal.locator('[class*="funcName"]')).toHaveText("App()");
    await expect(highlighted).toHaveText(/<DiffViewer \/>/);
    await expect(modal.getByText("No callers found")).toBeVisible();

    // 道の名前を押すと、その段に戻る
    const trail = modal.getByRole("navigation", { name: "Caller trail" });
    await expect(trail).toHaveText("formatLineRange←DiffViewer←App");
    await trail.getByRole("button", { name: "DiffViewer" }).click();
    await expect(highlighted).toHaveText(/const range = formatLineRange\(/);
  });

  test("空の行でも、行番号が次の行と重ならない", async ({ page }) => {
    await openInspectorWithCards(page);
    await inspectorPanel(page)
      .locator('[class*="callItemClickable"]')
      .filter({ hasText: "copyToClipboard()" })
      .first()
      .click();

    const lines = page.getByRole("dialog", { name: "Code preview" }).locator(".line");
    await expect(lines.first()).toBeVisible();
    const heights = await lines.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThan(15);
  });

  test("code preview modal closes on Escape", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    const calleeItem = panel.locator('[class*="callItemClickable"]').filter({ hasText: "formatLineRange()" }).first();
    await calleeItem.click();

    const modal = page.getByRole("dialog", { name: "Code preview" });
    await expect(modal).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(modal).not.toBeVisible();
  });

  test("code preview modal closes on backdrop click", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    const calleeItem = panel.locator('[class*="callItemClickable"]').filter({ hasText: "formatLineRange()" }).first();
    await calleeItem.click();

    const modal = page.getByRole("dialog", { name: "Code preview" });
    await expect(modal).toBeVisible();

    // Click on the backdrop (top-left corner of the modal overlay)
    await modal.click({ position: { x: 5, y: 5 } });
    await expect(modal).not.toBeVisible();
  });

  test("method count is shown in header", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);

    // mockInspectorResults の6件
    await expect(panel.locator('[class*="progressInfo"]')).toContainText("6 method");
  });

  test("図の箱を押すと、つながる相手が光り、カードが出る", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);
    const map = panel.getByRole("group", { name: "Change map" });
    await expect(map.getByRole("button")).toHaveCount(6);
    await expect(map.getByText("No links to other changes found")).toBeVisible();

    // 閉じたカードも、図から押すと開く
    const card = panel.locator('[class*="cardHeader"]').filter({ hasText: "formatLineRange()" }).locator("..");
    await card.locator('[class*="cardHeader"]').click();
    await expect(card.getByText("Definition")).not.toBeVisible();

    const box = map.getByRole("button", { name: "formatLineRange" });
    await box.click();
    await expect(box).toHaveAttribute("aria-current", "true");
    await expect(map.locator('[class*="edgeActive"]')).toHaveCount(1);
    await expect(map.locator('button[class*="near"]')).toHaveText(["handleCommentSubmit", "formatLineRange"]);
    await expect(card.getByText("Definition")).toBeInViewport();
    // カードを動かしても、図は見えたまま
    await expect(box).toBeInViewport();
  });

  test("変わっていない関数を間にはさんだつながりも、点線で出る", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);
    const map = panel.getByRole("group", { name: "Change map" });
    const mark = map.getByText("+1", { exact: true });
    await expect(mark).toHaveAttribute("title", "Through unchanged: FileSection");
    await expect(panel.getByText("Dashed: linked through up to 2 unchanged functions.")).toBeVisible();

    // 印の先の DiffViewer まで光る
    await map.getByRole("button", { name: "formatFilePath" }).click();
    await expect(map.locator('[class*="edgeActive"][class*="through"]')).toHaveCount(2);
    await expect(map.locator('button[class*="near"]')).toHaveText(["DiffViewer", "formatFilePath"]);
  });

  test("調べきれなかった関数があると、そう出る", async ({ page }) => {
    await openInspectorWithCards(page);
    await page.evaluate(async () => {
      const path = "/src/store/inspectorStore.ts";
      const { useInspectorStore } = await import(/* @vite-ignore */ path);
      const methods = useInspectorStore.getState().methods;
      useInspectorStore.setState({
        methods: methods.map((m: object, i: number) => ({ ...m, has_unchecked_users: i < 4 })),
      });
    });
    await expect(inspectorPanel(page).getByText("Some dashed links may be missing.")).toContainText(
      "DiffViewer, handleLineSelect, handleCommentSubmit and 1 more",
    );
  });

  test("プロジェクトの読み込みを待つ間は、待っていると分かる", async ({ page }) => {
    await openInspectorWithCards(page);
    const header = inspectorPanel(page).locator('[class*="header"]').first();
    const setProgress = (done: number, total: number) =>
      page.evaluate(async (progress) => {
        const path = "/src/store/inspectorStore.ts";
        const { useInspectorStore } = await import(/* @vite-ignore */ path);
        useInspectorStore.setState({ analyzing: true, progress });
      }, { done, total });

    await setProgress(0, 0);
    await expect(header).toContainText("Loading the project...");
    await setProgress(2, 5);
    await expect(header).toContainText("2/5");
    // TypeScript の関数は調べ終わり、Rust の読み込みを待っている
    await setProgress(5, 5);
    await expect(header).toContainText("Loading the project...");
  });

  test("調べるのに失敗したら、Retry でもう一度調べられる", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);
    await page.evaluate(async () => {
      const path = "/src/store/inspectorStore.ts";
      const { useInspectorStore } = await import(/* @vite-ignore */ path);
      useInspectorStore.setState({ methods: [], error: "LSP error: rust-analyzer stopped" });
    });
    await expect(panel.getByRole("alert")).toContainText("rust-analyzer stopped");

    await panel.getByRole("button", { name: "Retry" }).click();
    await expect(panel.locator('[class*="methodName"]').first()).toBeVisible();
    await expect(panel.getByRole("alert")).toBeHidden();
  });

  test("カードの見出しを押すと、図の箱が選ばれる", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);
    await panel.locator('[class*="cardHeader"]').filter({ hasText: "handleLineSelect()" }).click();
    await expect(panel.getByRole("group", { name: "Change map" }).locator('[aria-current="true"]')).toHaveText(
      "handleLineSelect",
    );
  });

  test("図に出ない変更の一覧から、差分のファイルへ動ける", async ({ page }) => {
    await openInspectorWithCards(page);
    const panel = inspectorPanel(page);
    const list = panel.locator("details");
    const row = list.getByRole("button").filter({ hasText: "src/styles/tokens.css" });
    await expect(row).toBeHidden();

    // 閉じていても、件数は見える
    await list.getByText("Other changes (10 files)").click();
    await expect(row).toContainText("+11-3");
    // 関数の外で変わった import の2行だけを数える
    await expect(
      list.getByRole("button").filter({ hasText: "src/components/DiffViewer.tsx" }),
    ).toHaveText("Msrc/components/DiffViewer.tsx+2");

    await row.click();
    await expect(page.getByRole("treeitem", { name: /tokens\.css/ })).toHaveAttribute("aria-selected", "true");
  });
});
