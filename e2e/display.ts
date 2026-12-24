import type { Page } from "@playwright/test";

/** Opens a room without a code. Home Assistant trusts this machine, so no password is needed. */
export async function openDisplay(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await page.getByRole("button", { name: "Log in with a user name" }).tap();
}
