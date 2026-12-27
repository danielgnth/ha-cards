import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import "./icon";
import "./ripple";
import { buttonReset } from "./tokens";

export interface BarButton {
  readonly key: string;
  readonly accent?: string | undefined;
  readonly label: string;
  /** Used when space is tight. */
  readonly short?: string;
  readonly icon?: string | null;
  /** Used without a text, if the usual icon does not explain itself then. */
  readonly sign?: string;
}

/** How much the buttons leave out to fit. Those with a `short` text begin. */
const Fit = { full: 0, short: 1, signs: 2, icons: 3 } as const;

/**
 * Buttons next to a heading, always in one line. Fires `button-pressed` with the key.
 */
@customElement("rp-button-bar")
export class ButtonBar extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: flex;
        min-width: 0;
        gap: 6px;
        /* Only if not even the icons fit. */
        overflow-x: auto;
        scrollbar-width: none;
        --height: var(--rp-button-height, 32px);
      }
      :host::-webkit-scrollbar {
        display: none;
      }
      /* As high as every heading, so that it does not push the sections apart. */
      button {
        position: relative;
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        gap: 6px;
        box-sizing: border-box;
        min-width: calc(var(--height) * 1.25);
        height: var(--height);
        padding: 0 calc(var(--height) * 0.375);
        overflow: hidden;
        border-radius: calc(var(--height) / 2);
        background: var(--rp-accent-surface);
        color: var(--rp-accent);
        font-size: calc(5px + var(--height) / 4);
        font-weight: 500;
        --rp-icon-size: calc(var(--height) / 2);
        --rp-ripple-color: var(--rp-accent);
      }
      button:focus-visible {
        outline-offset: -2px;
      }
      span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .tight {
        flex-shrink: 1;
        min-width: var(--height);
        padding: 0 calc(var(--height) / 4);
      }
    `,
  ];

  @property({ attribute: false }) buttons: readonly BarButton[] = [];

  @state() private fit: number = Fit.full;
  private labels = "";
  private measured = "";
  private readonly resizeObserver = new ResizeObserver(() => {
    // Not its own width, which depends on what is left out.
    const measured = `${this.parentElement?.clientWidth} ${this.clientHeight}`;
    if (measured === this.measured) return;
    this.measured = measured;
    this.fit = Fit.full;
    this.requestUpdate();
  });

  override connectedCallback(): void {
    super.connectedCallback();
    // The bar itself is only as wide as its buttons, but as high as somebody set them.
    if (this.parentElement) this.resizeObserver.observe(this.parentElement);
    this.resizeObserver.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resizeObserver.disconnect();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    const labels = this.buttons.map(({ label }) => label).join("\n");
    if (labels !== this.labels) this.fit = Fit.full;
    this.labels = labels;
  }

  /** Shortens the buttons step by step, all before anything is painted. */
  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (this.fit < Fit.icons && this.scrollWidth > this.clientWidth + 1) this.fit++;
  }

  protected override render(): TemplateResult {
    return html`${this.buttons.map((button) => this.renderButton(button))}`;
  }

  private renderButton({ key, label, short, icon, sign, accent }: BarButton): TemplateResult {
    const { fit } = this;
    const hasText = !icon || fit < (short ? Fit.signs : Fit.icons);
    return html`
      <button
        class=${icon && fit === Fit.icons ? "tight" : ""}
        style=${accent ? `color:${accent}` : nothing}
        aria-label=${label}
        data-key=${key}
        @click=${this.press}
      >
        ${icon ? html`<rp-icon .path=${hasText ? icon : (sign ?? icon)}></rp-icon>` : nothing}
        ${hasText ? html`<span>${fit === Fit.full ? label : (short ?? label)}</span>` : nothing}
        <rp-ripple></rp-ripple>
      </button>
    `;
  }

  private press(event: Event): void {
    const detail = (event.currentTarget as HTMLElement).dataset["key"];
    this.dispatchEvent(new CustomEvent("button-pressed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-button-bar": ButtonBar;
  }
}
