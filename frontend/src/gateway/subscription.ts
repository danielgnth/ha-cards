import type { Connection, MessageBase } from "home-assistant-js-websocket";

export type Unsubscribe = () => void;

const RETRY_MS = 2_000;

const ignoreError = (): void => undefined;

/**
 * Subscribes and stays subscribed.
 *
 * The library re-subscribes after a reconnect but gives up when the server
 * rejects the command. That is exactly what happens while Home Assistant
 * restarts: the socket is back before this integration is loaded. A wall
 * display has nobody to press reload, so keep trying.
 *
 * `isFirst` is true for the first message of each new subscription.
 */
export function subscribePersistently<T>(
  connection: Connection,
  message: MessageBase,
  onMessage: (event: T, isFirst: boolean) => void,
): Unsubscribe {
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => Promise<void>) | undefined;

  const start = (): void => {
    const current = ++attempt;
    let isFirst = true;
    clearTimeout(retryTimer);
    stop = undefined;
    connection
      .subscribeMessage<T>(
        (event) => {
          if (current !== attempt) return;
          const first = isFirst;
          isFirst = false;
          onMessage(event, first);
        },
        message,
        { resubscribe: false },
      )
      .then(
        (unsubscribe) => {
          if (current === attempt) stop = unsubscribe;
          else unsubscribe().catch(ignoreError);
        },
        () => {
          if (current === attempt) retryTimer = setTimeout(start, RETRY_MS);
        },
      );
  };

  connection.addEventListener("ready", start);
  start();

  return () => {
    attempt++;
    clearTimeout(retryTimer);
    connection.removeEventListener("ready", start);
    stop?.().catch(ignoreError);
  };
}
