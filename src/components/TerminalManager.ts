import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { SearchAddon } from "@xterm/addon-search";
import { WebglAddon } from "@xterm/addon-webgl";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import * as api from "../utils/tauri-api";
import {
  DEFAULT_CELL_WIDTH,
  TERMINAL_FONT_FAMILY,
  evenGlyphWeight,
  findSymbolRuns,
  fontSizeForCellWidth,
  loadTerminalFont,
  stepCellWidth,
} from "../utils/terminal-text";

const isTauri = typeof window !== "undefined" && "__TAURI__" in window;
const isMac =
  typeof navigator !== "undefined" && navigator.platform.includes("Mac");

/**
 * Manages the XTerm.js instance lifecycle independently of React.
 * Survives layout switches (split ↔ viewer) by reparenting a persistent wrapper element.
 */
export class TerminalManager {
  private term: XTerm | null = null;
  private wrapper: HTMLDivElement | null = null;
  private fitAddon: FitAddon | null = null;
  private searchAddon: SearchAddon | null = null;
  private spawned = false;
  /** シェルが終わって、Enter で始め直すのを待っている */
  private waitingRestart = false;
  private unlistenData: (() => void) | null = null;
  private unlistenExit: (() => void) | null = null;
  private writeBuffer: string[] = [];
  /** まだシェルに送っていない入力 */
  private pendingInput = "";
  private sendingInput = false;
  private probeMode = "queued";
  private inFlight = 0;

  private async probe(term: XTerm): Promise<void> {
    const { invoke } = await import("@tauri-apps/api/core");
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const log = (m: string) => invoke("probe_log", { m }).catch(() => {});
    let frames = 0; const tick = () => { frames++; requestAnimationFrame(tick); }; tick();
    setInterval(() => { log(`mode=${this.probeMode} inFlight=${this.inFlight} sending=${this.sendingInput} pending=${JSON.stringify(this.pendingInput)} frames=${frames} out=${this.writeBuffer.length}`); frames = 0; }, 2000);
    await wait(3000);
    const mode = await invoke<string>("probe_mode");
    {
      await api.writeTerminal(`stty raw -echo; head -c 6000 > /tmp/out/typed-$PROBE_NAME.txt; stty sane\r`);
      await wait(1500);
      this.probeMode = mode;
      for (let i = 0; i < 1000; i++) term.input(String(i).padStart(5, "0") + " ");
      await wait(3000);
      await api.writeTerminal(`bash /tmp/out/replies.sh $PROBE_NAME\r`);
      this.probeMode = mode;
    }
  }
  private rafId: number | null = null;
  private cellWidth = DEFAULT_CELL_WIDTH;

  /** Callbacks for React-managed search UI */
  private _onSearchToggle: ((visible: boolean) => void) | null = null;
  private searchVisibleRef = { current: false };

  /** Set the search toggle callback (called from React effect) */
  setOnSearchToggle(cb: ((visible: boolean) => void) | null): void {
    this._onSearchToggle = cb;
  }

  get isInitialized(): boolean {
    return this.term !== null;
  }

  /**
   * Attach the terminal to a parent element.
   * If the terminal already exists, it's reparented; otherwise created fresh.
   */
  async init(parent: HTMLElement): Promise<void> {
    if (this.wrapper && this.term) {
      // Re-attach existing terminal to new parent
      parent.appendChild(this.wrapper);
      await document.fonts.ready;
      requestAnimationFrame(() => {
        this.fitAddon?.fit();
        this.term?.focus();
      });
      return;
    }

    // Create persistent wrapper div
    this.wrapper = document.createElement("div");
    this.wrapper.style.width = "100%";
    this.wrapper.style.height = "100%";
    parent.appendChild(this.wrapper);

    // Read terminal colors from CSS custom properties
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string) => cs.getPropertyValue(name).trim();

