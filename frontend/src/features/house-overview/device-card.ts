import {
  mdiChip,
  mdiLightbulbOutline,
  mdiMotionSensor,
  mdiOpenInNew,
  mdiRadiator,
  mdiThermometer,
  mdiWaterPercent,
  mdiWindowClosedVariant,
  mdiWindowOpenVariant,
  mdiWindowShutter,
} from "@mdi/js";
import { html, nothing, type TemplateResult } from "lit";
import {
  type AreasHass,
  type AreasTexts,
  type DeviceMetric,
  findAreaDevice,
  formatText,
  haTemperatureUnit,
} from "#shared/areas-kit";
import type { EntityStates } from "#shared/domain";

const METRIC_ICON: Readonly<Record<DeviceMetric, string>> = {
  occupied: mdiMotionSensor,
  window_open: mdiWindowOpenVariant,
  heating_now: mdiRadiator,
  shutters_now: mdiWindowShutter,
  lights_on: mdiLightbulbOutline,
  openings_open: mdiWindowClosedVariant,
  temperature: mdiThermometer,
  humidity: mdiWaterPercent,
};

function metricLabel(metric: DeviceMetric, texts: AreasTexts): string {
  switch (metric) {
    case "window_open":
      return texts.summary_window_open;
    case "heating_now":
      return texts.summary_heating_now;
    case "shutters_now":
      return texts.summary_shutters_now;
    case "occupied":
      return texts.summary_occupied;
    case "lights_on":
      return texts.summary_lights_on;
    case "openings_open":
      return texts.summary_open_windows;
    case "temperature":
      return texts.summary_temperature;
    case "humidity":
      return texts.summary_humidity;
  }
}

function formatMetricValue(
  metric: DeviceMetric,
  entityId: string,
  states: EntityStates,
  source: AreasHass | undefined,
  texts: AreasTexts,
): string {
  const entry = states.get(entityId) ?? source?.states[entityId];
  const raw = entry?.state;
  if (!raw || raw === "unknown" || raw === "unavailable") return "—";
  if (metric === "occupied" || metric === "window_open") {
    return raw === "on" ? texts.summary_yes : texts.summary_no;
  }
  const unit = entry?.attributes["unit_of_measurement"];
  if (typeof unit === "string" && unit) return `${raw} ${unit}`;
  if (metric === "temperature") return `${raw} ${haTemperatureUnit(source)}`;
  if (metric === "shutters_now") return `${raw} %`;
  if (metric === "humidity") return `${raw} %`;
  return raw;
}

/** Renders the Home Assistant summary Device card for an area or group if its device exists. */
export function renderDeviceCard(
  source: AreasHass | undefined,
  states: EntityStates,
  targetId: string,
  isGroup: boolean,
  texts: AreasTexts,
): TemplateResult | typeof nothing {
  const device = findAreaDevice(source, targetId, isGroup);
  if (!device) return nothing;
  return html`
    <div class="card">
      <h3>
        <rp-icon .path=${mdiChip}></rp-icon>
        ${formatText(texts.device_title, { name: device.name })}
        <span>
          <a class="lnk device-link" href=${device.href}>
            ${texts.device_open_ha}
            <rp-icon .path=${mdiOpenInNew}></rp-icon>
          </a>
        </span>
      </h3>
      ${device.entities.map(
        ({ metric, entityId }) => html`
          <div class="row summary-row">
            <rp-icon class="row-icon" .path=${METRIC_ICON[metric]}></rp-icon>
            <div class="grow">${metricLabel(metric, texts)}</div>
            <small>${formatMetricValue(metric, entityId, states, source, texts)}</small>
          </div>
        `,
      )}
      <p class="note">${texts.device_note}</p>
    </div>
  `;
}
