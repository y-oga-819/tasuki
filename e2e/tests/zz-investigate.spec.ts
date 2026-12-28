import { test, expect, waitForAppReady, refreshWithEditedFile } from "../fixtures/setup";

const filePath = "src/components/DiffViewer.tsx";

for (const wait of [0, 3000]) {
  test(`切り替え前に ${wait}ms 待つ`, async ({ page }) => {
    await page.goto("/");
    await waitForAppReady(page);
    const diff = page.locator(`[data-file-path="${filePath}"]`);
    const token = diff.getByText("handleLineSelect", { exact: true }).first();
    await expect(token).toBeVisible();
    console.log(`INV ${wait} html@0`, await token.evaluate((e) => e.parentElement!.outerHTML.slice(0, 260)));
    await page.waitForTimeout(wait);
    console.log(`INV ${wait} html@wait`, await token.evaluate((e) => e.parentElement!.outerHTML.slice(0, 260)));

    await refreshWithEditedFile(page, { filePath, from: "handleLineSelect", to: "handleLinePick" });
    await page.waitForTimeout(2000);
    console.log(`INV ${wait} refresh old`, await diff.getByText("handleLineSelect").count(), "new", await diff.getByText("handleLinePick").count());

    await page.reload();
    await waitForAppReady(page);
    await expect(token).toBeVisible();
    await page.waitForTimeout(wait);
    await page.getByRole("button", { name: "Staged", exact: true }).click();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Expand", exact: true }).first().click();
    await page.waitForTimeout(1000);
    console.log(`INV ${wait} staged+expand old`, await diff.getByText("handleLineSelect").count());
  });
}
