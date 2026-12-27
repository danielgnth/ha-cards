import { css } from "lit";

export const previewStyles = css`
  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .toolbar button {
    position: relative;
    overflow: hidden;
    font-size: 13px;
    font-weight: 500;
    min-height: 34px;
    padding: 0 10px;
    border: 1px solid var(--rp-border);
    border-radius: 8px;
    color: var(--rp-text-muted);
  }
  .toolbar button:disabled {
    opacity: 0.55;
  }
  .toolbar [aria-pressed="true"] {
    color: var(--rp-accent);
    background: var(--rp-accent-surface);
    border-color: var(--rp-accent);
  }
  .band {
    display: flex;
    position: absolute;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    box-sizing: border-box;
    background: rgba(64, 183, 246, 0.2);
    border-block: 1px dashed #65bdec;
    min-height: 1px;
  }
  .band.active {
    background: rgba(64, 183, 246, 0.48);
    border-block: 1px solid #85d9ff;
    z-index: 1;
  }
  .band span {
    flex: none;
    padding: 1px 5px;
    border-radius: 5px;
    font-size: 11px;
    font-weight: 500;
    background: #164764;
    color: #fff;
    line-height: 15px;
  }
  .active span {
    background: #96deff;
    color: #092636;
  }
  .band[data-key="top_spacing"] {
    justify-content: flex-end;
  }
  .band[data-key="top_spacing"] span {
    margin-right: 4px;
  }
  @media (max-width: 540px) {
    .toolbar label {
      flex-basis: 100%;
    }
  }

  :host {
    display: block;
  }
  label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    flex: 1;
    min-width: 190px;
    font-size: 13px;
  }
  select {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 8px;
    border: 1px solid var(--divider-color);
    border-radius: 8px;
    background: var(--card-background-color);
    color: inherit;
    font: inherit;
  }
  .frame {
    position: relative;
    overflow: hidden;
    border-radius: 12px;
    background: #111111;
  }
  iframe {
    display: block;
    border: 0;
    transform-origin: 0 0;
  }
`;