    const term = new XTerm({
      theme: {
        background: v("--term-bg") || "#0d1117",
        foreground: v("--term-fg") || "#e6edf3",
        cursor: v("--term-cursor") || "#58a6ff",
        cursorAccent: v("--term-cursor-accent") || "#0d1117",
        selectionBackground: v("--term-selection") || "rgba(88, 166, 255, 0.3)",
        black: v("--term-black") || "#484f58",
        red: v("--term-red") || "#ff7b72",
        green: v("--term-green") || "#3fb950",
        yellow: v("--term-yellow") || "#d29922",
        blue: v("--term-blue") || "#58a6ff",
        magenta: v("--term-magenta") || "#bc8cff",
        cyan: v("--term-cyan") || "#39c5cf",
        white: v("--term-white") || "#b1bac4",
        brightBlack: v("--term-bright-black") || "#6e7681",
        brightRed: v("--term-bright-red") || "#ffa198",
        brightGreen: v("--term-bright-green") || "#56d364",
        brightYellow: v("--term-bright-yellow") || "#e3b341",
        brightBlue: v("--term-bright-blue") || "#79c0ff",
        brightMagenta: v("--term-bright-magenta") || "#d2a8ff",
        brightCyan: v("--term-bright-cyan") || "#56d4dd",
        brightWhite: v("--term-bright-white") || "#f0f6fc",
      },
      fontSize: fontSizeForCellWidth(this.cellWidth),
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 10000,
      wordSeparator: " ()[]{}'\",;|&><`",
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    const unicode11Addon = new Unicode11Addon();
    term.loadAddon(unicode11Addon);
    term.unicode.activeVersion = "11";

    const searchAddon = new SearchAddon();
    term.loadAddon(searchAddon);

    const webLinksAddon = new WebLinksAddon(async (_event, url) => {
      try {
        if (isTauri) {
          const { open } = await import("@tauri-apps/plugin-shell");
          await open(url);
        } else {
          window.open(url, "_blank");
        }
      } catch { /* ignore */ }
    });
    term.loadAddon(webLinksAddon);

    term.open(this.wrapper);

    // WebGL renderer
    try {
      const webglAddon = new WebglAddon();
      webglAddon.onContextLoss(() => webglAddon.dispose());
      term.loadAddon(webglAddon);
      evenGlyphWeight(term, webglAddon);
    } catch { /* WebGL not available */ }

    // === や => のように、つながる字があるものはつなげて描く
    term.registerCharacterJoiner(findSymbolRuns);

    this.term = term;
    this.fitAddon = fitAddon;
    this.searchAddon = searchAddon;

    // Key bindings
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== "keydown") return true;

      const isCopy = isMac
        ? e.metaKey && e.key === "c"
        : e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "c";
      if (isCopy) {
        const selection = term.getSelection();
        if (selection) api.copyToClipboard(selection).catch(() => {});
        return false;
      }

      const isPaste = isMac
        ? e.metaKey && e.key === "v"
        : e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "v";
      if (isPaste) {
        e.preventDefault();
        api.readFromClipboard().then((text) => {
          // 貼り付けの印は xterm.js が付ける。印がないと、シェルは改行のたびに実行する
          if (text) term.paste(text);
        }).catch(() => {});
        return false;
      }

      const isSearch = isMac
        ? e.metaKey && e.key === "f"
        : e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f";
      if (isSearch) {
        this._onSearchToggle?.(true);
        return false;
      }

      if (e.key === "Escape" && this.searchVisibleRef.current) {
        this.closeSearch();
        return false;
      }

      const isClear = isMac
        ? e.metaKey && e.key === "k"
        : e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "k";
      if (isClear) {
        term.clear();
        return false;
      }

      if ((isMac ? e.metaKey : e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        this.setCellWidth(stepCellWidth(this.cellWidth, 1));
        return false;
      }

      if ((isMac ? e.metaKey : e.ctrlKey) && e.key === "-") {
        this.setCellWidth(stepCellWidth(this.cellWidth, -1));
        return false;
      }

      if ((isMac ? e.metaKey : e.ctrlKey) && e.key === "0") {
        this.setCellWidth(DEFAULT_CELL_WIDTH);
        return false;
      }

      return true;
    });

    // Send user input to PTY
    term.onData((data) => {
      if (this.waitingRestart) {
        if (data === "\r") this.spawn(term);
        return;
      }
      if (this.probeMode === "direct") api.writeTerminal(data).catch(() => {});
      else if (this.probeMode === "sync") api.writeTerminalSync(data).catch(() => {});
      else this.sendInput(data);
    });

