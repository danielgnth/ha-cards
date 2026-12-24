import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { expect, test } from "@playwright/test";
import { openDisplay } from "./display";

const PORT = 8130;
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

test("an open display survives a restart of Home Assistant", async ({ page }) => {
  test.setTimeout(300_000);
  await start("--reset");
  await openDisplay(page, `http://127.0.0.1:${PORT}/wall/living_room`);
  const shutter = page.locator("rp-cover-tile").first();
  await shutter.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Open");
  await page.evaluate(() => document.body.classList.add("not-reloaded"));

  await stop();
  await expect(page.getByText("Connection lost")).toBeVisible({ timeout: 20_000 });
  await start();

  await expect(page.getByText("Connection lost")).toBeHidden({ timeout: 60_000 });
  // The helpers start with their initial values again.
  await expect(shutter.locator(".status")).toHaveText("Closed", { timeout: 30_000 });
  await shutter.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Open");
  await expect(page.locator("body")).toHaveClass("not-reloaded");
});
