import { expect, test } from "vitest";
import { formatTime } from "#shared/ui";

test("formats the time of a zone, and copes with one it does not know", () => {
  const date = new Date("2026-07-01T22:05:09Z");
  expect(formatTime(date, "Europe/Berlin")).toBe("00:05");
  expect(formatTime(date, "Europe/Berlin", true)).toBe("00:05:09");
  expect(formatTime(date, "Europe/Atlantis")).toBe(formatTime(date));
});
