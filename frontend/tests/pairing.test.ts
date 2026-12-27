import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { showPairing } from "#features/pairing";
import { type PairingGateway, pairingGateway } from "#shared/gateway";

type PairingState = Awaited<ReturnType<PairingGateway["claim"]>>;

const room = () => document.body.appendChild(document.createElement("div"));
const shownCode = async () => {
  await vi.advanceTimersByTimeAsync(0);
  return document.querySelector("rp-pairing")?.shadowRoot?.querySelector(".code")?.textContent;
};
const respond = (status: number, body: object = {}) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  document.body.replaceChildren();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function gateway(states: (PairingState | Error)[]): PairingGateway {
  let count = 0;
  return {
    request: vi.fn(async () => ({ code: `00000${++count}`, secret: `s${count}`, language: "de" })),
    claim: vi.fn(async () => {
      const state = states.shift() ?? "waiting";
      if (state instanceof Error) throw state;
      return state;
    }),
  };
}

test("shows codes until the display is logged in", async () => {
  const view = room();
  // A lost connection must not change the code somebody is typing.
  const pairing = gateway(["waiting", new TypeError(), "expired", "paired"]);
  const finished = showPairing(view, "living_room", pairing);
  expect(view.isConnected).toBe(false);
  expect(await shownCode()).toBe("000\u00a0001");
  expect(document.querySelector("rp-pairing")?.shadowRoot?.textContent).toContain("Dieses Display");
  await vi.advanceTimersByTimeAsync(4_000);
  expect(await shownCode()).toBe("000\u00a0001");
  await vi.advanceTimersByTimeAsync(2_000);
  expect(await shownCode()).toBe("000\u00a0002");
  await vi.advanceTimersByTimeAsync(2_000);
  await finished;
  expect(view.isConnected).toBe(true);
  expect(pairing.claim).toHaveBeenLastCalledWith("s2");
});

test("keeps trying while Home Assistant starts", async () => {
  const pairing = gateway([]);
  vi.mocked(pairing.request).mockRejectedValueOnce(new Error("503"));
  void showPairing(room(), "living_room", pairing);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(await shownCode()).toBe("000\u00a0001");
});

test("a user name can be used instead, and is needed outside the home", async () => {
  const pairing = gateway([]);
  const chosen = showPairing(room(), "living_room", pairing);
  await shownCode();
  document.querySelector("rp-pairing")?.shadowRoot?.querySelector("button")?.click();
  await chosen;
  // The page asks no more once the code is gone.
  await vi.advanceTimersByTimeAsync(10_000);
  expect(pairing.claim).toHaveBeenCalledTimes(0);

  respond(403);
  await showPairing(room(), "living_room", pairingGateway);
});

test("saves the login so that the first connection renews it", async () => {
  respond(200, { state: "waiting" });
  expect(await pairingGateway.claim("s")).toBe("waiting");
  expect(localStorage.getItem("hassTokens")).toBeNull();
  respond(200, { state: "paired", refresh_token: "r" });
  expect(await pairingGateway.claim("s")).toBe("paired");
  const tokens = JSON.parse(localStorage.getItem("hassTokens") ?? "{}");
  expect(tokens).toMatchObject({
    refresh_token: "r",
    hassUrl: location.origin,
    clientId: null,
    expires: 0,
  });
  respond(503);
  await expect(pairingGateway.claim("s")).rejects.toThrow("503");
});
