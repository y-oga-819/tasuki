import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { sendToClaudeCode } from "../utils/claude-code-input";

const MESSAGE = "approveです。コミットしてください。";
const RULE = "─".repeat(40);

/** 入力欄に text が入った画面。カーソルは text の後ろにある */
const inputBox = (text: string) => `${RULE}\r\n❯ ${text}\x1b7\r\n${RULE}\x1b8`;

/** Claude Code の代わりに、書き込まれたものを覚え、貼られたら画面を描く */
function fakeClaudeCode(screenAfterPaste: string, { cols = 60 } = {}) {
  const term = new Terminal({ allowProposedApi: true, cols, rows: 20 });
  const written: string[] = [];
  const write = vi.fn(async (data: string) => {
    written.push(data);
    if (data !== "\r") term.write(screenAfterPaste);
    return true;
  });
  return { term, written, write };
}

const pasted = (message: string) => `\x1b[200~${message}\x1b[201~`;

/** 待つのをやめる時間まで進めて、結果を返す */
async function settle<T>(result: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(3000);
  return result;
}

describe("sendToClaudeCode", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("貼った文だけが入力欄に入ったら、Enter を押す", async () => {
    const { term, written, write } = fakeClaudeCode(inputBox(MESSAGE));
    expect(await settle(sendToClaudeCode(term, MESSAGE, write))).toBe("sent");
    expect(written).toEqual([pasted(MESSAGE), "\r"]);
  });

  it("長い文が折り返して出ても、同じ文だと分かる", async () => {
    const message = "rejectされました。/me/tasuki/review.json のコメントを確認してください。";
    const wrapped = "rejectされました。\r\n  /me/tasuki/review.json のコメ\r\n  ントを確認してください。";
    const { term, write } = fakeClaudeCode(inputBox(wrapped), { cols: 40 });
    expect(await settle(sendToClaudeCode(term, message, write))).toBe("sent");
  });

  it.each([
    ["書きかけの文がある", inputBox(`あと、${MESSAGE}`)],
    ["シェルのコマンドを打つ欄になっている", inputBox(MESSAGE).replace("❯", "!")],
    ["質問に答える画面で、自由に書く欄に入った", `${RULE}\r\n  Which?\r\n    1. A\r\n  ❯ 2. ${MESSAGE}`],
    ["設定を選ぶ画面で、貼った文が出ない", `❯ ${MESSAGE}\r\n${RULE}\r\n  Select model\r\n  ❯ 1. Default\x1b[3G`],
  ])("%sときは、Enter を押さない", async (_, screen) => {
    const { term, written, write } = fakeClaudeCode(screen);
    expect(await settle(sendToClaudeCode(term, MESSAGE, write))).toBe("not-entered");
    expect(written).toEqual([pasted(MESSAGE)]);
  });

  it("Claude Code が動いていなければ、何も待たずに終わる", async () => {
    const { term, write } = fakeClaudeCode("");
    write.mockResolvedValue(false);
    expect(await sendToClaudeCode(term, MESSAGE, write)).toBe("not-running");
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("貼ったあとに Claude Code が終わったら、送れなかったことにする", async () => {
    const { term, write } = fakeClaudeCode(inputBox(MESSAGE));
    write.mockImplementation(async (data) => {
      if (data !== "\r") term.write(inputBox(MESSAGE));
      return data !== "\r";
    });
    expect(await settle(sendToClaudeCode(term, MESSAGE, write))).toBe("not-running");
  });
});
