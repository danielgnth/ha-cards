import { css } from "lit";

/**
 * Calm, Home Assistant / Apple-inspired styles for `<rp-thermostat-schedule>`.
 * Strictly Chrome 87 compatible and wall-display safe (no shadows, blur, or container queries).
 */
export const thermostatScheduleStyles = css`
  :host {
    display: block;
    min-width: 0;
    --ts-fg: var(--primary-text-color, var(--rp-text, #e1e1e1));
    --ts-sub: var(--secondary-text-color, var(--rp-text-muted, #9b9b9b));
    --ts-line: var(--divider-color, var(--rp-border, rgba(127, 127, 127, 0.22)));
    --ts-accent: var(--primary-color, var(--rp-accent, #039be5));
    --ts-surface: var(--card-background-color, var(--rp-surface, #1c1c1c));
    --ts-soft: rgba(127, 127, 127, 0.13);
    --ts-warn: #d9822b;
    --ts-danger: var(--error-color, #db4437);
    color: var(--ts-fg);
    font-size: 14px;
    line-height: 1.4;
  }

  .wrap {
    padding: 14px 0 4px;
    border-top: 1px solid var(--ts-line);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  :host([variant="wall"]) .wrap {
    padding: 14px 0 0;
    gap: 12px;
  }

  @media (max-height: 500px) {
    :host([variant="wall"]) .wrap {
      padding: 10px 0 0;
      gap: 8px;
    }
    /* The buttons matter more, and there is only space for one of both. */
    :host([variant="wall"]) .is-held .bar-block {
      display: none;
    }
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
  }

  .status {
    font-size: 14px;
    font-weight: 500;
    color: var(--ts-fg);
    min-width: 0;
  }

  :host([variant="wall"]) .status {
    font-size: 15px;
  }

  .layer-pill {
    font-size: 12px;
    color: var(--ts-sub);
    font-weight: 400;
  }

  .sub-status {
    font-size: 12px;
    color: var(--ts-sub);
  }

  .problem {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 7px 10px;
    border-radius: 8px;
    border: 1px solid rgba(217, 130, 43, 0.35);
    background: rgba(217, 130, 43, 0.1);
    color: var(--ts-fg);
    font-size: 13px;
    --rp-icon-size: 16px;
  }

  .problem rp-icon {
    color: var(--ts-warn);
    flex: none;
  }

  .error-note {
    font-size: 12px;
    color: var(--ts-danger);
  }

  /* Today bar */
  .bar-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .bar-wrap {
    position: relative;
  }

  .bar {
    position: relative;
    height: 28px;
    border-radius: 7px;
    overflow: hidden;
    background: var(--ts-soft);
  }

  :host([variant="wall"]) .bar {
    height: 32px;
    border-radius: 8px;
  }

  .bar.slim {
    height: 12px;
    border-radius: 4px;
  }

  .seg {
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 5px;
    box-sizing: border-box;
    color: #ffffff;
    font-size: 11px;
    overflow: hidden;
    white-space: nowrap;
  }

  .seg b {
    font-weight: 600;
    flex: none;
  }

  .seg span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .hold-stretch {
    position: absolute;
    top: 2px;
    bottom: 2px;
    border: 1.5px solid #ffffff;
    border-radius: 5px;
    box-sizing: border-box;
    z-index: 2;
    background: repeating-linear-gradient(
      135deg,
      rgba(3, 155, 229, 0.78) 0 5px,
      rgba(22, 92, 138, 0.78) 5px 10px
    );
  }

  .bar.slim .hold-stretch {
    top: 0;
    bottom: 0;
    border-width: 1px;
    border-radius: 3px;
  }

  .hold-grip {
    position: absolute;
    top: -4px;
    bottom: -4px;
    width: 24px;
    margin-left: -12px;
    cursor: ew-resize;
    touch-action: none;
    z-index: 4;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .hold-grip::after {
    content: "";
    width: 6px;
    height: 22px;
    border-radius: 3px;
    background: #ffffff;
    border: 1px solid rgba(0, 0, 0, 0.45);
  }

  :host([variant="wall"]) .hold-grip {
    width: 36px;
    margin-left: -18px;
  }

  :host([variant="wall"]) .hold-grip::after {
    width: 7px;
    height: 26px;
  }

  .hold-grip:focus-visible {
    outline: 2px solid var(--ts-accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .drag-tip {
    position: absolute;
    bottom: calc(100% + 5px);
    transform: translateX(-50%);
    padding: 2px 7px;
    border-radius: 6px;
    background: var(--ts-fg);
    color: var(--ts-surface);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    pointer-events: none;
    z-index: 5;
  }

  .now-mark {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 2px;
    margin-left: -1px;
    background: var(--ts-fg);
    pointer-events: none;
    z-index: 3;
  }

  .ticks {
    display: flex;
    justify-content: space-between;
    font-size: 10px;
    color: var(--ts-sub);
    user-select: none;
  }

  /* Controls & buttons */
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  /* One row that fits the narrowest display. */
  :host([variant="wall"]) .actions {
    flex-wrap: nowrap;
    gap: 8px;
    order: 1;
  }

  /* The space of the buttons is there before them. Otherwise the popup would grow after the first
     tap on "+", and the second one would miss it. */
  @media (min-height: 501px) {
    :host([variant="wall"]) .wrap:not(.is-held)::after {
      content: "";
      height: 44px;
      order: 1;
    }
  }

  :host([variant="wall"]) .actions .pill {
    flex: 1 1 auto;
    min-width: 0;
    padding: 0 8px;
    white-space: nowrap;
  }

  .pill {
    position: relative;
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    padding: 0 11px;
    border-radius: 16px;
    border: 1px solid var(--ts-line);
    background: var(--ts-soft);
    color: var(--ts-fg);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }

  :host([variant="wall"]) .pill {
    height: 44px;
    padding: 0 14px;
    border-radius: 22px;
    font-size: 14px;
  }

  .pill.accent {
    border-color: var(--ts-accent);
    color: var(--ts-accent);
    background: rgba(3, 155, 229, 0.12);
  }

  .pill.danger {
    border-color: rgba(219, 68, 55, 0.45);
    color: var(--ts-danger);
    background: rgba(219, 68, 55, 0.08);
  }

  .pill:disabled {
    opacity: 0.4;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
  }

  /* "Change for a while…" disclosure */
  .editor-panel {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border: 1px solid var(--ts-line);
    border-radius: 10px;
    background: rgba(127, 127, 127, 0.06);
  }

  .stepper-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--ts-line);
    border-radius: 16px;
    overflow: hidden;
    background: var(--ts-surface);
  }

  .step-btn {
    position: relative;
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 32px;
    color: var(--ts-fg);
    --rp-icon-size: 16px;
  }

  .step-input {
    box-sizing: border-box;
    width: 56px;
    height: 32px;
    border: 0;
    border-left: 1px solid var(--ts-line);
    border-right: 1px solid var(--ts-line);
    background: transparent;
    color: var(--ts-fg);
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: center;
  }

  /* Folded week */
  details.week-details {
    border-top: 1px solid var(--ts-line);
    padding-top: 8px;
  }

  details.week-details > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    color: var(--ts-sub);
    list-style: none;
    --rp-icon-size: 18px;
  }

  details.week-details > summary::-webkit-details-marker {
    display: none;
  }

  .week-grid {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr);
    gap: 6px 8px;
    align-items: center;
    margin-top: 8px;
  }

  .week-day {
    font-size: 12px;
    color: var(--ts-sub);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .week-day.today {
    color: var(--ts-accent);
    font-weight: 600;
  }

  /* Footer */
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--ts-line);
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 32px;
    color: var(--ts-accent);
    font-size: 13px;
    font-weight: 500;
    --rp-icon-size: 16px;
  }

  .foot-spacer {
    flex: 1;
  }
`;
