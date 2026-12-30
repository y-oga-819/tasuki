import type { IBuffer, Terminal } from "@xterm/xterm";

/**
 * - `sent`: 送った
 * - `not-running`: ターミナルで Claude Code が動いていないので、何も書いていない
 * - `not-entered`: 書きかけの文があるなど、そのまま Enter を押せない画面だった
 */
export type SendResult = "sent" | "not-running" | "not-entered";

/** 貼った文が入力欄に出るまで待つ時間(ミリ秒) */
const ECHO_TIMEOUT_MS = 2000;

/** 入力欄を探すときに、カーソルから上にさかのぼる行数 */
const MAX_INPUT_ROWS = 20;

/**
 * ターミナルで動いている Claude Code に、文を送る。
 *
 * 文を貼り、入力欄にその文だけが入ったのを確かめてから Enter を押す。確かめずに押すと、
 * 書きかけの文まで一緒に送ったり、選択肢の画面で何かを選んだりしてしまう。
 *
 * write は、Claude Code が動いているときだけ書き込み、書き込めたかを返す。
 */
export async function sendToClaudeCode(
  term: Terminal,
  message: string,
  write: (data: string) => Promise<boolean>,
): Promise<SendResult> {
  if (!(await write(`\x1b[200~${message}\x1b[201~`))) return "not-running";
  if (!(await waitUntilEntered(term, message))) return "not-entered";
  // 待つ間に終わっていたら、Enter も書き込まれない。貼った文がコマンドになることはない
  return (await write("\r")) ? "sent" : "not-running";
}

/** 入力欄が message だけになるのを待つ。ならないまま時間が過ぎたら false */
function waitUntilEntered(term: Terminal, message: string): Promise<boolean> {
  const entered = () => withoutSpaces(inputBeforeCursor(term.buffer.active)) === withoutSpaces(message);
  if (entered()) return Promise.resolve(true);

  return new Promise((resolve) => {
    const finish = (result: boolean) => {
      clearTimeout(timer);
      listener.dispose();
      resolve(result);
    };
    const listener = term.onWriteParsed(() => entered() && finish(true));
    const timer = setTimeout(() => finish(false), ECHO_TIMEOUT_MS);
  });
}

/**
 * Claude Code の入力欄の、カーソルより前にある文。
 *
 * 入力欄は `❯` で始まり、長い文は折り返す。質問や設定の選択肢では `❯` が行の途中にあるか、
 * 後ろに番号が付くので、送った文と同じにはならない。
 */
function inputBeforeCursor(buffer: IBuffer): string {
  const cursorRow = buffer.baseY + buffer.cursorY;
  let text = "";
  for (let row = cursorRow; row >= Math.max(0, cursorRow - MAX_INPUT_ROWS); row--) {
    const end = row === cursorRow ? buffer.cursorX : undefined;
    text = (buffer.getLine(row)?.translateToString(true, 0, end) ?? "") + text;
    if (text.startsWith("❯")) return text.slice(1);
  }
  return "";
}

/** 折り返しと字下げで入る空白を除く */
const withoutSpaces = (text: string) => text.replace(/\s/g, "");
