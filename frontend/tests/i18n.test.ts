import { expect, test } from "vitest";
import { localizerFor } from "#shared/i18n";

test("tells how long ago something was", () => {
  const { ago } = localizerFor("en");
  expect([0, 8, 60, 7_300, 90_000].map(ago)).toEqual([
    "Now",
    "8 seconds ago",
    "1 minute ago",
    "2 hours ago",
    "Yesterday",
  ]);
  expect(localizerFor("de-DE").ago(120)).toBe("Vor 2 Minuten");
});

test("formats percentages like Home Assistant", () => {
  expect(localizerFor("en").percent(71)).toBe("71%");
  expect(localizerFor("de").percent(71)).toBe("71\u00a0%");
});
