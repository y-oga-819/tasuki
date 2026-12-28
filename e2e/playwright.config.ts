import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 10000,
  expect: {
    timeout: 5000,
  },
  retries: 0,
  use: {
    baseURL: "http://localhost:1420",
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: (process.env.E2E_BROWSER ?? "chromium") as "chromium" | "webkit",
        launchOptions: {
          executablePath:
            process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
        },
      },
    },
  ],
  webServer: {
    command: process.env.E2E_MODE === "build" ? "npx vite preview --port 1420 --strictPort" : "npm run dev",
    stdout: "pipe",
    url: "http://localhost:1420",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
