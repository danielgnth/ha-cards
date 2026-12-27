import { mdiHandBackRightOutline } from "@mdi/js";
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { areasStyles } from "#shared/areas-kit";
import type { HoldEnd, House } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { updateByHand } from "./heating";
import type { ScheduleTexts } from "./texts";

const DURATIONS = [30, 60, 120, 240];
const ENDS: readonly HoldEnd[] = ["duration", "next", "earlier"];

const duration = (minutes: number): string =>
  minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;

/** How long a thermostat keeps what somebody sets by hand. The same for the whole house. */
@customElement("rp-schedule-by-hand")
export class ScheduleByHand extends LitElement {
  static override styles = [
    buttonReset,
    areasStyles,
    css`
      :host {
        display: block;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px 12px;
        min-height: 44px;
      }
      input.minutes {
        width: 76px;
        height: 32px;
      }
    `,
  ];

  @property({ attribute: false }) house!: House;
  @property({ attribute: false }) texts!: ScheduleTexts;
  @state() private isOther = false;

  protected override render(): TemplateResult {
    const { texts } = this;
    const { minutes, end } = this.house.by_hand;
    const isOther = this.isOther || !DURATIONS.includes(minutes);
    const ends: Readonly<Record<HoldEnd, string>> = {
      duration: texts.by_hand_end_duration,
      next: texts.by_hand_end_next,
      earlier: texts.by_hand_end_earlier,
    };
    return html`
      <div class="card">
        <h3>
          <rp-icon .path=${mdiHandBackRightOutline}></rp-icon>${texts.by_hand_heading}
        </h3>
        <p class="note">${texts.by_hand_note}</p>
        <div class="line">
          <span>${texts.by_hand_end}</span>
          <div class="chips">
            ${ENDS.map(
              (key) => html`
                <button class="chip" aria-pressed=${end === key} data-end=${key} @click=${this.pickEnd}>
                  ${ends[key]}
                </button>
              `,
            )}
          </div>
        </div>
        ${
          end === "next"
            ? nothing
            : html`
                <div class="line">
                  <span>${texts.by_hand_duration}</span>
                  <div class="chips">
                    ${DURATIONS.map(
                      (value) => html`
                        <button
                          class="chip"
                          aria-pressed=${!isOther && minutes === value}
                          data-minutes=${value}
                          @click=${this.pickDuration}
                        >
                          ${duration(value)}
                        </button>
                      `,
                    )}
                    <button class="chip" aria-pressed=${isOther} data-act="other" @click=${this.other}>
                      ${texts.by_hand_other}
                    </button>
                    ${
                      isOther
                        ? html`
                            <input
                              class="field minutes"
                              type="number"
                              min="5"
                              max="1440"
                              step="5"
                              required
                              aria-label=${texts.by_hand_minutes}
                              .value=${String(minutes)}
                              @change=${this.typeMinutes}
                            />
                            min
                          `
                        : nothing
                    }
                  </div>
                </div>
              `
        }
      </div>
    `;
  }

  private announce(house: House): void {
    this.dispatchEvent(new CustomEvent("house-edit", { detail: house }));
  }

  private pickEnd(event: Event): void {
    const end = (event.currentTarget as HTMLElement).dataset["end"] as HoldEnd;
    this.announce(updateByHand(this.house, { end }));
  }

  private pickDuration(event: Event): void {
    this.isOther = false;
    const minutes = Number((event.currentTarget as HTMLElement).dataset["minutes"]);
    this.announce(updateByHand(this.house, { minutes }));
  }

  private other(): void {
    this.isOther = true;
  }

  private typeMinutes(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const minutes = Math.round(Number(input.value));
    if (minutes >= 5 && minutes <= 1440) this.announce(updateByHand(this.house, { minutes }));
    else input.value = String(this.house.by_hand.minutes);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-schedule-by-hand": ScheduleByHand;
  }
}
