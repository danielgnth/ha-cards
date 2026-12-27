import { css } from "lit";
export const layoutStyles = css`
  :host,
  .panel,
  .block {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .panel,
  .block,
  button {
    border: 1px solid var(--rp-border);
    border-radius: 9px;
    background: var(--rp-surface);
  }
  .panel {
    padding: 10px;
    gap: 6px;
    border-radius: 12px;
    background: var(--rp-background);
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    position: relative;
    overflow: hidden;
    padding: 0 10px;
    min-height: 28px;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    transition:
      background 180ms ease-in-out,
      border-color 180ms ease-in-out;
  }
  .band {
    border-style: dashed;
    color: var(--rp-text-muted);
    border-radius: 7px;
  }
  button:hover {
    border-color: var(--rp-accent);
  }
  button[aria-pressed="true"] {
    border: 1px solid var(--rp-accent);
    background: var(--rp-accent-surface);
    color: var(--rp-accent);
  }
  h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 500;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
  }
  .top {
    padding: 4px 2px;
  }
  .pill {
    border-radius: 24px;
  }
  .pill i,
  .time i {
    width: 10px;
    height: 10px;
    background: var(--rp-control-active);
    border-radius: 50%;
  }
  .time i {
    width: 7px;
    height: 7px;
  }
  .time.on i,
  .pill[aria-pressed="true"] i {
    background: var(--rp-accent);
  }
  .block {
    padding: 9px 11px;
    gap: 8px;
    font-size: 12px;
    font-weight: 500;
    color: var(--rp-text-muted);
  }
  .block button:not([aria-pressed="true"]) {
    background-color: var(--rp-background);
    color: var(--rp-text);
  }
  .boxes {
    display: flex;
    gap: 6px;
  }
  .boxes i {
    flex: 1;
    height: 22px;
    border-radius: 6px;
    background: var(--rp-control);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
  }
  .tiles button {
    flex-direction: column;
    gap: 8px;
    padding: 12px 4px 10px;
    border-radius: 10px;
    font-size: 13px;
  }
  .tiles svg,
  .tiles rp-icon {
    width: 48px;
    height: 36px;
    color: var(--rp-text-muted);
    --rp-icon-size: 36px;
  }
  .tiles [aria-pressed="true"] svg,
  .tiles [aria-pressed="true"] rp-icon {
    color: inherit;
  }
  .tiles.clock {
    grid-template-columns: 1fr 1fr;
  }
  .custom {
    font-size: 13px;
    background: var(--rp-background);
    border-radius: 10px;
    padding: 8px 12px;
  }
  @media (max-width: 520px), (min-width: 1001px) and (max-width: 1120px) {
    .tiles {
      grid-template-columns: 1fr 1fr;
    }
  }
`;
