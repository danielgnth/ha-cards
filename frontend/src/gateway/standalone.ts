import {
  type Auth,
  type AuthData,
  type Connection,
  createConnection,
  ERR_CANNOT_CONNECT,
  ERR_INVALID_AUTH,
  getAuth,
} from "home-assistant-js-websocket";

/** Same key as the official frontend, so a display that is logged in there is logged in here. */
const TOKEN_KEY = "hassTokens";
const RETRY_FOREVER = -1;
const REFRESH_MS = 24 * 60 * 60 * 1_000;

function loadTokens(): AuthData | undefined {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

function saveTokens(tokens: AuthData | null): void {
  if (tokens) localStorage.setItem(TOKEN_KEY, JSON.stringify(tokens));
  else localStorage.removeItem(TOKEN_KEY);
}

/** Another tab may have logged in again since, so only remove what is known to be invalid. */
function forgetTokens({ data }: Auth): void {
  if (loadTokens()?.refresh_token === data.refresh_token) saveTokens(null);
}

const isReturningFromLogin = (): boolean =>
  new URLSearchParams(location.search).has("auth_callback");

/** Drops the one-time login code from the address, so a reload cannot use it again. */
function clearLoginCallback(): void {
  if (location.search) history.replaceState(null, "", location.pathname);
}

async function login(): Promise<Auth> {
  const start = (): Promise<Auth> =>
    getAuth({
      hassUrl: location.origin,
      limitHassInstance: true,
      loadTokens: async () => loadTokens(),
      saveTokens,
    });
  const query = new URLSearchParams(location.search);
  if (isReturningFromLogin() && !(query.get("code") && query.get("state"))) clearLoginCallback();
  try {
    return await start();
  } catch (error) {
    const isOffline = error instanceof TypeError || error === ERR_CANNOT_CONNECT;
    if (isOffline || !isReturningFromLogin()) throw error;
    // The code is damaged or used up. Saved credentials may still be fine.
    clearLoginCallback();
    return start();
  }
}

/**
 * Home Assistant ends sessions that did not ask for a new access token in 90
 * days. The library only asks when it connects, which can be longer ago than that.
 */
function keepSessionAlive(auth: Auth): void {
  setInterval(() => {
    auth.refreshAccessToken().catch(() => undefined);
  }, REFRESH_MS);
}

async function connect(auth: Auth): Promise<Connection> {
  const connection = await createConnection({ auth, setupRetry: RETRY_FOREVER });
  connection.addEventListener("reconnect-error", (_connection, error) => {
    if (error !== ERR_INVALID_AUTH) return;
    forgetTokens(auth);
    location.reload();
  });
  keepSessionAlive(auth);
  return connection;
}

/** Opens a connection without the Home Assistant frontend, asking for login if needed. */
export async function connectStandalone(): Promise<Connection> {
  const auth = await login();
  clearLoginCallback();
  try {
    return await connect(auth);
  } catch (error) {
    if (error !== ERR_INVALID_AUTH) throw error;
    // The session was ended. Uses a newer one if there is, or shows the login page.
    forgetTokens(auth);
    return connect(await login());
  }
}
