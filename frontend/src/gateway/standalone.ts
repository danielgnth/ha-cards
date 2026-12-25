import {
  type Auth,
  type Connection,
  type ConnectionOptions,
  createConnection,
  createSocket,
  ERR_CANNOT_CONNECT,
  ERR_INVALID_AUTH,
  getAuth,
  type HaWebSocket,
} from "home-assistant-js-websocket";
import type { ConnectionMonitor } from "./connection-monitor";
import { loadTokens, saveTokens } from "./tokens";

const RETRY_FOREVER = -1;
const REFRESH_MS = 24 * 60 * 60 * 1_000;
const PING_MS = 30_000;
const PING_TIMEOUT_MS = 10_000;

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

const createAuth = (): Promise<Auth> =>
  getAuth({
    hassUrl: location.origin,
    limitHassInstance: true,
    loadTokens: async () => loadTokens(),
    saveTokens,
  });

/** Logs in a display. Home Assistant's login page follows if there are no tokens afterwards. */
export type SignIn = () => Promise<void>;

async function login(signIn: SignIn, monitor: ConnectionMonitor): Promise<Auth> {
  const query = new URLSearchParams(location.search);
  if (query.get("code") && query.get("state") && isReturningFromLogin()) {
    try {
      return await createAuth();
    } catch (error) {
      if (error instanceof TypeError || error === ERR_CANNOT_CONNECT) throw error;
      // The code is damaged or used up. Saved credentials may still be fine.
    }
  }
  if (isReturningFromLogin()) clearLoginCallback();
  if (!loadTokens()) {
    // Whoever has to log in has to see it, and not the outage before.
    monitor.connected();
    await signIn();
  }
  return createAuth();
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

/** Tries as the library would, but tells the monitor. */
async function openSocket(
  options: ConnectionOptions,
  monitor: ConnectionMonitor,
): Promise<HaWebSocket> {
  for (;;) {
    monitor.attemptStarted();
    try {
      return await createSocket({ ...options, setupRetry: 0 });
    } catch (error) {
      if (error === ERR_INVALID_AUTH) throw error;
      const wait = monitor.attemptFailed();
      // The library waits by itself, except for the very first connection.
      if (options.setupRetry === 0) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

/** Without a network, nobody closes the connection. It would look fine for minutes. */
function noticeSilence(connection: Connection): void {
  const reconnect = (): void => connection.reconnect(true);
  window.addEventListener("offline", reconnect);
  setInterval(async () => {
    if (!connection.connected) return;
    const timeout = setTimeout(reconnect, PING_TIMEOUT_MS);
    await connection.ping().catch(() => undefined);
    clearTimeout(timeout);
  }, PING_MS);
}

async function connect(auth: Auth, monitor: ConnectionMonitor): Promise<Connection> {
  const connection = await createConnection({
    auth,
    setupRetry: RETRY_FOREVER,
    createSocket: (options) => openSocket(options, monitor),
  });
  monitor.connected();
  connection.addEventListener("ready", () => monitor.connected());
  connection.addEventListener("disconnected", () => monitor.lost());
  noticeSilence(connection);
  connection.addEventListener("reconnect-error", (_connection, error) => {
    if (error !== ERR_INVALID_AUTH) return;
    forgetTokens(auth);
    location.reload();
  });
  keepSessionAlive(auth);
  return connection;
}

/** Opens a connection without the Home Assistant frontend. Calls `signIn` if a login is needed. */
export async function connectStandalone(
  signIn: SignIn,
  monitor: ConnectionMonitor,
): Promise<Connection> {
  const auth = await login(signIn, monitor);
  clearLoginCallback();
  try {
    return await connect(auth, monitor);
  } catch (error) {
    if (error !== ERR_INVALID_AUTH) throw error;
    // The session was ended. Uses a newer one if there is, or asks for a login.
    forgetTokens(auth);
    return connect(await login(signIn, monitor), monitor);
  }
}
