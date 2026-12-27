import { css } from "lit";

/** Shared minimal HA/Apple-style design tokens and primitives for Better Areas. */
export const areasStyles = css`
  :host {
    --ba-pri: var(--primary-color, #009ac7);
    --ba-line: var(--divider-color, rgba(225, 225, 225, 0.12));
    --ba-sub: var(--secondary-text-color, #9b9b9b);
    --ba-card: var(--ha-card-background, var(--card-background-color, #1c1c1c));
    --ba-bg: var(--primary-background-color, #111111);
    --ba-fg: var(--primary-text-color, #e1e1e1);
    --ba-soft: rgba(127, 127, 127, 0.14);
    --ba-warn: #e69a2e;
    --ba-danger: #db4437;
    --ba-ok: #4caf7a;
  }
  .card {
    box-sizing: border-box;
    padding: 16px;
    border: 1px solid var(--ba-line);
    border-radius: 12px;
    background: var(--ba-card);
    min-width: 0;
  }
  .col {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    min-width: 0;
    align-content: start;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    font-size: 18px;
    font-weight: 500;
    --rp-icon-size: 22px;
  }
  h2 small {
    margin-left: auto;
    color: var(--ba-sub);
    font-size: 13px;
    font-weight: 400;
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 0 6px;
    font-size: 14px;
    font-weight: 500;
    color: var(--ba-sub);
    --rp-icon-size: 18px;
  }
  h3 span {
    margin-left: auto;
    font-size: 12px;
    font-weight: 400;
  }
  .warn {
    color: var(--ba-warn);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    width: 100%;
    box-sizing: border-box;
  }
  .row + .row {
    border-top: 1px solid var(--ba-line);
  }
  .row > .grow {
    flex: 1;
    min-width: 0;
  }
  .row strong {
    display: block;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row small {
    display: block;
    color: var(--ba-sub);
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row-icon {
    color: var(--row-color, var(--ba-sub));
    --rp-icon-size: 20px;
  }
  .row-chevron {
    color: var(--ba-sub);
    --rp-icon-size: 18px;
  }
  .row-btn {
    border-radius: 6px;
  }
  .row-btn:hover {
    background: rgba(127, 127, 127, 0.08);
  }
  .kid {
    padding-left: 24px;
  }
  .seg {
    display: inline-flex;
    padding: 2px;
    border-radius: 18px;
    background: var(--ba-soft);
    flex: none;
  }
  .seg button {
    height: 32px;
    padding: 0 14px;
    border-radius: 16px;
    color: var(--ba-sub);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }
  .seg button[aria-pressed="true"] {
    background: var(--ba-pri);
    color: #ffffff;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 12px;
    border-radius: 16px;
    background: var(--ba-soft);
    color: var(--ba-sub);
    font-size: 13px;
    font-weight: 500;
    --rp-icon-size: 16px;
  }
  .chip[aria-pressed="true"] {
    background: rgba(3, 155, 229, 0.16);
    color: var(--ba-pri);
  }
  .lnk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 36px;
    padding: 0 4px;
    color: var(--ba-pri);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    --rp-icon-size: 18px;
  }
  .lnk:disabled {
    opacity: 0.4;
  }
  .del {
    color: var(--ba-danger);
  }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 14px;
    border-radius: 17px;
    background: var(--ba-pri);
    color: #ffffff;
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
  }
  .btn-primary:disabled {
    opacity: 0.4;
  }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 12px;
    border-radius: 17px;
    background: var(--ba-soft);
    color: var(--ba-fg);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    --rp-icon-size: 16px;
  }
  .btn-ghost:disabled {
    opacity: 0.4;
  }
  .sw {
    position: relative;
    width: 36px;
    height: 20px;
    border-radius: 10px;
    background: rgba(127, 127, 127, 0.35);
    flex: none;
  }
  .sw::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #ffffff;
    transition: transform 180ms ease-in-out;
  }
  .sw[aria-checked="true"] {
    background: var(--ba-pri);
  }
  .sw[aria-checked="true"]::after {
    transform: translateX(16px);
  }
  select.field,
  input.field {
    box-sizing: border-box;
    height: 36px;
    padding: 0 10px;
    border: 1px solid var(--ba-line);
    border-radius: 8px;
    background: var(--ba-bg);
    color: var(--ba-fg);
    font: inherit;
    font-size: 13px;
    width: 56%;
    min-width: 0;
    flex: none;
  }
  input[type="range"].field {
    padding: 0;
    border: 0;
    background: transparent;
    accent-color: var(--ba-pri);
  }
  .note {
    margin: 8px 0 0;
    color: var(--ba-sub);
    font-size: 12px;
    line-height: 1.4;
  }
  .banner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid var(--ba-line);
    background: var(--ba-card);
    font-size: 13px;
    margin-bottom: 12px;
  }
  .banner.warn-box {
    border-color: rgba(230, 154, 46, 0.45);
  }
  .banner.err-box {
    border-color: rgba(219, 68, 55, 0.5);
    color: var(--ba-danger);
  }
  .banner.ok-box {
    border-color: rgba(76, 175, 122, 0.45);
    color: var(--ba-ok);
  }
  a.lnk,
  a.btn-primary {
    text-decoration: none;
  }
  .device-link {
    min-height: 24px;
    font-size: 12px;
    --rp-icon-size: 14px;
  }
  .subhead {
    margin: 14px 0 4px;
    padding-top: 12px;
    border-top: 1px solid var(--ba-line);
    color: var(--ba-sub);
    font-size: 12px;
    font-weight: 500;
  }
  .banner-actions {
    display: flex;
    gap: 8px;
    margin-left: auto;
  }
`;
