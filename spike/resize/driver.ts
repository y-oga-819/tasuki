// 調査用。CI の中だけで main.tsx から読み込む。
// 本物の TerminalManager を、ドラッグと同じように 1 フレームずつ幅を変えて動かし、
// 端末の幅と、最後に PTY へ届いた幅が同じかを記録する。
import { TerminalManager } from "../../src/components/TerminalManager";
import * as api from "../../src/utils/tauri-api";
import { invoke } from "@tauri-apps/api/core";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => requestAnimationFrame(r));
const log = (line: string) => invoke("spike_log", { line });

export async function run() {
  await wait(3000);
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:0;top:0;height:600px;width:900px;z-index:99999;background:#0d1117";
  document.body.appendChild(box);
  const m = new TerminalManager();
  await m.init(box);
  new ResizeObserver(() => m.fit()).observe(box);
  await wait(2500);
  const cols = () => (m as unknown as { term: { cols: number } }).term.cols;
  await log(`ready cols=${cols()} raf=${await Promise.race([frame().then(() => "ok"), wait(1000).then(() => "stopped")])}`);

  const drag = async (name: string, rounds: number, frames: number, busy: number) => {
    for (let i = 0; i < rounds; i++) {
      const [a, b] = i % 2 ? [500, 900] : [900, 500];
      for (let f = 1; f <= frames; f++) {
        box.style.width = `${a + ((b - a) * f) / frames}px`;
        await frame();
        // 差分の描き直しなどで、画面側の処理が詰まったときのまね
        if (busy) { const t = performance.now(); while (performance.now() - t < busy); }
      }
      await wait(200);
      await log(`end ${name} ${i} term=${cols()}`);
    }
  };
  await drag("shell", 60, 30, 0);
  await drag("shell-busy", 40, 30, 30);
  await api.writeTerminal("claude\r");
  await wait(8000);
  await drag("claude", 60, 30, 0);
  await drag("claude-busy", 40, 30, 30);

  // 続けて打った字の順番
  for (let i = 0; i < 1000; i++) api.writeTerminal(`\u0000T${i}`).catch(() => {});
  await wait(1500);
  await log("done");
}
void run().catch((e) => log(`error ${e}`));
