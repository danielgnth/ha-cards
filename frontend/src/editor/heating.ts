import { html, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { entityField, switchField, textField } from "./fields";
import type { DraftHeating } from "./protocol.generated";
import { EditorSections } from "./sections";

const sensorField = (
  name: "temperature" | "humidity",
  label: "temperature" | "humidity" | "heating_temperature" | "heating_humidity",
) => entityField(name, { domain: "sensor", device_class: name }, label);

/** The heating sections of a room. */
@customElement("rp-editor-heating")
export class EditorHeating extends EditorSections<DraftHeating> {
  /** The first section uses the sensors of the area, unless it has its own. */
  @property({ attribute: false }) hasArea = false;

  protected override get addLabel(): string {
    return this.texts.add_heating;
  }

  protected override renderContent(section: DraftHeating, index: number): TemplateResult {
    const usesArea = this.hasArea && index === 0;
    return html`
      <rp-editor-fields
        data-index=${index}
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${{ climate_target: true, ...section }}
        .fields=${[
          textField("name", "heating_name"),
          entityField("climate", { domain: "climate" }),
          ...(section.climate ? [switchField("climate_target")] : []),
          sensorField("temperature", usesArea ? "temperature" : "heating_temperature"),
          sensorField("humidity", usesArea ? "humidity" : "heating_humidity"),
        ]}
        @fields-changed=${this.changeFields}
      ></rp-editor-fields>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-heating": EditorHeating;
  }
}
