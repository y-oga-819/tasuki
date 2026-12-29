import type { ExtraProps } from "react-markdown";

type HtmlElement = NonNullable<ExtraProps["node"]>;
export type HtmlNode = HtmlElement["children"][number];

/**
 * Markdown の文書で表示する HTML の要素。
 *
 * 文書はレビューするリポジトリにあり、AI やほかの人が書いたものも開く。
 * そのため、文章を見せるための要素だけを表示する。一覧は GitHub が Markdown で
 * 許すものに、文章の区切りの要素を足した。
 */
const SHOWN_ELEMENTS = new Set([
  // 見出しと段落
  "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "blockquote", "pre", "div", "center",
  // 文章の区切り
  "article", "aside", "details", "figcaption", "figure", "footer", "header", "main", "nav",
  "section", "summary",
  // 文字
  "a", "abbr", "b", "cite", "code", "del", "em", "i", "ins", "kbd", "mark", "q", "rp", "rt",
  "ruby", "s", "samp", "small", "span", "strike", "strong", "sub", "sup", "time", "tt", "u",
  "var", "wbr",
  // リスト。input は GFM のチェックボックスに使う
  "dd", "dl", "dt", "input", "li", "ol", "ul",
  // 表
  "caption", "col", "colgroup", "table", "tbody", "td", "tfoot", "th", "thead", "tr",
  // 画像
  "img", "picture", "source",
]);

/** 中身が文章ではないので、中身ごと出さない要素 */
const HIDDEN_WITH_CONTENT = new Set([
  "applet", "audio", "canvas", "embed", "iframe", "math", "noscript", "object", "script",
  "select", "style", "svg", "template", "textarea", "video",
]);

/**
 * 表示しない要素を、そこに何があったか分かる文字に置き換える。
 *
 * 何も残さずに消すと、レビューする人が見落としに気づけない。
 * 本文に書いた `<branch>` のような文字も要素と見なされるので、
 * 中身が文章の要素は、タグを文字で出して中身を残す。
 */
export function replaceHiddenElements(nodes: HtmlNode[]): HtmlNode[] {
  return nodes.flatMap((node): HtmlNode[] => {
    if (node.type !== "element") return [node];

    const tag = `<${node.tagName}>`;
    if (HIDDEN_WITH_CONTENT.has(node.tagName)) {
      return [
        {
          type: "element",
          tagName: "mark",
          properties: { title: "Switch to Raw to see the source" },
          children: [{ type: "text", value: `Hidden HTML: ${tag}` }],
        },
      ];
    }

    const children = replaceHiddenElements(node.children);
    if (SHOWN_ELEMENTS.has(node.tagName)) return [{ ...node, children }];
    return [{ type: "text", value: tag }, ...children];
  });
}

/** replaceHiddenElements を ReactMarkdown に渡す形にしたもの */
export function rehypeReplaceHidden() {
  return (tree: { children: HtmlNode[] }) => {
    tree.children = replaceHiddenElements(tree.children);
  };
}
