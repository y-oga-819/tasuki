// 端末からの返事も含めて、本物の Claude Code と xterm.js / libghostty-vt を双方向につなぐ。遅れも入れられる
import fs from "node:fs"; import pty from "node-pty"; import xt from "@xterm/headless"; import u11 from "@xterm/addon-unicode11"; import { Ghostty } from "ghostty-web";
const o = Object.assign({ eng: "xterm", id: "xterm.js(6.0.0)", mode: "classic", steps: [[100], [70]], notify: 0, out: 0, gap: 40, msg: true, tp: "" }, JSON.parse(process.argv[2] || "{}"));
const inst = await WebAssembly.instantiate(await WebAssembly.compile(fs.readFileSync("node_modules/ghostty-web/dist/ghostty-vt.wasm")), { env: { log: () => {} } }); const G = new Ghostty(inst);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const C0 = o.steps[0][0], R = 30;
const env = { HOME: "/home/user/lab/cc/home", PATH: process.env.PATH, LANG: "C.UTF-8", COLORTERM: "truecolor", ANTHROPIC_API_KEY: "placeholder-key-000", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", IS_SANDBOX: "1", ANTHROPIC_BASE_URL: "http://127.0.0.1:8787", NO_PROXY: "127.0.0.1" };
if (o.mode === "classic") env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = "1"; if (o.tp) env.TERM_PROGRAM = o.tp;
const x = new xt.Terminal({ cols: C0, rows: R, allowProposedApi: true, scrollback: 10000, ...(o.opt || {}) }); x.loadAddon(new u11.Unicode11Addon()); x.unicode.activeVersion = "11";
const g = G.createTerminal(C0, R, { scrollbackLimit: 10000 });
const p = pty.spawn("claude", [], { name: "xterm-256color", cols: C0, rows: R, cwd: "/home/user/lab/cc/repo", env });
x.onData((d) => { if (!/^\x1bP>\|/.test(d)) p.write(d); });
let bytes = 0; p.onData((d) => { bytes += d.length; if (d.includes("\x1b[>0q")) p.write(`\x1bP>|${o.id}\x1b\\`); setTimeout(() => { x.write(d); g.write(d); }, o.out); });
await wait(4500); if (o.msg) { p.write("hi"); await wait(400); p.write("\r"); await wait(5000); }
const N = o.steps.length - 1; let k = 0; for (const [c] of o.steps.slice(1)) { k++; if (o.lastOnly && k < N) { x.resize(c, R); g.resize(c, R); await wait(o.gap); continue; } x.resize(c, R); g.resize(c, R); if (o.notify) setTimeout(() => p.resize(c, R), o.notify); else p.resize(c, R); await wait(o.gap); }
await wait(2500);
const X = () => { const b = x.buffer.active; return Array.from({ length: b.length }, (_, i) => (b.getLine(i).isWrapped ? "↪" : "|") + b.getLine(i).translateToString(true)); };
const Gs = () => { g.update(); const v = g.getViewport(); return Array.from({ length: R }, (_, y) => "|" + Array.from({ length: g.cols }, (_, c) => { const q = v[y * g.cols + c]; return q.width === 0 ? "" : q.codepoint ? String.fromCodePoint(q.codepoint) : " "; }).join("").trimEnd()); };
const row = (v, off, n) => Array.from({ length: n }, (_, c) => { const q = v[off + c]; return !q || q.width === 0 ? "" : q.codepoint ? String.fromCodePoint(q.codepoint) : " "; }).join("").trimEnd();
const gl = Array.from({ length: g.getScrollbackLength() }, (_, i) => row(g.getScrollbackLine(i) ?? [], 0, g.cols)).concat(Gs().map((l) => l.slice(1)));
const xl = X().map((l) => l.slice(1));
// 罫線の一部だけの行: 折り返された線の切れはし
const frag = (L) => L.filter((l) => /^[─┤┐┘│]*[┤┐┘]$/.test(l.trim()) || (/^─+$/.test(l) && l.length < (o.eng, x.cols) - 0 && l.length > 0)).length;
const head = (L) => L.filter((l) => /見出し \d/.test(l)).length;
console.log(`${o.label || ""} ${o.mode} 通知${o.steps.length - 1}回 | xterm: 線の切れはし${frag(xl)} 見出し${head(xl)}(正しくは6) 行${xl.length} | ghostty: 切れはし${frag(gl)} 見出し${head(gl)} 行${gl.length}`);
fs.writeFileSync(process.argv[3] + ".x", xl.join("\n")); fs.writeFileSync(process.argv[3] + ".g", gl.join("\n")); if (0) console.log(xl.slice(-Number(process.argv[3])).join("\n")); process.exit(0);
