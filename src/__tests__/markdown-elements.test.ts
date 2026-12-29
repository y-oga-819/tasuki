import { describe, expect, it } from "vitest";
import { replaceHiddenElements, type HtmlNode } from "../utils/markdown-elements";

const text = (value: string): HtmlNode => ({ type: "text", value });
const element = (tagName: string, ...children: HtmlNode[]): HtmlNode => ({
  type: "element",
  tagName,
  properties: {},
  children,
});

/** 画面に出る文字だけを取り出す */
const shownText = (nodes: HtmlNode[]): string =>
  nodes
    .map((n) => (n.type === "element" ? shownText(n.children) : n.type === "text" ? n.value : ""))
    .join("");

describe("replaceHiddenElements", () => {
  it("文章を見せる要素は、そのまま残す", () => {
    const nodes = [element("p", text("本文と"), element("strong", text("強調")))];
    expect(replaceHiddenElements(nodes)).toEqual(nodes);
  });

  it("埋め込みとスクリプトは中身を出さず、あったことを文字で残す", () => {
    const nodes = [element("div", element("iframe", text("中身")), element("script", text("run()")))];
    expect(shownText(replaceHiddenElements(nodes))).toBe("Hidden HTML: <iframe>Hidden HTML: <script>");
  });

  it("知らない要素は、タグを文字で出して後ろの文章を残す", () => {
    const nodes = [element("p", text("git switch "), element("branch", text(" で切り替える")))];
    expect(shownText(replaceHiddenElements(nodes))).toBe("git switch <branch> で切り替える");
  });

  it("知らない要素の中にある埋め込みも置き換える", () => {
    const nodes = [element("branch", text("前"), element("iframe"), element("em", text("後")))];
    expect(shownText(replaceHiddenElements(nodes))).toBe("<branch>前Hidden HTML: <iframe>後");
  });
});
