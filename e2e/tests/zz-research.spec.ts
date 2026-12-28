import { test } from "@playwright/test";

for (const q of ["", "?nopool", "?novirt", "?nopool&novirt"]) {
  test(`research [${q}]`, async ({ page }) => {
    const out: string[] = [];
    page.on("console", (m) => out.push(`console.${m.type()}: ${m.text().slice(0, 600)}`));
    page.on("pageerror", (e) => out.push(`pageerror: ${(e.stack ?? e.message).slice(0, 900)}`));
    page.on("requestfailed", (r) => out.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.on("response", (r) => { if (r.status() >= 400) out.push(`http ${r.status()}: ${r.url()}`); });
    page.on("worker", (w) => { out.push(`worker: ${w.url()}`); w.on("close", () => out.push("worker closed")); });
    await page.goto("/" + q);
    await page.waitForTimeout(5000);
    const info = await page.evaluate(() => [...document.querySelectorAll("diffs-container")].map((c) => {
      const r = c.shadowRoot;
      const b = c.getBoundingClientRect();
      const p = c.parentElement!.parentElement!.getBoundingClientRect();
      return {
        lines: r?.querySelectorAll("[data-line]").length, h: b.height, w: b.width, rootH: p.height, top: b.top,
        tags: [...(r?.children ?? [])].map((e) => `${e.tagName}${[...e.attributes].map((a) => ` ${a.name}=${a.value.slice(0, 60)}`).join("")}`),
        pre: r?.querySelector("pre")?.outerHTML.slice(0, 500), err: r?.querySelector("[data-error-wrapper]")?.textContent?.slice(0, 600),
      };
    }));
    console.log(`@@@ [${q}] ${JSON.stringify(info, null, 1)}\n${[...new Set(out)].join("\n")}\n@@@ end`);
  });
}
