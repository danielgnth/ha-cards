import { css } from "lit";

/**
 * Inherited by every component. Inside Home Assistant the active theme wins, on
 * the standalone page the fallbacks apply.
 *
 * CSS here has to work in old Android WebViews, see `BROWSER_TARGET` in
 * `vite.config.ts`.
 */
export const tokens = css`
  :host {
    --rp-background: var(--primary-background-color, #111111);
    --rp-surface: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    --rp-control: rgba(127, 127, 127, 0.12);
    --rp-control-active: rgba(127, 127, 127, 0.24);
    --rp-border: var(--ha-card-border-color, var(--divider-color, #333333));
    --rp-text: var(--primary-text-color, #e1e1e1);
    --rp-text-muted: var(--secondary-text-color, #9b9b9b);
    --rp-accent: var(--primary-color, #4ba3d8);
    --rp-accent-surface: rgba(3, 155, 229, 0.18);
    --rp-warm: #f2a137;
    --rp-light: var(--state-light-active-color, var(--state-active-color, #ffc107));
    --rp-radius: var(--ha-card-border-radius, 12px);
    --rp-gap: 8px;
  }
`;

/** Shared base of native buttons. `<rp-ripple>` shows that they are pressed. */
export const buttonReset = css`
  button {
    appearance: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: inherit;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }
  button:disabled {
    cursor: default;
  }
  button:focus-visible {
    outline: 2px solid var(--rp-accent);
    outline-offset: 2px;
  }
`;

export const cardSurface = css`
  .card {
    box-sizing: border-box;
    border: 1px solid var(--rp-border);
    border-radius: var(--rp-radius);
    background: var(--rp-surface);
  }
`;

/** An icon in a circle of its color, as Home Assistant's tiles have it. */
export const iconCircle = css`
  .icon {
    position: relative;
    display: flex;
    padding: 7px;
    color: var(--color);
    transition: transform 180ms ease-in-out;
    --rp-icon-size: 28px;
  }
  .icon::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.12;
  }
`;

/**
 * The large buttons of scenes and lights: an icon in a circle above a name, four next
 * to each other on the smallest display, see `evenRows()`. `--color` belongs to what the button is for.
 */
export const bigButton = css`
  ${iconCircle}
  .card {
    position: relative;
    display: flex;
    flex: 1 1 max(96px, var(--share, 0px));
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-width: 0;
    height: 98px;
    padding: 0 8px;
    overflow: hidden;
    --rp-ripple-color: var(--color);
  }
  .card::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--color);
    opacity: 0;
    transition: opacity 180ms ease-in-out;
  }
  .card.active::before {
    opacity: 0.12;
  }
  .name,
  .status {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
