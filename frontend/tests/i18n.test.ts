import { expect, test } from "vitest";
import { createLocalizer } from "#i18n";

test("tells how long ago something was", () => {
  const { ago } = createLocalizer("en");
  expect([0, 8, 60, 7_300, 90_000].map(ago)).toEqual([
    "Now",
    "8 seconds ago",
    "1 minute ago",
    "2 hours ago",
    "Yesterday",
  ]);
  expect(createLocalizer("de-DE").ago(120)).toBe("Vor 2 Minuten");
});

test("formats percentages like Home Assistant", () => {
  expect(createLocalizer("en").percent(71)).toBe("71%");
  expect(createLocalizer("de").percent(71)).toBe("71\u00a0%");
});