    // Listen for PTY output
    if (isTauri) {
      const { listen } = await import("@tauri-apps/api/event");

      this.unlistenData = await listen<string>("pty-data", (event) => {
        this.enqueueWrite(event.payload);
      });

      this.unlistenExit = await listen("pty-exit", async () => {
        this.spawned = false;
        this.pendingInput = ""; // 終わったシェルへの入力を、次のシェルに送らない
        // 片付けが終わる前に始め直すと、新しいシェルまで止めてしまう
        await api.killTerminal().catch(() => {});
        this.askRestart("Process exited");
      });
    }

    // Handle resize
    term.onResize(({ cols, rows }) => {
      if (this.spawned) {
        api.resizeTerminal(cols, rows).catch(() => {});
      }
    });

    // Fit and spawn
    await loadTerminalFont();
    term.options.fontFamily = TERMINAL_FONT_FAMILY;
    requestAnimationFrame(() => {
      fitAddon.fit();
      if (!this.spawned) this.spawn(term);
    });
  }

  /** シェルを始める */
  private async spawn(term: XTerm): Promise<void> {
    this.waitingRestart = false;
    try {
      const { cols, rows } = term;
      await api.spawnTerminal(cols, rows);
      this.spawned = true;
      this.probe(term);
      // 起動を待つ間に大きさが変わっていたら、知らせ直す
      if (term.cols !== cols || term.rows !== rows) {
        api.resizeTerminal(term.cols, term.rows).catch(() => {});
      }
    } catch (err) {
      this.askRestart(`Failed to spawn terminal: ${err}`);
    }
  }

  /**
   * 入力をシェルに送る。
   *
   * Rust は呼び出しを並べて動かすので、続けて呼ぶと順番が入れ替わることがある。
   * 前の分を書き終えるまで待ち、その間に来た入力は、次にまとめて送る。
   */
  private async sendInput(data: string): Promise<void> {
    this.pendingInput += data;
    if (this.sendingInput) return;
    this.sendingInput = true;
    while (this.pendingInput) {
      const input = this.pendingInput;
      this.pendingInput = "";
      this.inFlight++;
      await api.writeTerminal(input).catch(() => {});
      this.inFlight--;
    }
    this.sendingInput = false;
  }

  /** シェルが動いていない理由と、始め直す方法を出す */
  private askRestart(reason: string): void {
    this.waitingRestart = true;
    // シェルの最後の出力より先に出ないように、同じ順番待ちに入れる
    this.enqueueWrite(`\r\n\x1b[90m[${reason}. Press Enter to start a new shell]\x1b[0m\r\n`);
  }

  /** Remove from parent without disposing the terminal */
  detach(): void {
    this.wrapper?.remove();
  }

  /** Fit terminal to container */
  fit(): void {
    this.fitAddon?.fit();
  }

  private setCellWidth(cellWidth: number): void {
    if (!this.term) return;
    this.cellWidth = cellWidth;
    this.term.options.fontSize = fontSizeForCellWidth(cellWidth);
    this.fit();
  }

  /** Focus the terminal */
  focus(): void {
    this.term?.focus();
  }

  /** Set search visibility ref for key handler */
  setSearchVisible(visible: boolean): void {
    this.searchVisibleRef.current = visible;
  }

  /** Search methods */
  findNext(query: string): void {
    this.searchAddon?.findNext(query, { regex: false, incremental: true });
  }

  findPrev(query: string): void {
    this.searchAddon?.findPrevious(query, { regex: false, incremental: true });
  }

  closeSearch(): void {
    this.searchAddon?.clearDecorations();
    this._onSearchToggle?.(false);
    this.term?.focus();
  }

  /** Clean up everything */
  dispose(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.unlistenData?.();
    this.unlistenExit?.();
    this.term?.dispose();
    this.term = null;
    this.wrapper?.remove();
    this.wrapper = null;
  }

  // --- Write buffering ---
  private enqueueWrite(data: string): void {
    this.writeBuffer.push(data);
    if (this.rafId === null) {
      this.rafId = requestAnimationFrame(() => this.flushWriteBuffer());
    }
  }

  private flushWriteBuffer(): void {
    this.rafId = null;
    if (!this.term || this.writeBuffer.length === 0) return;
    const combined = this.writeBuffer.join("");
    this.writeBuffer = [];
    this.term.write(combined);
  }
}
