import { createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import theme from "shiki/themes/github-dark.mjs";
import ts from "shiki/langs/typescript.mjs";
import rust from "shiki/langs/rust.mjs";
import json from "shiki/langs/json.mjs";
const log = globalThis.print ?? console.log;
const samples = {
  typescript: ["const a = 2; // plain", "// line", "  // indented", "/* block */ const b = 1;", "foo(); // 値"],
  rust: ["let a = 2; // plain", "// line", "/// doc"],
};
for (const target of ["auto", "ES2025", "ES2024", "ES2018"]) {
  try {
    const h = createHighlighterCoreSync({ themes: [theme], langs: [ts, rust, json], engine: createJavaScriptRegexEngine({ target }) });
    for (const [lang, lines] of Object.entries(samples))
      for (const code of lines) log(`${target} ${lang}: ` + h.codeToTokens(code, { lang, theme: "github-dark" }).tokens[0].map((t) => `${t.content}[${t.color}]`).join(""));
  } catch (e) { log(`${target} ERR ${e}`); }
}
const probe = (name, f) => { let r; try { r = JSON.stringify(f()); } catch (e) { r = "ERR " + e; } log(`probe ${name}: ${r}`); };
const s = "const a = 2; // plain";
probe("optional", () => { const r = /(^[\t ]+)?((\/\/)(?:\s*((@)internal)(?=\s|$))?)/dgv; r.lastIndex = 12; const m = r.exec(s); return m && [m.index, m[0]]; });
probe("optional-nov", () => { const r = /(^[\t ]+)?((\/\/)(?:\s*((@)internal)(?=\s|$))?)/dg; r.lastIndex = 12; const m = r.exec(s); return m && [m.index, m[0]]; });
probe("simple", () => { const r = /(\/\/)/dgv; r.lastIndex = 12; const m = r.exec(s); return m && [m.index, m[0]]; });
