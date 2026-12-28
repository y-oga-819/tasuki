import { test, expect, waitForAppReady, selectDocumentFromSidebar } from "../fixtures/setup";
test.describe.configure({ mode: "parallel" });
for (let i = 0; i < 150; i++) {
  test(`文書を選ぶ ${i}`, async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __ev: string[] };
      w.__ev = [];
      for (const t of ["mousedown", "mouseup", "click"])
        document.addEventListener(t, (e) => {
          const el = e.target as HTMLElement;
          w.__ev.push(`${Math.round(performance.now())} ${t} ${el.tagName}.${el.className} "${(el.textContent ?? "").slice(0, 40)}" y=${(e as MouseEvent).clientY}`);
        }, true);
    });
    await page.goto("/");
    await waitForAppReady(page);
    await selectDocumentFromSidebar(page, "architecture");
    const ok = await expect(page.getByRole("article", { name: "Document" })).toBeVisible({ timeout: 3000 }).then(() => true, () => false);
    if (!ok) {
      console.log(`INV ${i} FAIL`, JSON.stringify(await page.evaluate(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const s = (window as any).__zustandStore.getState();
        return { now: Math.round(performance.now()), mode: s.rightPaneMode, doc: s.selectedDoc, loading: s.isLoading, ev: (window as any).__ev };
      })));
    }
    expect(ok).toBe(true);
  });
}
