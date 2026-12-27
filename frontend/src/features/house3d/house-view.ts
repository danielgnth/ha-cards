import { mdiPause, mdiPlay, mdiSunAngleOutline, mdiWall, mdiWeatherSunny } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type AreasHass, type AreasTexts, areasStyles, haTemperatureUnit } from "#shared/areas-kit";
import type { AreaInfo, EntityStates, House, RoomSummary, Surroundings } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { dayOfSun, type SunPlace, sunAt } from "./sun";
import type { Backdrop } from "./terrain";

type Place = readonly [latitude: number, longitude: number];

const BACKDROPS: readonly Backdrop[] = ["studio", "ground", "sky"];
const BACKDROP_KEY = "rp-areas-backdrop";
const SUN_PATH_KEY = "rp-areas-sun-path";
const DAY = 24 * 60;
/** In minutes of the day for each second. */
const SPEED = 60;

/** What this browser has chosen before. */
function recall(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Then it is only kept for now.
  }
}

function loadBackdrop(): Backdrop {
  const stored = recall(BACKDROP_KEY);
  return BACKDROPS.find((backdrop) => backdrop === stored) ?? "sky";
}

const pad = (value: number): string => String(value).padStart(2, "0");
/** What the calendar and the clock at home say, wherever one looks from. */
export function homeTime(
  time: number,
  timeZone?: string,
): { readonly day: string; readonly minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    ...(timeZone && { timeZone }),
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(time);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  return {
    day: `${part("year")}-${part("month")}-${part("day")}`,
    minutes: Number(part("hour")) * 60 + Number(part("minute")),
  };
}

/** How long after the beginning of a day a time is, in minutes on the clock at home. */
function minutesInto(day: string, time: number, timeZone?: string): number {
  const there = homeTime(time, timeZone);
  if (there.day === day) return there.minutes;
  return there.minutes + (there.day > day ? DAY : -DAY);
}

/** When a day begins at home. */
export function midnightOf(day: string, timeZone?: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const first = utc - minutesInto(day, utc, timeZone) * 60_000;
  // The clock may have been changed in between.
  return first - minutesInto(day, first, timeZone) * 60_000;
}

/** When a clock at home shows a time, also on days on which it is put forward or back. */
export function timeAt(day: string, minutes: number, timeZone?: string): number {
  const guess = midnightOf(day, timeZone) + minutes * 60_000;
  const off = minutesInto(day, guess, timeZone) - Math.floor(minutes);
  const time = guess - off * 60_000;
  // Some times are left out when it is put forward.
  return minutesInto(day, time, timeZone) === Math.floor(minutes) ? time : guess;
}

