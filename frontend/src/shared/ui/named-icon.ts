import { AsyncDirective, type DirectiveResult, directive } from "lit/async-directive.js";

/** What draws an icon: its path, or something that becomes one as soon as it is there. */
export type IconPath = string | DirectiveResult;

type Load = (names: readonly string[]) => Promise<Readonly<Record<string, string>>>;

let load: Load | undefined;
/** Nothing for those that do not exist. */
const paths = new Map<string, string | undefined>();
const waiting = new Map<string, Set<() => void>>();

/** Says where icons come from that nobody has shown yet. Displays get theirs with the room. */
export function provideIcons(from: Load): void {
  load = from;
}

/** Asks for all icons of a page at once. */
function request(name: string, arrived: () => void): void {
  const others = waiting.get(name);
  if (others) {
    others.add(arrived);
    return;
  }
  if (waiting.size === 0) setTimeout(() => void loadAll());
  waiting.set(name, new Set([arrived]));
}

async function loadAll(): Promise<void> {
  const wanted = new Map(waiting);
  waiting.clear();
  const names = [...wanted.keys()];
  const found = await load?.(names).catch(() => ({}) as Record<string, string>);
  for (const name of names) paths.set(name, found?.[name]);
  for (const listeners of wanted.values()) for (const arrived of listeners) arrived();
}

class NamedIcon extends AsyncDirective {
  private name = "";
  private fallback = "";

  render(name: string, fallback: string): string {
    this.name = name;
    this.fallback = fallback;
    if (load && !paths.has(name)) request(name, () => this.show(name));
    return paths.get(name) ?? fallback;
  }

  private show(name: string): void {
    if (this.isConnected && name === this.name) this.setValue(paths.get(name) ?? this.fallback);
  }

  protected override reconnected(): void {
    this.show(this.name);
  }
}

/** An icon by its name in Home Assistant, such as `mdi:lamp`. Until it is there, `fallback`. */
export const namedIcon = directive(NamedIcon);
