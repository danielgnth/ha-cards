import type { ReactiveControllerHost } from "lit";
import { expect, test, vi } from "vitest";
import { LazyPopup } from "#session";

test("only what was asked for last counts, however long the code takes to load", async () => {
  const host = { addController: vi.fn(), requestUpdate: vi.fn() };
  let loaded: () => void = () => undefined;
  const load = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        loaded = resolve;
      }),
  );
  const popup = new LazyPopup<string>(host as unknown as ReactiveControllerHost, load);
  popup.hostConnected();
  const closed = popup.open("closed before it was there");
  popup.close();
  loaded();
  await closed;
  expect(popup.subject).toBeUndefined();

  const first = popup.open("first");
  const finishFirst = loaded;
  const second = popup.open("second");
  loaded();
  await second;
  finishFirst();
  await first;
  expect(popup.subject).toBe("second");
  popup.handleEvent();
  expect(popup.subject).toBeUndefined();
  popup.hostDisconnected();
});
