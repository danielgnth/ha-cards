import type { Measure } from "./layout";

export interface Band {
  key: Measure;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Surface {
  readonly page?: HTMLElement;
  readonly groups: HTMLElement[];
  readonly bars: HTMLElement[];
  readonly triggers: HTMLButtonElement[];
  readonly popups: HTMLElementTagNameMap["rp-popup"][];
}

/**
 * The room exposes page, stack, pair and column parts. Their direct children
 * define the real gaps. Tabs and button bars size their hosts to their controls.
 * Follow open roots for the public dialog triggers, including lazy content.
 * No class names or private feature properties are part of this contract.
 */
function discover(view: HTMLElement, observer: MutationObserver): Surface {
  const groups: HTMLElement[] = [];
  const bars: HTMLElement[] = [];
  const triggers: HTMLButtonElement[] = [];
  const popups: Surface["popups"] = [];
  const visit = (root: ShadowRoot) => {
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-haspopup", "disabled", "open"],
    });
    groups.push(
      ...root.querySelectorAll<HTMLElement>('[part="stack"],[part="pair"],[part="column"]'),
    );
    bars.push(...root.querySelectorAll<HTMLElement>("rp-tabs,rp-button-bar"));
    // Only the light tile uses a long press. Never activate a power toggle.
    const action = root.host.localName === "rp-light-tile" ? "" : ":not([aria-pressed])";
    triggers.push(
      ...root.querySelectorAll<HTMLButtonElement>(
        `button[aria-haspopup="dialog"]:enabled${action}`,
      ),
    );
    popups.push(...root.querySelectorAll("rp-popup"));
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot && !node.matches("rp-icon,rp-ripple")) visit(node.shadowRoot);
    }
  };
  if (view.shadowRoot) visit(view.shadowRoot);
  const page = view.shadowRoot?.querySelector<HTMLElement>('[part="page"]');
  return { groups, bars, triggers, popups, ...(page && { page }) };
}

function measure({ page, groups, bars, popups }: Surface): Band[] {
  const bands: Band[] = [];
  if (!page) return bands;
  const dialog = popups[popups.length - 1]?.shadowRoot?.querySelector("dialog[open]");
  if (dialog) {
    if (dialog.getAnimations?.().some(({ playState }) => playState === "running")) return [];
    const { x, y, width } = dialog.getBoundingClientRect();
    return [{ key: "popup_spacing", x, y: 0, width, height: Math.max(0, y) }];
  }
  const box = page.getBoundingClientRect();
  const first = page.firstElementChild?.getBoundingClientRect();
  if (first)
    bands.push({
      key: "top_spacing",
      x: box.x,
      y: box.y,
      width: box.width,
      height: first.top - box.top,
    });
  for (const bar of bars) {
    const { x, y, width, height } = bar.getBoundingClientRect();
    if (width && height)
      bands.push({
        key: bar.localName === "rp-tabs" ? "tab_size" : "button_size",
        x,
        y,
        width,
        height,
      });
  }
  addGaps(bands, groups);
  return bands;
}

function addGaps(bands: Band[], groups: HTMLElement[]) {
  for (const group of groups) {
    let last: DOMRect | undefined;
    for (const item of group.children) {
      const rect = item.getBoundingClientRect();
      if (last && rect.top >= last.bottom)
        bands.push({
          key: "section_spacing",
          x: rect.x,
          y: last.bottom,
          width: rect.width,
          height: rect.top - last.bottom,
        });
      last = rect;
    }
  }
}

type Update = (bands: Band[], available: boolean, open: boolean) => void;

/** All coordinates stay in the iframe's viewport until the editor scales them. */
export class PreviewLayout {
  private surface: Surface;
  private readonly changes = new MutationObserver(() => this.refresh());
  private readonly resize = new ResizeObserver(() => this.draw());
  private showing = false;
  showBands(show: boolean) {
    if (show === this.showing) return;
    this.showing = show;
    this.draw();
  }
  private readonly draw = () =>
    this.update(
      this.showing ? measure(this.surface) : [],
      !!this.surface.triggers.length,
      !!this.surface.popups.length,
    );
  private readonly window: Window;
  readonly view: HTMLElement;
  private readonly update: Update;
  constructor(view: HTMLElement, update: Update) {
    this.view = view;
    this.update = update;
    this.window = view.ownerDocument.defaultView as Window;
    this.surface = this.observe();
    this.window.addEventListener("scroll", this.draw, true);
    this.window.addEventListener("resize", this.draw);
    view.addEventListener("room-loaded", this.refresh);
  }
  private observe() {
    const surface = discover(this.view, this.changes);
    this.resize.observe(this.view);
    for (const node of [...surface.groups, ...surface.bars]) this.resize.observe(node);
    for (const group of surface.groups)
      for (const child of group.children) this.resize.observe(child);
    for (const popup of surface.popups) {
      const dialog = popup.shadowRoot?.querySelector("dialog");
      if (dialog) {
        this.resize.observe(dialog);
        // Its place only counts once it has arrived there.
        for (const { finished } of dialog.getAnimations?.() ?? []) {
          void finished.then(this.draw, () => undefined);
        }
      }
    }
    return surface;
  }
  private readonly refresh = () => {
    this.changes.disconnect();
    this.resize.disconnect();
    this.surface = this.observe();
    this.draw();
  };
  open() {
    const button = this.surface.triggers[0];
    if (!button) return;
    // A light's primary click switches power. Use its documented selection event.
    const owner = (button.getRootNode() as ShadowRoot).host;
    if (owner.localName === "rp-light-tile") owner.dispatchEvent(new CustomEvent("light-selected"));
    else button.click();
  }
  close() {
    for (const popup of this.surface.popups) popup.close();
  }
  disconnect() {
    this.changes.disconnect();
    this.resize.disconnect();
    this.view.removeEventListener("room-loaded", this.refresh);
    this.window.removeEventListener("scroll", this.draw, true);
    this.window.removeEventListener("resize", this.draw);
  }
}
