import { defineConfig } from "vitepress";

export default defineConfig({
  title: "Tasuki",
  lang: "ja",
  description: "Claude Code と人間が襷を渡し合うためのレビュー補助ツール",
  base: "/tasuki/",
  cleanUrls: true,
  head: [
    ["link", { rel: "icon", type: "image/png", href: "/tasuki/logo.png" }],
  ],

  // 日本語だけのサイト。README などからのリンクが切れないように、/ja/ のまま置く。
  // ルートの index.md は /ja/ に移動するだけのページ。
  locales: {
    ja: {
      label: "日本語",
      lang: "ja",
      themeConfig: {
        nav: [
          { text: "ガイド", link: "/ja/guide/what-is-tasuki" },
          { text: "デモ", link: "/ja/demo" },
        ],
        sidebar: [
          {
            text: "はじめに",
            items: [
              { text: "Tasukiとは", link: "/ja/guide/what-is-tasuki" },
              { text: "セットアップ", link: "/ja/guide/getting-started" },
            ],
          },
          {
            text: "機能",
            items: [
              { text: "Diffレビュー", link: "/ja/guide/diff-review" },
              { text: "コメントと判定", link: "/ja/guide/comments" },
              { text: "ドキュメントビューア", link: "/ja/guide/documents" },
            ],
          },
        ],
        socialLinks: [
          { icon: "github", link: "https://github.com/y-oga-819/tasuki" },
        ],
      },
    },
  },

  themeConfig: {
    search: {
      provider: "local",
    },
    footer: {
      message: "Released under the MIT License.",
      copyright: "Copyright © 2025 y-oga-819",
    },
  },
});
