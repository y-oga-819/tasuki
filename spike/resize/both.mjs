// 同じ記録を xterm.js と libghostty-vt(wasm) に流し、最後の画面を行ごとに比べる
import fs from "node:fs"; import xt from "@xterm/headless"; import { Ghostty } from "ghostty-web";
const mod = await WebAssembly.compile(fs.readFileSync("node_modules/ghostty-web/dist/ghostty-vt.wasm")); let mem;
const inst = await WebAssembly.instantiate(mod, { env: { log: () => {} } }); const G = new Ghostty(inst);
for (const spec of process.argv.slice(2)) { const [file, k = "0"] = spec.split(":"); const ev = JSON.parse(fs.readFileSync(file));
  const x = new xt.Terminal({ cols: ev[0][1], rows: 30, allowProposedApi: true, scrollback: 5000 }), g = G.createTerminal(ev[0][1], 30, { scrollbackLimit: 5000 });
  const last = ev.map((e) => e[0]).lastIndexOf("resize"); let mid = 0, midG = 0, n = 0;
  const X = () => { const b = x.buffer.active; return Array.from({ length: 30 }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true).trimEnd() ?? ""); };
  const Gs = () => { g.update(); const v = g.getViewport(); return Array.from({ length: 30 }, (_, y) => Array.from({ length: g.cols }, (_, c) => { const q = v[y * g.cols + c]; return q.width === 0 ? "" : q.codepoint ? String.fromCodePoint(q.codepoint) : " "; }).join("").trimEnd()); };
  const broken = (L, w) => L.filter((s) => /^─+/.test(s) && !/^─+$/.test(s) || (/^─+$/.test(s) && s.length < w - 1)).length;
  for (let i = 1; i < ev.length; i++) { const e = ev[i];
    if (e[0] === "resize") { const c = e[1] + (i === last ? +k : 0); x.resize(c, 30); g.resize(c, 30); n++; mid += broken(X(), c) > 0; midG += broken(Gs(), c) > 0; }
    else if (e[0] === "data") { const d = Buffer.from(e[1], "base64"); await new Promise((r) => x.write(d, r)); g.write(new Uint8Array(d)); } }
  const a = X(), b = Gs(); let diff = 0; for (let i = 0; i < 30; i++) if (a[i] !== b[i]) { diff++; if (diff < 4) console.log("  x|" + a[i].slice(0, 70) + "\n  g|" + b[i].slice(0, 70)); }
  console.log(`${spec}: 違う行=${diff}/30 崩れた横線(最後) xterm=${broken(a, x.cols)} ghostty=${broken(b, x.cols)} | 幅を変えた直後(描き直し前)に崩れた回数 xterm=${mid} ghostty=${midG} / ${n}`); }
