import {
  type Auth,
  createConnection,
  ERR_INVALID_AUTH,
  getAuth,
} from "home-assistant-js-websocket";
import { beforeEach, expect, test, vi } from "vitest";
import { connectStandalone } from "#gateway";
import { FakeConnection } from "./helpers";

vi.mock("home-assistant-js-websocket", async (original) => ({
  ...(await original<typeof import("home-assistant-js-websocket")>()),
  createConnection: vi.fn(),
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
  await connectStandalone(signIn);
  expect(location.search).toBe("");
  expect(stored()).toBe("saved");
});

test("an ended session is forgotten", async () => {
  store("ended");
  vi.mocked(getAuth).mockResolvedValueOnce(auth("ended")).mockResolvedValueOnce(auth("new"));
  vi.mocked(createConnection)
    .mockRejectedValueOnce(ERR_INVALID_AUTH)
    .mockResolvedValueOnce(connection());
  await connectStandalone(signIn);
  expect(stored()).toBeUndefined();
});

test("an ended session does not remove the newer login of another tab", async () => {
  store("newer");
  vi.mocked(getAuth).mockResolvedValueOnce(auth("ended")).mockResolvedValueOnce(auth("newer"));
  vi.mocked(createConnection)
    .mockRejectedValueOnce(ERR_INVALID_AUTH)
    .mockResolvedValueOnce(connection());
  await connectStandalone(signIn);
  expect(stored()).toBe("newer");
});

test("long sessions are renewed", async () => {
  vi.useFakeTimers();
  const session = auth("a");
  vi.mocked(getAuth).mockResolvedValue(session);
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn);
  await vi.advanceTimersByTimeAsync(25 * 60 * 60 * 1_000);
  expect(session.refreshAccessToken).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

test("only a display without a login is asked to sign in", async () => {
  vi.mocked(getAuth).mockResolvedValue(auth("a"));
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn);
  expect(signIn).toHaveBeenCalledOnce();
  store("a");
  await connectStandalone(signIn);
  expect(signIn).toHaveBeenCalledOnce();
});

test("returning from the login page does not ask again", async () => {
  history.replaceState(null, "", "/wall/living_room?auth_callback=1&code=x&state=y");
  vi.mocked(getAuth).mockResolvedValue(auth("a"));
  vi.mocked(createConnection).mockResolvedValue(connection());
  await connectStandalone(signIn);
  expect(signIn).not.toHaveBeenCalled();
  expect(location.search).toBe("");
});
