/**
 * Markdown の文書で表示する HTML の要素。
 *
 * 文書はレビューするリポジトリにあり、AI やほかの人が書いたものも開く。
 * そのため、文章を見せるための要素だけを出し、ほかの要素(別のページの埋め込みや
 * スクリプトなど)は中身ごと出さない。一覧は GitHub が Markdown で許すものに、
 * 文章の区切りの要素を足した。
 */
export const MARKDOWN_ELEMENTS: string[] = [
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
];
