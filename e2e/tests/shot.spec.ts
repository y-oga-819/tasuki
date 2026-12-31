import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { test, waitForAppReady } from "../fixtures/setup";

const data = JSON.parse(readFileSync(new URL("./shot.data.json", import.meta.url), "utf8"));

/** 本物の解析の結果を、Inspector に出す */
async function open(page: Page, name: string, height: number) {
  await page.setViewportSize({ width: 1500, height });
  await page.goto("/");
  await waitForAppReady(page);
  await page.getByRole("tab", { name: "Inspector" }).click();
  await page.getByRole("group", { name: "Change map" }).waitFor();
  await page.evaluate(async (methods) => {
    const path = "/src/store/inspectorStore.ts";
    const { useInspectorStore } = await import(/* @vite-ignore */ path);
    useInspectorStore.setState({ analyzing: false, methods });
  }, data[name]);
  await page.getByRole("group", { name: "Change map" }).getByRole("button", { name: "Test" }).first().waitFor();
}

const map = (page: Page) => page.getByRole("group", { name: "Change map" });

const shoot = (page: Page, file: string) =>
  page.locator("#panel-inspector").screenshot({ path: `${process.env.SHOTS_DIR}/${file}.png` });

// 図の全体が見えるように、画面を縦に長くする
test("多い例", async ({ page }) => {
  await open(page, "多い例", 1850);
  await shoot(page, "1_多い例");
});

test("多い例を開く", async ({ page }) => {
  await open(page, "多い例", 1850);
  await map(page).getByRole("button", { name: "24 functions" }).click({ timeout: 5000 });
  await shoot(page, "2_多い例で＋を押す");
});

test("多い例を開いて選ぶ", async ({ page }) => {
  await open(page, "多い例", 1850);
  await map(page).getByRole("button", { name: "24 functions" }).click({ timeout: 5000 });
  await map(page).getByRole("button", { name: "TestDecodeBytes" }).click();
  await shoot(page, "3_多い例で開いて1つ選ぶ");
});

test("少ない例", async ({ page }) => {
  await open(page, "少ない例", 700);
  await shoot(page, "4_少ない例");
});
