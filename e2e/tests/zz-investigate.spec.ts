import { test, expect, waitForAppReady } from "../fixtures/setup";

for (const base of ["http://localhost:1420/", "http://localhost:4173/tasuki/app/"]) {
  test(`worker と、All → Staged → Expand の表示: ${base}`, async ({ page }) => {
    page.on("console", (m) => console.log(base, "console", m.type(), m.text().slice(0, 300)));
    page.on("pageerror", (e) => console.log(base, "pageerror", e.message.slice(0, 300)));
    page.on("worker", (w) => console.log(base, "worker", w.url()));
    page.on("requestfailed", (r) => console.log(base, "failed", r.url(), r.failure()?.errorText));
    await page.goto(base);
    await waitForAppReady(page);
    const diff = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
    await expect(diff.getByText("handleLineSelect", { exact: true }).first()).toBeVisible();
    console.log(base, "workers", page.workers().length);
    await page.getByRole("button", { name: "Staged", exact: true }).click();
    await page.waitForTimeout(3000);
    console.log(base, "after staged", await diff.getByText("handleLineSelect").count());
    await page.getByRole("button", { name: /Expand/ }).first().click();
    await page.waitForTimeout(3000);
    console.log(base, "after expand", await diff.getByText("handleLineSelect").count(), await diff.getByText("handleClick").count());
  });
}
