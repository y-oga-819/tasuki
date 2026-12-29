import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = fileURLToPath(new URL("..", import.meta.url));

/** 拡張子が extension のファイルから、pattern の括弧に当たる名前を集める */
const namesIn = (extension: string, pattern: RegExp) =>
  readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(extension))
    .flatMap((path) => Array.from(readFileSync(`${src}/${path}`, "utf8").matchAll(pattern), (match) => match[1]));

describe("CSS の変数", () => {
  it("定義のない変数を使わない", () => {
    const defined = new Set([
      ...namesIn(".css", /(--[\w-]+)\s*:/g),
      // 部品が style で渡す変数
      ...namesIn(".tsx", /"(--[\w-]+)":/g),
    ]);
    // 定義がないと指定が効かず、まわりの色や大きさで出る
    const undefinedNames = new Set(namesIn(".css", /var\((--[\w-]+)/g).filter((name) => !defined.has(name)));
    expect([...undefinedNames]).toEqual([]);
  });
});
