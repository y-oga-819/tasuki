import { describe, expect, it } from "vitest";

const styles = import.meta.glob<string>("../**/*.css", { query: "?raw", import: "default", eager: true });
const components = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

const namesIn = (sources: Record<string, string>, pattern: RegExp) =>
  Object.values(sources).flatMap((source) => Array.from(source.matchAll(pattern), (match) => match[1]));

describe("CSS の変数", () => {
  it("定義のない変数を使わない", () => {
    const defined = new Set([
      ...namesIn(styles, /(--[\w-]+)\s*:/g),
      // 部品が style で渡す変数
      ...namesIn(components, /"(--[\w-]+)":/g),
    ]);
    expect(defined).toContain("--color-text-primary");

    // 定義がないと指定が効かず、まわりの色や大きさで出る
    const undefinedNames = new Set(namesIn(styles, /var\((--[\w-]+)/g).filter((name) => !defined.has(name)));
    expect([...undefinedNames]).toEqual([]);
  });
});