/** The house in 3D, with what is around it and the time of the day. */
@customElement("rp-areas-3d")
export class AreasHouseView extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
      }
      rp-house-3d {
        width: 100%;
        height: var(--rp-3d-height, 540px);
      }
      .tools {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px 14px;
        margin-top: 10px;
        min-height: 36px;
        color: var(--ba-sub);
        font-size: 13px;
      }
      .time {
        display: flex;
        flex: 1 1 320px;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .time input[type="range"] {
        flex: 1;
        min-width: 80px;
        height: 32px;
        accent-color: var(--ba-pri);
        cursor: pointer;
      }
      .time input[type="date"] {
        width: 136px;
      }
      .clock {
        min-width: 40px;
        color: var(--ba-fg);
        font-variant-numeric: tabular-nums;
        text-align: right;
      }
      .round {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        background: var(--ba-soft);
        --rp-icon-size: 18px;
      }
      @media (max-width: 700px) {
        rp-house-3d {
          height: var(--rp-3d-height, 360px);
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  /** What displays on the walls can show. */
  @property({ attribute: false }) panels: readonly RoomSummary[] = [];
  @property({ attribute: false }) planId: string | null = null;
  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass | undefined;
  /** The area to look at closely, on the floor that is open. */
  @property({ attribute: false }) areaId?: string | undefined;
  /** Without anything to set, as a small picture next to something else. */
  @property({ type: Boolean }) isPlain = false;
  @state() private hasHighWalls = false;
  @state() private backdrop = loadBackdrop();
  @state() private hasSunPath = recall(SUN_PATH_KEY) !== "false";
  /** In minutes since midnight, or nothing for right now. */
  @state() private minutes?: number | undefined;
  /** Nothing for today. */
  @state() private day?: string | undefined;
  @state() private isPlaying = false;
  private frame = 0;
  private sunWay?: { readonly key: string; readonly way: readonly SunPlace[] };
  private clock = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    // The sun goes on while somebody looks.
    this.clock = window.setInterval(() => {
      if (this.minutes === undefined) this.requestUpdate();
    }, 60_000);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.clearInterval(this.clock);
    this.pause();
  }

  private get now(): ReturnType<typeof homeTime> {
    return homeTime(Date.now(), this.source?.config?.time_zone);
  }

  private get isFloor(): boolean {
    return this.house.plans.some(({ id, building }) => id === this.planId && building !== null);
  }

  /** The one the map was asked about, or else that of Home Assistant. */
  private get place(): Place | undefined {
    const { latitude, longitude } =
      this.surroundings?.latitude === undefined ? (this.source?.config ?? {}) : this.surroundings;
    return latitude === undefined || longitude === undefined ? undefined : [latitude, longitude];
  }

  private get midnight(): number {
    return midnightOf(this.day ?? this.now.day, this.source?.config?.time_zone);
  }

  /** Not always a day later. */
  private get nextMidnight(): number {
    const noon = Date.parse(`${this.day ?? this.now.day}T12:00:00Z`);
    const next = new Date(noon + DAY * 60_000).toISOString().slice(0, 10);
    return midnightOf(next, this.source?.config?.time_zone);
  }

  private get sun(): SunPlace | undefined {
    const { place, minutes } = this;
    if (!place) return undefined;
    const { day = this.now.day } = this;
    const zone = this.source?.config?.time_zone;
    return sunAt(minutes === undefined ? Date.now() : timeAt(day, minutes, zone), ...place);
  }

  /** Stays the same all day, as the way of the sun is drawn again whenever it changes. */
  private get sunDay(): readonly SunPlace[] {
    const { place, midnight } = this;
    if (!place) return [];
    const key = [midnight, ...place].join();
    if (this.sunWay?.key !== key)
      this.sunWay = { key, way: dayOfSun(midnight, this.nextMidnight, ...place) };
    return this.sunWay.way;
  }

  protected override render(): TemplateResult {
    const { texts, isFloor } = this;
    return html`
      <rp-house-3d
        .house=${this.house}
        .areas=${this.areas}
        .states=${this.states}
        .panels=${this.panels}
        .planId=${this.planId}
        .areaId=${this.areaId}
        .hasHighWalls=${this.hasHighWalls}
        .backdrop=${this.backdrop}
        .surroundings=${this.surroundings}
        .sun=${this.sun}
        .sunDay=${this.sunDay}
        .hasSunPath=${this.hasSunPath && this.place !== undefined}
        .temperatureUnit=${haTemperatureUnit(this.source)}
        .unavailableText=${texts.ed_3d_unavailable}
      ></rp-house-3d>
      ${
        this.isPlain
          ? nothing
          : html`<div class="tools">
              ${isFloor ? this.renderWalls() : this.renderBackdrops()}
              ${this.place ? this.renderTime() : nothing}
            </div>`
      }
    `;
  }

  private renderWalls(): TemplateResult {
    return html`
      <button class="chip" aria-pressed=${this.hasHighWalls} @click=${this.toggleWalls}>
        <rp-icon .path=${mdiWall}></rp-icon>${this.texts.ed_high_walls}
      </button>
    `;
  }

  private renderBackdrops(): TemplateResult {
    const { texts } = this;
    return html`
      <span class="seg" role="group" aria-label=${texts.backdrop}>
        ${BACKDROPS.map(
          (backdrop) => html`
            <button
              aria-pressed=${backdrop === this.backdrop}
              data-backdrop=${backdrop}
              @click=${this.chooseBackdrop}
            >${texts[`backdrop_${backdrop}`]}</button>
          `,
        )}
      </span>
      ${this.backdrop === "sky" && this.place ? this.renderSunPath() : nothing}
    `;
  }

  private renderSunPath(): TemplateResult {
    return html`
      <button class="chip" aria-pressed=${this.hasSunPath} @click=${this.toggleSunPath}>
        <rp-icon .path=${mdiSunAngleOutline}></rp-icon>${this.texts.sun_path}
      </button>
    `;
  }

  private renderTime(): TemplateResult {
    const { texts, minutes, isPlaying } = this;
    const { now } = this;
    const shown = Math.round(minutes ?? now.minutes) % DAY;
    const clock = `${pad(Math.floor(shown / 60))}:${pad(shown % 60)}`;
    return html`
      <span class="time">
        <button class="chip" aria-pressed=${minutes === undefined} @click=${this.showNow}>
          <rp-icon .path=${mdiWeatherSunny}></rp-icon>${texts.time_now}
        </button>
        <button
          class="round"
          aria-label=${isPlaying ? texts.time_stop : texts.time_play}
          title=${isPlaying ? texts.time_stop : texts.time_play}
          @click=${this.togglePlaying}
        ><rp-icon .path=${isPlaying ? mdiPause : mdiPlay}></rp-icon></button>
        <input
          type="range"
          min="0"
          max=${DAY - 1}
          step="5"
          aria-label=${texts.time_of_day}
          aria-valuetext=${clock}
          .value=${String(shown)}
          @input=${this.chooseTime}
        />
        <span class="clock">${clock}</span>
        <input
          class="field"
          type="date"
          aria-label=${texts.time_day}
          .value=${this.day ?? now.day}
          @change=${this.chooseDay}
        />
      </span>
    `;
  }

  private toggleWalls(): void {
    this.hasHighWalls = !this.hasHighWalls;
  }

  private chooseBackdrop(event: Event): void {
    const chosen = (event.currentTarget as HTMLElement).dataset["backdrop"] as Backdrop;
    this.backdrop = chosen;
    remember(BACKDROP_KEY, chosen);
  }

  private toggleSunPath(): void {
    this.hasSunPath = !this.hasSunPath;
    remember(SUN_PATH_KEY, String(this.hasSunPath));
  }

  private showNow(): void {
    this.pause();
    this.minutes = undefined;
    this.day = undefined;
  }

  private chooseTime(event: Event): void {
    this.pause();
    this.minutes = Number((event.currentTarget as HTMLInputElement).value);
  }

  private chooseDay(event: Event): void {
    const { value } = event.currentTarget as HTMLInputElement;
    if (!value) return;
    this.day = value;
    this.minutes ??= 12 * 60;
  }

  private togglePlaying(): void {
    if (this.isPlaying) {
      this.pause();
      return;
    }
    this.minutes ??= this.now.minutes;
    this.isPlaying = true;
    this.play(performance.now());
  }

  private play(before: number): void {
    this.frame = requestAnimationFrame((time) => {
      const passed = Math.max(0, time - before) / 1000;
      this.minutes = ((this.minutes ?? 0) + passed * SPEED) % DAY;
      this.play(time);
    });
  }

  private pause(): void {
    cancelAnimationFrame(this.frame);
    this.isPlaying = false;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-areas-3d": AreasHouseView;
  }
}
