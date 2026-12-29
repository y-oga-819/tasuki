import { TerminalManager } from "@src/components/TerminalManager";
const q = new URLSearchParams(location.search);
(async () => {
  const m: any = new TerminalManager();
  await m.init(document.getElementById("t")!);
  await new Promise((r) => setTimeout(r, 800));
  m.term.options.cursorBlink = false;
  if (q.get("w")) { m.setCellWidth(Number(q.get("w"))); await new Promise((r) => setTimeout(r, 800)); }
  m.term.reset();
  m.term.write((window as any).SAMPLE, () => setTimeout(() => {
    const d = m.term._core._renderService.dimensions;
    (window as any).RESULT = JSON.stringify({ cell: d.device.cell, dpr: devicePixelRatio, cols: m.term.cols, atlas: m.term.element.querySelectorAll(":scope > canvas").length, fonts: [...document.fonts].map((f) => f.weight + f.style + f.status) });
  }, 900));
})();
