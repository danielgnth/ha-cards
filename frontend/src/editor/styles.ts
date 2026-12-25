import { css } from "lit";

/** What a card of the editor looks like: headings, explanations, and equal distances. */
export const cardStyles = css`
  ha-card {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px;
  }
  h2,
  h3,
  p {
    margin: 0;
  }
  h2 {
    font-size: 18px;
    font-weight: 500;
  }
  h3 {
    font-size: 14px;
    font-weight: 500;
  }
  p {
    color: var(--secondary-text-color);
    font-size: 13px;
  }
`;
