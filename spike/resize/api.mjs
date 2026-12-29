// 手元だけで動く、返事の決まった偽のAPI。本物の Claude Code に長い返事(表と横線入り)を描かせるため
import http from "node:http";
const text = Array.from({ length: 6 }, (_, i) => `## 見出し ${i + 1}\n\nこの段落は、横幅を変えたときの折り返しを見るための長い文です。端末の幅より長くなるように、同じような言葉を続けて書いています。`.concat(`\n\n| 項目 | 内容 | 状態 |\n|---|---|---|\n| resize | 横幅を変えたときの通知の順番 | 確認中 |\n| reflow | 折り返しの直し | 未確認 |\n\n---\n`)).join("\n");
const slow = Number(process.env.SLOW || 2);
http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", async () => {
  if (!q.url.includes("/v1/messages") || q.url.includes("count_tokens")) { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ input_tokens: 10, data: [] })); }
  const j = JSON.parse(b); const usage = { input_tokens: 10, output_tokens: 10 };
  const small = !j.stream || (j.max_tokens && j.max_tokens < 1000);
  if (!j.stream) { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: j.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage })); }
  r.writeHead(200, { "content-type": "text/event-stream" }); const s = (t, o) => r.write(`event: ${t}\ndata: ${JSON.stringify({ type: t, ...o })}\n\n`);
  s("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: j.model, content: [], stop_reason: null, usage } });
  s("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
  const out = small || !j.tools?.length ? "ok" : text; for (let i = 0; i < out.length; i += 12) { s("content_block_delta", { index: 0, delta: { type: "text_delta", text: out.slice(i, i + 12) } }); if (slow) await new Promise((f) => setTimeout(f, slow)); }
  s("content_block_stop", { index: 0 }); s("message_delta", { delta: { stop_reason: "end_turn" }, usage }); s("message_stop", {}); r.end(); }); }).listen(8787, "127.0.0.1", () => console.log("up"));
