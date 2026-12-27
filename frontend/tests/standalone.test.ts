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
    return { attempt, home, monitor, latest: () => seen[seen.length - 1] };
  };
  afterEach(() => vi.useRealTimers());

  test("grows the wait on reconnect (5, 10, 20, 40, 60, 60 s) and resets after connecting", async () => {
    const { attempt, home, latest } = await setup();
    expect(latest()).toBeUndefined();
    home.fire("disconnected");
    expect(latest()).toMatchObject({ since: start, failedAttempts: 0, nextAttempt: undefined });

    for (let i = 0; i < 6; i++) {
      vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    }
    vi.mocked(createSocket).mockResolvedValueOnce("socket" as never);

    const reconnecting = attempt(0);
    let elapsed = 0;
    for (const [index, waitSec] of [5, 10, 20, 40, 60, 60].entries()) {
      await Promise.resolve();
      await Promise.resolve();
      expect(latest()).toMatchObject({
        failedAttempts: index + 1,
        nextAttempt: start + elapsed + waitSec * 1_000,
      });
      await vi.advanceTimersByTimeAsync(waitSec * 1_000);
      elapsed += waitSec * 1_000;
    }
    expect(await reconnecting).toBe("socket");
    home.fire("ready");
    expect(latest()).toBeUndefined();

    // After a successful connection, the next outage starts over at 5 s.
    home.fire("disconnected");
    vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    vi.mocked(createSocket).mockResolvedValueOnce("socket2" as never);
    const secondOutage = attempt(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(latest()).toMatchObject({
      failedAttempts: 1,
      nextAttempt: Date.now() + 5_000,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await secondOutage).toBe("socket2");
  });

  test("retries the first connection with growing waits, whatever the browser thinks of the network", async () => {
    const { attempt, latest } = await setup();
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    vi.mocked(createSocket).mockRejectedValueOnce(ERR_CANNOT_CONNECT);
    vi.mocked(createSocket).mockResolvedValueOnce("socket" as never);
    const opened = attempt(-1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(latest()).toMatchObject({
      failedAttempts: 2,
      isNetworkDown: true,
      nextAttempt: start + 15_000,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await opened).toBe("socket");
    onLine.mockRestore();
  });

  test("tries at once on retryNow, online event, and visibilitychange to visible", async () => {
    const { attempt, monitor, latest } = await setup();
    vi.mocked(createSocket)
      .mockRejectedValueOnce(ERR_CANNOT_CONNECT)
      .mockRejectedValueOnce(ERR_CANNOT_CONNECT)
      .mockRejectedValueOnce(ERR_CANNOT_CONNECT)
      .mockRejectedValueOnce(ERR_CANNOT_CONNECT)
      .mockResolvedValueOnce("socket" as never);

    const opened = attempt(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(latest()).toMatchObject({ failedAttempts: 1, nextAttempt: start + 5_000 });

    // 1) online wakes immediately.
    window.dispatchEvent(new Event("online"));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(latest()).toMatchObject({ failedAttempts: 2, nextAttempt: start + 10_000 });

    // 2) hidden does not wake; visible wakes immediately.
    const visibility = vi.spyOn(document, "visibilityState", "get");
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(latest()?.failedAttempts).toBe(2);

    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(latest()).toMatchObject({ failedAttempts: 3, nextAttempt: start + 20_000 });
    visibility.mockRestore();

    // 3) retryNow wakes immediately AND resets the growing wait back to 5 s.
    monitor.retryNow();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(latest()).toMatchObject({ failedAttempts: 4, nextAttempt: start + 5_000 });

    await vi.advanceTimersByTimeAsync(5_000);
    expect(await opened).toBe("socket");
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
