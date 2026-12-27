import { type EntityState, stringAttribute } from "#shared/domain";

/**
 * Where to load the picture of a camera from. The token is part of its state and
 * changes every few minutes. `undefined` while the camera is unavailable.
 */
export function cameraUrl(
  kind: "camera_proxy" | "camera_proxy_stream",
  entityId: string,
  entity: EntityState | undefined,
  query: Readonly<Record<string, number>> = {},
): string | undefined {
  const token = stringAttribute(entity, "access_token");
  if (!token || entity?.state === "unavailable") return undefined;
  const parameters = new URLSearchParams({ token });
  for (const [key, value] of Object.entries(query)) parameters.set(key, String(value));
  return `/api/${kind}/${entityId}?${parameters}`;
}
