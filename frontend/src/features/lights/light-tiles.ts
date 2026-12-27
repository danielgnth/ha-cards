import { mdiLightbulb, mdiLightbulbOutline } from "@mdi/js";
import { css, html, type TemplateResult } from "lit";
import type { RoomEntity } from "#shared/domain";
import type { Localizer } from "#shared/i18n";
import type { RoomSession } from "#shared/session";
import { type BarButton, evenRows } from "#shared/ui";
import "./light-tile";

export const lightTiles = css`
  .lights {
    display: flex;
    flex-wrap: wrap;
    gap: var(--rp-gap);
  }
  rp-light-tile {
    flex: 1 1 max(96px, var(--share));
    min-width: 0;
  }
`;

/** Several lights below a heading, or in a popup. Needs the styles above. */
export const renderLightTiles = (
  session: RoomSession,
  lights: readonly RoomEntity[],
  onSelected: (event: Event) => void,
): TemplateResult => html`
  <div class="lights" style=${evenRows(lights.length)}>
    ${lights.map(
      (light) =>
        html`<rp-light-tile
          .session=${session}
          .light=${light}
          @light-selected=${onSelected}
        ></rp-light-tile>`,
    )}
  </div>
`;

/** Switch all of them. Their keys are `off` and `on`. */
export function powerButtons(localize: Localizer, count: number): readonly BarButton[] {
  const isSingle = count === 1;
  const off = localize.text("light.off");
  const on = localize.text("light.on");
  return [
    {
      key: "off",
      icon: mdiLightbulbOutline,
      label: isSingle ? off : localize.text("light.all_off"),
      short: off,
    },
    {
      key: "on",
      icon: mdiLightbulb,
      label: isSingle ? on : localize.text("light.all_on"),
      short: on,
    },
  ];
}
