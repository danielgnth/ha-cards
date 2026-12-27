import { expect, type Page, test } from "@playwright/test";
import { act } from "./display";

/** When a button was pressed, which is all that the stand-in for a display remembers. */
const pressedAt = async (page: Page, entity: string): Promise<string> =>
  page.evaluate(
    (id) =>
      (
        document.querySelector("home-assistant") as unknown as {
          hass: { states: Record<string, { state: string }> };
        }
      ).hass.states[id]?.state ?? "missing",
    entity,
  );

const ON = "button.hallway_display_turn_on_the_screen";
const OFF = "button.hallway_display_turn_off_the_screen";

test("a linked display is switched, and wakes up for a notification", async ({
  page,
}, testInfo) => {
  await page.goto("/room-panels");
  await page.locator('[data-key="hallway"]').click({ timeout: 30_000 });
  await page.getByText("Customize the whole panel").click();
  const card = page.locator('[data-card="screens"]');
  await card.scrollIntoViewIfNeeded();
  await card.getByRole("button", { name: "Displays that show this panel" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: testInfo.outputPath("choose.png") });
  await page.getByText("Hall · Hallway display").last().click();
  await expect(card.getByText("Turn off now")).toBeVisible();
  await page.keyboard.press("Escape");
  await card.locator("rp-editor-choice button").last().click();
  await card.getByText("Turn off at night").first().click();
  await expect(card.getByText("Until").first()).toBeVisible();
  await card.getByText("Until").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("linked.png") });
  await page.locator(".save").click();
  await expect(page.locator(".saved")).not.toBeEmpty();

  await card.getByText("Turn off now").click();
  await expect.poll(() => pressedAt(page, OFF)).toContain("20");

  const before = await pressedAt(page, ON);
  await act(page, "room_panels.notify", { message: "Hello", rooms: ["hallway"], id: "screen" });
  await expect.poll(() => pressedAt(page, ON)).not.toBe(before);
  await act(page, "room_panels.dismiss_notification", { id: "screen" });
});
