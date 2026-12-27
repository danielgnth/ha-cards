import { afterEach, expect, test, vi } from "vitest";
import "#shared/popup";

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

test("counts up, and only when its text changes", async () => {
  vi.useFakeTimers({ now: 0 });
  const element = document.createElement("rp-ago");
  const format = vi.fn((seconds: number) =>
    seconds < 60 ? `${Math.floor(seconds)} s` : `${Math.floor(seconds / 60)} min`,
  );
  element.format = format;
  element.since = -58;
  document.body.append(element);
  await element.updateComplete;
  const text = () => element.shadowRoot?.textContent;
  expect(text()).toBe("58 s");
  await vi.advanceTimersByTimeAsync(1_100);
  expect(text()).toBe("59 s");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(text()).toBe("1 min");
  format.mockClear();
  await vi.advanceTimersByTimeAsync(58_000);
  expect(format).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(text()).toBe("2 min");
  element.remove();
  format.mockClear();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(format).not.toHaveBeenCalled();
});
