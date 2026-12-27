import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { showOutages } from "#features/offline";
import { ConnectionMonitor } from "#shared/gateway";

const start = Date.UTC(2026, 11, 24, 13, 52);
const screen = () => document.querySelector("rp-offline");
const query = <T extends Element>(selector: string): T | null =>
  screen()?.shadowRoot?.querySelector<T>(selector) ?? null;
const read = async (selector: string) => {
  await screen()?.updateComplete;
  return query(selector)?.textContent?.replace(/\s+/g, " ").trim();
};

beforeEach(() => vi.useFakeTimers({ now: start }));
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

test("counts down with growing waits, disables the button while trying, and leaves with the outage", async () => {
  const monitor = new ConnectionMonitor();
  showOutages(monitor, () => ({ language: "en", time_zone: "Europe/Berlin" }));
  expect(screen()).toBeNull();

  monitor.lost();
  expect(await read("h1")).toBe("Currently offline");
  expect(await read(".state")).toBe("Connecting…");
  expect(await read(".retry")).toBe("Connecting…");
  expect(query<HTMLButtonElement>(".retry")?.disabled).toBe(true);

  expect(monitor.attemptFailed()).toBe(5_000);
  expect(await read(".state")).toBe("Next attempt in 5 s");
  expect(await read(".retry")).toBe("Try again now");
  expect(query<HTMLButtonElement>(".retry")?.disabled).toBe(false);

  expect(monitor.attemptFailed()).toBe(10_000);
  expect(monitor.attemptFailed()).toBe(20_000);
  expect(await read(".state")).toBe("Next attempt in 20 s");
  expect(await read(".details")).toContain(
    "Last attempt at 14:52:00 Offline since 14:52 · Failed attempts: 3",
  );
  await vi.advanceTimersByTimeAsync(19_000);
  expect(await read(".state")).toBe("Next attempt in 1 s");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await read(".state")).toBe("Connecting…");
  expect(query<HTMLButtonElement>(".retry")?.disabled).toBe(true);

  monitor.connected();
  expect(screen()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

test("Try again now wakes the wait at once and starts the growing delay over", async () => {
  const monitor = new ConnectionMonitor();
  showOutages(monitor, () => ({ language: "en" }));
  monitor.lost();
  expect(monitor.attemptFailed()).toBe(5_000);
  expect(monitor.attemptFailed()).toBe(10_000);
  expect(monitor.attemptFailed()).toBe(20_000);

  let woke = false;
  const waiting = monitor.wait(20_000).then(() => {
    woke = true;
  });
  await screen()?.updateComplete;
  query<HTMLButtonElement>(".retry")?.click();
  await waiting;
  expect(woke).toBe(true);
  // The growing wait starts over at 5 s.
  expect(monitor.attemptFailed()).toBe(5_000);
  expect(monitor.attemptFailed()).toBe(10_000);
});

test("tells apart what is missing, in the language of the display", async () => {
  const monitor = new ConnectionMonitor();
  let language = "en";
  showOutages(monitor, () => ({ language }));
  language = "de";
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  monitor.lost();
  expect(await read(".reason")).toBe("Dieses Display hat keine Netzwerkverbindung.");
  expect(await read(".retry")).toBe("Verbindet…");
  onLine.mockRestore();
  monitor.attemptFailed();
  expect(await read(".retry")).toBe("Jetzt erneut versuchen");
  monitor.attemptStarted();
  expect(await read(".reason")).toContain("Home Assistant antwortet nicht.");
});
