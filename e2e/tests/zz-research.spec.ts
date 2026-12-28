import { test } from "@playwright/test";

// 差分の行と「+」ボタンの状態を、ブラウザと @pierre/diffs の版ごとに記録する。
for (let i = 0; i < 2; i++) {
  test(`research ${i}`, async ({ page, browser }) => {
    test.setTimeout(60_000);
    const t0 = Date.now();
    const out: string[] = [];
    const log = (s: string) => out.push(`${Date.now() - t0}ms ${s}`);
    page.on("console", (m) => { if (m.type() !== "info" && m.type() !== "debug") log(`console.${m.type()}: ${m.text().slice(0, 700)}`); });
    page.on("pageerror", (e) => log(`pageerror: ${(e.stack ?? e.message).slice(0, 1200)}`));
    page.on("requestfailed", (r) => log(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
    page.on("worker", (w) => { log("worker start"); w.on("close", () => log("worker closed")); });
    await page.goto("/");
    await page.getByRole("heading", { level: 1 }).waitFor();
    const line = page.locator("[data-line]").first();
    const ok = await line.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    const ms = Date.now() - t0;
    await page.waitForTimeout(3000);
    const info = await page.evaluate(() => [...document.querySelectorAll("diffs-container")].slice(0, 2).map((c) => {
      const r = c.shadowRoot;
      return { lines: r?.querySelectorAll("[data-line]").length, h: c.getBoundingClientRect().height,
        tags: [...(r?.children ?? [])].map((e) => e.tagName + [...e.attributes].map((a) => ` ${a.name}=${a.value.slice(0, 40)}`).join("")),
        err: r?.querySelector("[data-error-wrapper]")?.textContent?.slice(0, 900) };
    }));
    let plus = "-";
    if (ok) {
      await line.hover();
      plus = await page.evaluate(() => {
        const btn = [...document.querySelectorAll("diffs-container button")].find((b) => b.textContent === "+" && b.getClientRects().length > 0) as HTMLElement | undefined;
        if (!btn) return "no button";
        const b = btn.getBoundingClientRect();
        const c = btn.closest("diffs-container")!;
        const slot = c.shadowRoot!.querySelector("[data-gutter-utility-slot]") as HTMLElement;
        const rect = (e: Element) => { const q = e.getBoundingClientRect(); return `${q.left.toFixed(0)},${q.top.toFixed(0)} ${q.width.toFixed(0)}x${q.height.toFixed(0)}`; };
        const name = (e?: Element | null) => e ? e.tagName + [...e.attributes].filter((a) => a.name.startsWith("data-")).map((a) => `[${a.name}]`).join("") : "null";
        const hits = [0.1, 0.3, 0.5, 0.7, 0.9].map((f) => {
          const x = b.left + b.width * f, y = b.top + b.height / 2;
          const o = document.elementFromPoint(x, y);
          return `${f}:${name(o)}>${name(c.shadowRoot!.elementFromPoint(x, y))}`;
        });
        const cell = slot.parentElement!; const gutter = cell.parentElement!; const cs = (e: Element) => { const s = getComputedStyle(e); return `z=${s.zIndex} pos=${s.position} ov=${s.overflow} ct=${s.contain} disp=${s.display} cv=${s.contentVisibility}`; };
        return JSON.stringify({ btn: rect(btn), slot: rect(slot), cell: rect(cell), gutter: rect(gutter), content: rect(gutter.nextElementSibling!), hits, cellCs: cs(cell), gutterCs: cs(gutter), contentCs: cs(gutter.nextElementSibling!), codeCs: cs(gutter.parentElement!) });
      });
    }
    console.log(`\n@@@ ${browser.browserType().name()} ${browser.version()} firstLine=${ok ? ms : "NEVER"}ms\n@@@ info ${JSON.stringify(info)}\n@@@ plus ${plus}\n@@@ log ${ok ? out.filter((l) => l.includes("error")).slice(0, 4).join(" | ").slice(0, 400) : "\n" + out.join("\n")}\n@@@ end`);
  });
}
