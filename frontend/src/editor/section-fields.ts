import { HOUSE_ACTIONS, PLAN_TAPS, STATUS_CHECKS } from "#domain";
import {
  entitiesField,
  entityField,
  type Field,
  field,
  sliderField,
  switchField,
  textField,
} from "./fields";
import { type DraftSection, type Sources, VISIBILITIES } from "./protocol.generated";
import type { EditorTexts } from "./texts";

export function look(section: DraftSection, texts: EditorTexts): Field[] {
  const fields: Field[] = [textField("name", "heading")];
  const choices = (name: "status" | "house_actions", values: readonly string[]) =>
    field(
      name,
      {
        select: {
          multiple: true,
          mode: "list",
          options: values.map((value) => ({
            value,
            label: texts[`${name}_${value}` as keyof EditorTexts],
          })),
        },
      },
      name === "status" ? "status_checks" : "house_actions",
    );
  switch (section.kind) {
    case "lights":
      fields.push(switchField("lights_buttons"), switchField("lights_collapsed"));
      break;
    case "covers":
      fields.push(
        switchField("covers_buttons"),
        switchField("covers_collapsed"),
        entitiesField("cover_targets", "cover"),
      );
      break;
    case "climate": {
      const hasArea = Boolean(section.areas?.length || section.sensor_area);
      fields.push(
        switchField("climate_target"),
        entityField(
          "temperature",
          { domain: "sensor", device_class: "temperature" },
          hasArea ? undefined : "heating_temperature",
        ),
        entityField(
          "humidity",
          { domain: "sensor", device_class: "humidity" },
          hasArea ? undefined : "heating_humidity",
        ),
      );
      if (!section.areas?.length) fields.push(field("sensor_area", { area: {} }));
      break;
    }
    case "actions":
      fields.push(choices("house_actions", HOUSE_ACTIONS));
      break;
    case "status":
      fields.push(choices("status", STATUS_CHECKS));
      if (section.status?.includes("batteries"))
        fields.push(sliderField("battery_below", "%", [1, 100, 1]));
      fields.push(entitiesField("status_ignored"));
      break;
    case "plan":
      fields.push(
        field(
          "tap",
          {
            select: {
              options: PLAN_TAPS.map((value) => ({ value, label: texts[`plan_tap_${value}`] })),
            },
          },
          "plan_tap",
        ),
      );
      break;
  }
  return fields;
}

export function visibility({ when }: DraftSection, texts: EditorTexts, sources: Sources): Field[] {
  const fields: Field[] = [
    field("when", {
      select: { options: VISIBILITIES.map((value) => ({ value, label: texts[`when_${value}`] })) },
    }),
  ];
  if (when === "occupied" || when === "in_use")
    fields.push(
      field(
        "condition_area",
        { select: { options: sources.areas.map((a) => ({ value: a.id, label: a.name })) } },
        "area",
      ),
    );
  if (when === "state") fields.push(field("entity", { entity: {} }), textField("state"));
  if (when === "time")
    fields.push(
      field("start", { time: { no_second: true } }),
      field("end", { time: { no_second: true } }),
    );
  fields.push(switchField("inverted"));
  return fields;
}
