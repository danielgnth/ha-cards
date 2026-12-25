import type { Page } from "@playwright/test";

/** Opens a room without a code. Home Assistant trusts this machine, so no password is needed. */
export async function openDisplay(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await page.getByRole("button", { name: "Log in with a user name" }).tap();
}

/** Performs an action in Home Assistant, as an automation would. */
export async function act(page: Page, action: string, data: object): Promise<void> {
  const status = await page.evaluate(
    async ([path, body]) => {
      const { access_token } = JSON.parse(localStorage.getItem("hassTokens") ?? "{}");
      const headers = { Authorization: `Bearer ${access_token}` };
      const response = await fetch(`/api/services/${path}`, { method: "POST", headers, body });
      return response.status;
    },
    [action.replace(".", "/"), JSON.stringify(data)] as const,
  );
  if (status !== 200) throw new Error(`${action} failed with ${status}`);
}
