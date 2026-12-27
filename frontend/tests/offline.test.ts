import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { showOutages } from "#features/offline";
import { ConnectionMonitor } from "#shared/gateway";

const start = Date.UTC(2026, 11, 24, 13, 52);
const screen = () => document.querySelector("rp-offline");
const read = async (selector: string) => {
  await screen()?.updateComplete;
  return screen()?.shadowRoot?.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
};

beforeEach(() => vi.useFakeTimers({ now: start }));
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

test("counts down, says when it tries, and leaves with the outage", async () => {
  const monitor = new ConnectionMonitor();
  showOutages(monitor, () => ({ language: "en", time_zone: "Europe/Berlin" }));
  expect(screen()).toBeNull();

  monitor.lost();
  expect(await read("h1")).toBe("Currently offline");
  expect(await read(".state")).toBe("Connecting…");
  for (let failed = 0; failed < 3; failed++) monitor.attemptFailed();
  expect(await read(".state")).toBe("Next attempt in 3 s");
  expect(await read(".details")).toContain(
    "Last attempt at 14:52:00 Offline since 14:52 · Failed attempts: 3",
  );
  await vi.advanceTimersByTimeAsync(2_000);
  expect(await read(".state")).toBe("Next attempt in 1 s");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await read(".state")).toBe("Connecting…");

  monitor.connected();
  expect(screen()).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

test("tells apart what is missing, in the language of the display", async () => {
  const monitor = new ConnectionMonitor();
  let language = "en";
  showOutages(monitor, () => ({ language }));
  language = "de";
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  monitor.lost();
  expect(await read(".reason")).toBe("Dieses Display hat keine Netzwerkverbindung.");
  onLine.mockRestore();
  monitor.attemptStarted();
  expect(await read(".reason")).toContain("Home Assistant antwortet nicht.");
});
