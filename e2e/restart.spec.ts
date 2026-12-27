import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { expect, test } from "@playwright/test";
import { openDisplay } from "./display";

const PORT = Number(process.env["RP_RESTART_PORT"] ?? 8130);
const COMMAND = ["run", "python", "scripts/dev_home.py", "--port", String(PORT)];
const CONFIG = ["--config", ".homeassistant-e2e-restart"];

let home: ChildProcess | undefined;

async function start(...options: string[]): Promise<void> {
  const child = spawn("uv", [...COMMAND, ...CONFIG, ...options], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  home = child;
  await new Promise<void>((resolve, reject) => {
    child.stdout.on("data", (data) => String(data).includes("Wall display") && resolve());
    child.once("exit", (code) => reject(new Error(`Home Assistant stopped with code ${code}`)));
  });
}

async function stop(): Promise<void> {
  if (!home || home.exitCode !== null) return;
  const exited = once(home, "exit");
  home.kill("SIGTERM");
  await exited;
}

test.afterEach(stop);

test("an open display survives a restart of Home Assistant", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await start("--reset");
  await openDisplay(page, `http://127.0.0.1:${PORT}/wall/living_room`);
  const shutter = page.locator("rp-cover-tile").first();
  await shutter.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Open");
  await page.evaluate(() => document.body.classList.add("not-reloaded"));

  // It also covers popups.
  await shutter.locator(".surface").tap();
  await expect(page.getByRole("dialog", { name: "Window" })).toBeVisible();
  await stop();
  const offline = page.locator("rp-offline");
  await expect(offline.getByText("Currently offline")).toBeVisible({ timeout: 20_000 });
  await expect(offline.locator(".state")).toHaveText(/Next attempt in [1-5] s/, {
    timeout: 20_000,
  });
  const retry = offline.getByRole("button", { name: "Try again now" });
  await expect(retry).toBeVisible({ timeout: 20_000 });
  for (const [width, height] of [
    [480, 480],
    [960, 480],
    [1280, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(1_300);
    await page.screenshot({ path: testInfo.outputPath(`offline-${width}.png`) });
    const box = await offline.locator("dialog").boundingBox();
    expect(box).toMatchObject({ x: 0, y: 0, width, height });
    await expect(offline.locator(".details")).toBeInViewport({ ratio: 1 });
    await expect(offline.locator(".retry")).toBeInViewport({ ratio: 1 });
  }
  for (const [scheme, width, height] of [
    ["light", 1280, 800],
    ["dark", 1280, 800],
    ["light", 390, 844],
    ["dark", 390, 844],
  ] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    await page.screenshot({ path: testInfo.outputPath(`offline-${scheme}-${width}.png`) });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1280, height: 800 });
  const onTop = await page.evaluate(() => document.elementFromPoint(400, 200)?.localName);
  expect(onTop).toBe("rp-offline");
  await start();

  await expect(offline).toHaveCount(0, { timeout: 60_000 });
  await page.getByRole("button", { name: "Close dialog" }).tap();
  // The helpers start with their initial values again.
  await expect(shutter.locator(".status")).toHaveText("Closed", { timeout: 30_000 });
  await shutter.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Open");
  await expect(page.locator("body")).toHaveClass("not-reloaded");
});
