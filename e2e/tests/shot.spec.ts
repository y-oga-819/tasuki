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
  await page.getByRole("group", { name: "Change map" }).getByRole("button", { name: data[name][0].name }).waitFor();
}

const shoot = (page: Page, file: string) =>
  page.locator("#panel-inspector").screenshot({ path: `${process.env.SHOTS_DIR}/${file}.png` });

test("少ない例", async ({ page }) => {
  await open(page, "少ない例", 700);
  await shoot(page, "1_少ない例");
});

test("少ない例で選ぶ", async ({ page }) => {
  await open(page, "少ない例", 700);
  await page.getByRole("group", { name: "Change map" }).getByRole("button", { name: "(*HugoSites).Build" }).click();
  await shoot(page, "2_少ない例で1つ選ぶ");
});

test("多い例", async ({ page }) => {
  // 図の全体が見えるように、画面を縦に長くする
  await open(page, "多い例", 1850);
  await shoot(page, "3_多い例");
});

test("多い例で選ぶ", async ({ page }) => {
  await open(page, "多い例", 1850);
  await page.getByRole("group", { name: "Change map" }).getByRole("button", { name: "TestDecodeBytes" }).click();
  await shoot(page, "4_多い例で1つ選ぶ");
});
