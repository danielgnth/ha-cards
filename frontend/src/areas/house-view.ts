import { mdiPause, mdiPlay, mdiWall, mdiWeatherSunny } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { AreaInfo, EntityStates, House, Surroundings } from "#domain";
import { type Backdrop, type SunPlace, sunAt } from "#house3d";
import { buttonReset } from "#ui";
import { type AreasHass, haTemperatureUnit } from "./hass";
import { areasStyles } from "./styles";
import type { AreasTexts } from "./texts";

const BACKDROPS: readonly Backdrop[] = ["studio", "ground", "sky"];
const BACKDROP_KEY = "rp-areas-backdrop";
const DAY = 24 * 60;
/** In minutes of the day for each second. */
const SPEED = 60;

function loadBackdrop(): Backdrop {
  try {
    const stored = window.localStorage.getItem(BACKDROP_KEY);
    return BACKDROPS.find((backdrop) => backdrop === stored) ?? "sky";
  } catch {
    return "sky";
  }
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

/** When a day begins at home. */
export function midnightOf(day: string, timeZone?: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  const there = homeTime(utc, timeZone);
  // West of Greenwich, it is still the evening before.
  return utc - (there.day < day ? there.minutes - DAY : there.minutes) * 60_000;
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
        height: 540px;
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
          height: 360px;
        }
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) areas: readonly AreaInfo[] = [];
  @property({ attribute: false }) states: EntityStates = new Map();
  @property({ attribute: false }) planId: string | null = null;
  @property({ attribute: false }) surroundings?: Surroundings | null | undefined;
  @property({ attribute: false }) texts!: AreasTexts;
  @property({ attribute: false }) source?: AreasHass | undefined;
  @state() private hasHighWalls = false;
  @state() private backdrop = loadBackdrop();
  /** In minutes since midnight, or nothing for right now. */
  @state() private minutes?: number | undefined;
  /** Nothing for today. */
  @state() private day?: string | undefined;
  @state() private isPlaying = false;
  private frame = 0;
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

  private get sun(): SunPlace | undefined {
    const { latitude, longitude } = this.source?.config ?? {};
    if (latitude === undefined || longitude === undefined) return undefined;
    if (this.minutes === undefined) return sunAt(Date.now(), latitude, longitude);
    const midnight = midnightOf(this.day ?? this.now.day, this.source?.config?.time_zone);
    return sunAt(midnight + this.minutes * 60_000, latitude, longitude);
  }

  protected override render(): TemplateResult {
    const { texts, isFloor } = this;
    return html`
      <rp-house-3d
        .house=${this.house}
        .areas=${this.areas}
        .states=${this.states}
        .planId=${this.planId}
        .hasHighWalls=${this.hasHighWalls}
        .backdrop=${this.backdrop}
        .surroundings=${this.surroundings}
        .sun=${this.sun}
        .temperatureUnit=${haTemperatureUnit(this.source)}
        .unavailableText=${texts.ed_3d_unavailable}
      ></rp-house-3d>
      <div class="tools">
        ${isFloor ? this.renderWalls() : this.renderBackdrops()}
        ${this.source?.config?.latitude === undefined ? nothing : this.renderTime()}
      </div>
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
    `;
  }

  private renderTime(): TemplateResult {
    const { texts, minutes, isPlaying } = this;
    const { now } = this;
    const shown = Math.round(minutes ?? now.minutes);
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
    try {
      window.localStorage.setItem(BACKDROP_KEY, chosen);
    } catch {
      // Then it is only kept for now.
    }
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
