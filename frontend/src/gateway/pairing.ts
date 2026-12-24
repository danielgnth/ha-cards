import { saveTokens } from "./tokens";

const URL = "/api/room_panels/pairing";

export interface PairingRequest {
  /** Shown on the display and entered in the editor. */
  readonly code: string;
  /** Only this display knows it. Needed to pick up the login. */
  readonly secret: string;
  readonly language: string;
}

export type PairingState = "waiting" | "expired" | "paired";

/** Logs in a display with a code instead of a password. */
export interface PairingGateway {
  /** `null` means that displays may not be paired from here, such as from outside the home. */
  request(slug: string): Promise<PairingRequest | null>;
  /** Saves the login once the code was entered. */
  claim(secret: string): Promise<PairingState>;
}

const post = (url: string, data: object): Promise<Response> =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(`Pairing failed with status ${response.status}`);
  return response.json();
}

export const pairingGateway: PairingGateway = {
  request: async (slug) => {
    const response = await post(URL, { slug });
    return response.status === 403 ? null : read<PairingRequest>(response);
  },

  claim: async (secret) => {
    const { state, refresh_token } = await read<{
      state: PairingState;
      refresh_token?: string;
    }>(await post(`${URL}/claim`, { secret }));
    if (refresh_token) {
      saveTokens({
        hassUrl: location.origin,
        // The login belongs to a system user, not to an app that asked for it.
        clientId: null,
        refresh_token,
        // Already expired, so connecting fetches the first one.
        access_token: "",
        expires: 0,
        expires_in: 0,
      });
    }
    return state;
  },
};
