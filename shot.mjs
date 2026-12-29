import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { webkit } = createRequire(process.env.PW + "/")("playwright");
const b = await webkit.launch(); const page = await b.newPage({ viewport: { width: 1200, height: 420 } });
page.on("crash", () => console.log("CRASH")); page.on("pageerror", (e) => console.log("PAGEERR", e.message)); page.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text()));
await page.goto("http://localhost:1420/"); await page.getByRole("heading", { level: 1 }).waitFor(); await page.waitForTimeout(1500);
await page.evaluate(() => {
  const line = (n) => `const value${n} = ${n}; // 値 ${n} の説明\n`;
  const before = Array.from({ length: 12 }, (_, i) => line(i + 1)); const after = before.map((l, i) => (i === 5 ? l.replace("= 6", "= 600") : l));
  const same = (n) => ({ origin: " ", old_lineno: n, new_lineno: n, content: before[n - 1] });
  window.__zustandStore.getState().setDiffResult({ files: [{ file: { path: "src/values.ts", old_path: null, status: "modified", additions: 1, deletions: 1, is_binary: false, is_generated: false }, hunks: [{ header: "@@ -3,7 +3,7 @@", old_start: 3, old_lines: 7, new_start: 3, new_lines: 7, lines: [3, 4, 5].map(same).concat([{ origin: "-", old_lineno: 6, new_lineno: null, content: before[5] }, { origin: "+", old_lineno: null, new_lineno: 6, content: after[5] }], [7, 8, 9].map(same)) }], old_content: before.join(""), new_content: after.join("") }], stats: { files_changed: 1, additions: 1, deletions: 1 } });
});
await page.waitForTimeout(3000);
const s = (await page.screenshot()).toString("base64");
for (let i = 0; i * 4000 < s.length; i++) console.log(`SHOT:${process.argv[2]}:${i}:${s.slice(i * 4000, (i + 1) * 4000)}`);
console.log("webkit", b.version(), "DONE"); await b.close();
