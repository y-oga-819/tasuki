import { test, waitForAppReady } from "../fixtures/setup";
test("shot", async ({ page }) => {
  test.setTimeout(60000);
  await page.goto("/"); await waitForAppReady(page);
  const file = page.locator('[data-file-path="src/components/DiffViewer.tsx"]');
  await page.waitForTimeout(4000);
  const line = file.locator("[data-line]").nth(3);
  await page.mouse.move(0, 0); await line.hover(); await page.waitForTimeout(500);
  const b = (await line.boundingBox())!;
  const clip = { x: Math.max(0, b.x - 90), y: Math.max(0, b.y - 70), width: 460, height: 170 };
  const shot = await page.screenshot({ clip, scale: "css" });
  console.log("@@@SHOT " + shot.toString("base64"));
});
