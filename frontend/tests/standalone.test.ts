import {
  type Auth,
  type ConnectionOptions,
  createConnection,
  createSocket,
  ERR_CANNOT_CONNECT,
  ERR_INVALID_AUTH,
  getAuth,
} from "home-assistant-js-websocket";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ConnectionMonitor, connectStandalone, type Outage } from "#shared/gateway";
import { FakeConnection } from "./helpers";

vi.mock("home-assistant-js-websocket", async (original) => ({
  ...(await original<typeof import("home-assistant-js-websocket")>()),
  createConnection: vi.fn(),
  createSocket: vi.fn(),
  getAuth: vi.fn(),
}));

const auth = (refresh_token: string) =>
  ({
    data: { refresh_token },
    refreshAccessToken: vi.fn(async () => undefined),
  }) as unknown as Auth;
const stored = () => JSON.parse(localStorage.getItem("hassTokens") ?? "null")?.refresh_token;
const store = (refresh_token: string) =>
  localStorage.setItem("hassTokens", JSON.stringify({ refresh_token }));
const connection = () => new FakeConnection() as never;

const signIn = vi.fn(async () => undefined);

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  history.replaceState(null, "", "/wall/living_room");
});

test("a damaged login callback starts over and keeps the saved login", async () => {
  store("saved");
  history.replaceState(null, "", "/wall/living_room?auth_callback=1&code=x&state=%25");
  vi.mocked(getAuth)
    .mockRejectedValueOnce(new DOMException("bad", "InvalidCharacterError"))
    .mockResolvedValueOnce(auth("saved"));
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(location.search).toBe("");
  expect(stored()).toBe("saved");
});

test("an ended session is forgotten", async () => {
  store("ended");
  vi.mocked(getAuth).mockResolvedValueOnce(auth("ended")).mockResolvedValueOnce(auth("new"));
  vi.mocked(createConnection)
    .mockRejectedValueOnce(ERR_INVALID_AUTH)
    .mockResolvedValueOnce(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(stored()).toBeUndefined();
});

test("a login that is needed after an outage can be seen", async () => {
  store("ended");
  vi.mocked(getAuth).mockResolvedValueOnce(auth("ended")).mockResolvedValueOnce(auth("new"));
  const monitor = new ConnectionMonitor();
  let outage: Outage | undefined;
  monitor.watch((current) => {
    outage = current;
  });
  monitor.attemptFailed();
  vi.mocked(createConnection)
    .mockRejectedValueOnce(ERR_INVALID_AUTH)
    .mockResolvedValueOnce(connection());
  await connectStandalone(async () => {
    expect(outage).toBeUndefined();
    await signIn();
  }, monitor);
  expect(signIn).toHaveBeenCalledOnce();
});

test("an ended session does not remove the newer login of another tab", async () => {
  store("newer");
  vi.mocked(getAuth).mockResolvedValueOnce(auth("ended")).mockResolvedValueOnce(auth("newer"));
  vi.mocked(createConnection)
    .mockRejectedValueOnce(ERR_INVALID_AUTH)
    .mockResolvedValueOnce(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(stored()).toBe("newer");
});

test("long sessions are renewed", async () => {
  vi.useFakeTimers();
  const session = auth("a");
  vi.mocked(getAuth).mockResolvedValue(session);
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1_000);
  expect(session.refreshAccessToken).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

test("only a display without a login is asked to sign in", async () => {
  vi.mocked(getAuth).mockResolvedValue(auth("a"));
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(signIn).toHaveBeenCalledOnce();
  store("a");
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(signIn).toHaveBeenCalledOnce();
});

test("returning from the login page does not ask again", async () => {
  history.replaceState(null, "", "/wall/living_room?auth_callback=1&code=x&state=y");
  vi.mocked(getAuth).mockResolvedValue(auth("a"));
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn, new ConnectionMonitor());
  expect(signIn).not.toHaveBeenCalled();
  expect(location.search).toBe("");
});

describe("outages", () => {
  const start = new Date(2026, 11, 24, 14, 52).getTime();

  const setup = async () => {
    vi.useFakeTimers({ now: start });
    store("a");
    vi.mocked(getAuth).mockResolvedValue(auth("a"));
    const home = new FakeConnection();
    vi.mocked(createConnection).mockResolvedValue(home as never);
    const monitor = new ConnectionMonitor();
    const seen: (Outage | undefined)[] = [];
    monitor.watch((outage) => seen.push(outage));
    await connectStandalone(signIn, monitor);
    const open = vi.mocked(createConnection).mock.lastCall?.[0]?.createSocket;
    if (!open) throw new Error("Not watched");
    /** An attempt of the library. */
    const attempt = (setupRetry = 0) => open({ setupRetry } as ConnectionOptions);
    return { attempt, home, latest: () => seen[seen.length - 1] };
  };
  afterEach(() => vi.useRealTimers());

  test("follows attempts, waits and the return", async () => {
    const { attempt, home, latest } = await setup();
    expect(latest()).toBeUndefined();
    home.fire("disconnected");
    expect(latest()).toMatchObject({ since: start, failedAttempts: 0, nextAttempt: undefined });

    vi.mocked(createSocket).mockRejectedValue(ERR_CANNOT_CONNECT);
    await expect(attempt()).rejects.toBe(ERR_CANNOT_CONNECT);
    expect(latest()).toMatchObject({ failedAttempts: 1, nextAttempt: start + 1_000 });
    vi.advanceTimersByTime(1_000);
    const second = attempt();
    expect(latest()).toMatchObject({ lastAttempt: start + 1_000, nextAttempt: undefined });
    await expect(second).rejects.toBe(ERR_CANNOT_CONNECT);
    expect(latest()).toMatchObject({
      since: start,
      failedAttempts: 2,
      nextAttempt: start + 3_000,
      isNetworkDown: false,
    });
    home.fire("ready");
    expect(latest()).toBeUndefined();
  });

  test("retries the first connection itself, whatever the browser thinks of the network", async () => {
    const { attempt, latest } = await setup();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    vi.mocked(createSocket).mockResolvedValueOnce("socket" as never);
    const opened = attempt(-1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(latest()).toMatchObject({ failedAttempts: 2, isNetworkDown: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await opened).toBe("socket");
    onLine.mockRestore();
  });

  test("a login that ended is not tried again", async () => {
    const { attempt, latest } = await setup();
    vi.mocked(createSocket).mockRejectedValue(ERR_INVALID_AUTH);
    await expect(attempt(-1)).rejects.toBe(ERR_INVALID_AUTH);
    expect(latest()).toBeUndefined();
  });

  test("notices a connection that went silent", async () => {
    const { home } = await setup();
    const reconnect = vi.spyOn(home, "reconnect");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(reconnect).not.toHaveBeenCalled();
    home.ping = () => new Promise(() => undefined);
    await vi.advanceTimersByTimeAsync(30_000 + 10_000);
    expect(reconnect).toHaveBeenCalledExactlyOnceWith(true);
    window.dispatchEvent(new Event("offline"));
    expect(reconnect).toHaveBeenCalledTimes(2);
  });
});
