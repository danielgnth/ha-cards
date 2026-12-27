import { html, render } from "lit";
import { expect, test, vi } from "vitest";
import { namedIcon, provideIcons } from "#shared/ui";

const drawn = (host: HTMLElement) => [...host.querySelectorAll("rp-icon")].map(({ path }) => path);

test("icons are asked for once, all together, and replace what stood in for them", async () => {
  const host = document.createElement("div");
  document.body.append(host);
  const draw = (names: readonly string[]) =>
    render(
      html`${names.map((name) => html`<rp-icon .path=${namedIcon(name, "usual")}></rp-icon>`)}`,
      host,
    );
  // Displays have nobody to ask.
  draw(["mdi:lamp"]);
  expect(drawn(host)).toEqual(["usual"]);

  const load = vi.fn(async () => ({ "mdi:lamp": "M1", "mdi:sofa": "M2" }));
  provideIcons(load);
  const names = ["mdi:lamp", "mdi:sofa", "mdi:lamp", "mdi:missing"];
  draw(names);
  await vi.waitFor(() => expect(drawn(host)).toEqual(["M1", "M2", "M1", "usual"]));
  draw([...names].reverse());
  expect(drawn(host)).toEqual(["usual", "M1", "M2", "M1"]);
  await new Promise((resolve) => setTimeout(resolve));
  expect(load.mock.calls).toEqual([[["mdi:lamp", "mdi:sofa", "mdi:missing"]]]);
  host.remove();
});
