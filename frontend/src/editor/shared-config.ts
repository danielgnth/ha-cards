import { DEFAULTS, SHARED_GROUPS, type SharedConfig } from "./protocol.generated";

/** The global settings. The integration fills in most of them. */
export type Defaults = SharedConfig & Required<Omit<SharedConfig, "tts_engine">>;

export type Group = keyof typeof SHARED_GROUPS;

export const isFollowing = (config: SharedConfig, group: Group): boolean =>
  SHARED_GROUPS[group].every((key) => config[key] === undefined);

export function follow<T extends SharedConfig>(config: T, group: Group): T {
  const keys: readonly string[] = SHARED_GROUPS[group];
  return Object.fromEntries(Object.entries(config).filter(([key]) => !keys.includes(key))) as T;
}

/** What applies to a room in this group: the global settings, or all of its own. */
export const effective = (config: SharedConfig, defaults: Defaults, group: Group): SharedConfig =>
  isFollowing(config, group) ? defaults : { ...DEFAULTS.SharedConfig, ...config };

/** Starts with what the room looked like before, so nothing changes yet. */
export function detach<T extends SharedConfig>(config: T, defaults: Defaults, group: Group): T {
  const all = defaults;
  const own = SHARED_GROUPS[group].filter((key) => all[key] !== undefined);
  return { ...config, ...Object.fromEntries(own.map((key) => [key, all[key]])) };
}

export const pick = (config: SharedConfig, group: Group): SharedConfig =>
  Object.fromEntries(SHARED_GROUPS[group].map((key) => [key, config[key]]));
