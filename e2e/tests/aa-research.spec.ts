import { test } from "@playwright/test";

// 差分の行が最初に描画されるまでの時間を測る。5 秒を超えたら経過を出す。
// aa-*.spec.ts は起動直後、zz-*.spec.ts は起動後に動く。
for (let i = 0; i < 8; i++) {
  test(`first line time ${i}`, async ({ page }) => {
    test.setTimeout(60_000);
    const t0 = Date.now();
    const out: string[] = [];
    const log = (s: string) => out.push(`${Date.now() - t0}ms ${s}`);
    page.on("console", (m) => { if (m.type() !== "info") log(`console.${m.type()}: ${m.text().slice(0, 200)}`); });
    page.on("pageerror", (e) => log(`pageerror: ${(e.stack ?? e.message).slice(0, 900)}`));
    page.on("requestfailed", (r) => log(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.on("response", (r) => { if (r.status() >= 400) log(`http ${r.status()}: ${r.url()}`); });
    page.on("worker", (w) => { log(`worker start`); w.on("close", () => log("worker closed")); });
    page.on("framenavigated", (f) => log(`navigated ${f.url()}`));
    let n = 0; let last = "";
    page.on("requestfinished", (r) => { n++; last = `${Date.now() - t0}ms ${r.url()}`; });
    await page.goto("/");
    await page.getByRole("heading", { level: 1 }).waitFor();
    log("heading visible");
    const ok = await page.locator("[data-line]").first().waitFor({ timeout: 40_000 }).then(() => true, () => false);
    const ms = Date.now() - t0;
    console.log(`\n@@@ ${test.info().file.split("/").pop()} ${i} at=${new Date(t0).toISOString().slice(14, 23)} firstLine=${ok ? ms : "NEVER"}ms requests=${n} last=${last}` + (ms > 4000 ? `\n${out.join("\n")}` : ""));
  });
}
