import type { AuthData } from "home-assistant-js-websocket";

/** Same key as the official frontend, so a display that is logged in there is logged in here. */
const TOKEN_KEY = "hassTokens";

export function loadTokens(): AuthData | undefined {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveTokens(tokens: AuthData | null): void {
  if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  else localStorage.removeItem(TOKEN_KEY);
}
