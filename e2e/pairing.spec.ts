import { type Browser, expect, type Page, test } from "@playwright/test";

const SIZES = [
  { width: 480, height: 480 },
  { width: 720, height: 720 },
  { width: 1280, height: 800 },
  { width: 800, height: 1280 },
];

async function openNewDisplay(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ hasTouch: true });
  const display = await context.newPage();
  await display.goto("/wall/living_room");
  return display;
}

/** The code once it is there, without the space in the middle. */
async function readCode(display: Page): Promise<string> {
  const code = display.locator("rp-pairing .code");
  await expect(code).toHaveText(/^\d{3}\s\d{3}$/, { timeout: 15_000 });
  return (await code.innerText()).replace(/\D/g, "");
}

test("a display is logged in with a code and out again", async ({ page, browser }, testInfo) => {
  await page.goto("/room-panels");
  await page.getByRole("button", { name: "Displays", exact: true }).click({ timeout: 30_000 });
  const displays = page.locator("rp-editor-displays");
  const input = displays.getByLabel("Code on the display");

  const display = await openNewDisplay(browser);
  const code = await readCode(display);
  await input.fill(String((Number(code) + 1) % 1_000_000).padStart(6, "0"));
  await displays.getByRole("button", { name: "Connect" }).click();
  await expect(displays.getByText("No display shows this code")).toBeVisible();

  await input.fill(`${code.slice(0, 3)} ${code.slice(3)}`);
  await input.press("Enter");
  await expect(displays.locator("ha-alert")).toContainText("Living room");
  await expect(displays.getByRole("listitem")).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath("editor.png") });

  // It works like any other display, including after a reload.
  await expect(display.locator("rp-scenes")).toBeVisible({ timeout: 15_000 });
  await display.reload();
  const shutter = display.locator("rp-cover-tile").first();
  await shutter.getByRole("button", { name: "Open", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Open");
  await shutter.getByRole("button", { name: "Close", exact: true }).tap();
  await expect(shutter.locator(".status")).toHaveText("Closed");

  // But not as an administrator, who could add integrations.
  const [read, change] = await display.evaluate(async () => {
    const { access_token } = JSON.parse(localStorage.getItem("hassTokens") ?? "{}");
    const headers = { Authorization: `Bearer ${access_token}` };
    const body = JSON.stringify({ handler: "sun" });
    const responses = [
      await fetch("/api/config", { headers }),
      await fetch("/api/config/config_entries/flow", { method: "POST", headers, body }),
    ];
    return responses.map(({ status }) => status);
  });
  expect(read).toBe(200);
  expect(change).toBe(401);

  await displays.getByRole("button", { name: "Log out" }).click();
  await displays.getByRole("button", { name: "Really log out?" }).click();
  await expect(displays.getByRole("listitem")).toHaveCount(0);
  expect(await readCode(display)).not.toBe(code);
});

test("the code fits on every display", async ({ browser }, testInfo) => {
  const display = await openNewDisplay(browser);
  await readCode(display);
  for (const size of SIZES) {
    await display.setViewportSize(size);
    const name = `${size.width}x${size.height}`;
    await display.screenshot({ path: testInfo.outputPath(`${name}.png`) });
    const overflow = await display.evaluate(() => {
      const { scrollWidth, scrollHeight, clientWidth, clientHeight } = document.documentElement;
      return [scrollWidth - clientWidth, scrollHeight - clientHeight];
    });
    expect(overflow, name).toEqual([0, 0]);
  }
});
