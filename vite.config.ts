/// <reference types="vitest/config" />
import { defineConfig } from "vite";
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

export default defineConfig({
  plugins: [react()],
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
});
