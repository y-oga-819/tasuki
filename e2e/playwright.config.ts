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
        browserName: "chromium",
        launchOptions: {
          executablePath:
            process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
        },
      },
    },
  ],
  webServer: [
    { command: "npm run dev", url: "http://localhost:1420", reuseExistingServer: true, timeout: 120_000 },
    {
      command: "npm run build:demo && rm -rf /tmp/site && mkdir -p /tmp/site/tasuki && cp -r ../dist /tmp/site/tasuki/app && python3 -m http.server 4173 -d /tmp/site",
      url: "http://localhost:4173/tasuki/app/",
      timeout: 180_000,
    },
  ],
});
