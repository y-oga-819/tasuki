/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import fs from "fs";
import path from "path";
import react from "@vitejs/plugin-react";

// https://v2.tauri.app/start/frontend/vite/
const host = process.env.TAURI_DEV_HOST;

// git worktree では、node_modules の実体がリポジトリ本体の側にあり、Vite が既定で
// 読める範囲の外になることがある。@pierre/diffs などの worker を読み込めるように、
// 手元と本体の両方の node_modules を許可する。
const nodeModulesTarget = fs.realpathSync(path.resolve("node_modules"));

// worktree(.wt/<ブランチ>)から見ると、リポジトリ本体は2つ上にある。
// その場合は、本体の node_modules も許可する。
const worktreeMainNodeModules = (() => {
  const cwd = process.cwd();
  const wtMatch = cwd.match(/^(.+)\/\.wt\/[^/]+$/);
  if (wtMatch) {
    const mainNodeModules = path.join(wtMatch[1], "node_modules");
    if (fs.existsSync(mainNodeModules)) return mainNodeModules;
  }
  return null;
})();

/** 開発サーバーが画面に足すスクリプトに付ける印 */
const DEV_NONCE = "dev";

/**
 * 画面で動かせるスクリプトを、tasuki のものだけにする。
 *
 * 文書や差分に紛れたスクリプトが画面の中で動くと、ファイルを読む命令などを
 * 呼べてしまう。.html の文書は、別のフレームで動かす(HtmlDocument.tsx)。
 */
const contentSecurityPolicy = (): Plugin => ({
  name: "tasuki-csp",
  transformIndexHtml: (_html, { server }) => {
    const policy = {
      "default-src": "'self'",
      // wasm は、コードの色付け(Shiki)で使う
      "script-src": `'self' 'wasm-unsafe-eval'${server ? ` 'nonce-${DEV_NONCE}'` : ""}`,
      "style-src": "'self' 'unsafe-inline'",
      // 文書には、よそのサイトの画像(バッジなど)も出す
      "img-src": "'self' data: blob: http: https:",
      "font-src": "'self' data:",
      // ipc: は、Rust の命令を呼ぶときに Tauri が使う
      "connect-src": "'self' ipc: http://ipc.localhost",
      "worker-src": "'self' blob:",
      // http(s) は、.html の文書の中のリンクを開いたとき
      "frame-src": "'self' http: https:",
      "object-src": "'none'",
      "base-uri": "'none'",
      "form-action": "'none'",
    };
    const content = Object.entries(policy).map(([name, value]) => `${name} ${value}`).join("; ");
    return [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content },
        injectTo: "head-prepend",
      },
    ];
  },
});

export default defineConfig(({ command }) => ({
  plugins: [react(), contentSecurityPolicy()],
  html: command === "serve" ? { cspNonce: DEV_NONCE } : undefined,
  test: {
    environment: "node",
    exclude: ["e2e/**", "node_modules/**"],
  },
  clearScreen: false,
  server: {
    host: host || false,
    port: 1420,
    strictPort: true,
    fs: {
      allow: [nodeModulesTarget, ...(worktreeMainNodeModules ? [worktreeMainNodeModules] : []), "."],
    },
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  worker: {
    format: "es",
  },
  build: {
    target:
      process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari14",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
}));
