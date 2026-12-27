import {
  mdiCctv,
  mdiFloorPlan,
  mdiGestureTapButton,
  mdiHomeThermometer,
  mdiInformationOutline,
  mdiLightbulbGroupOutline,
  mdiPalette,
  mdiWindowShutter,
} from "@mdi/js";
import { css, html, LitElement, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { type Column, SECTIONS, type Section } from "#domain";
import { buttonReset } from "#ui";
import { editItems, shown } from "./draft";
import type { Hass } from "./hass";
import type { DraftItem, DraftSection, Sources } from "./protocol.generated";
import type { EditorTexts } from "./texts";
import "./list";
import "./section";

const icons: Record<Section, string> = {
  scenes: mdiPalette,
  plan: mdiFloorPlan,
  lights: mdiLightbulbGroupOutline,
  covers: mdiWindowShutter,
  climate: mdiHomeThermometer,
  actions: mdiGestureTapButton,
  status: mdiInformationOutline,
  cameras: mdiCctv,
};

@customElement("rp-editor-sections")
export class EditorSections extends LitElement {
  static override styles = [
    buttonReset,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      h3 {
        margin: 0;
        color: var(--secondary-text-color);
        font-size: 14px;
        font-weight: 500;
      }
      .add {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 12px;
      }
      button {
        position: relative;
        min-height: 40px;
        padding: 0 6px;
        border-radius: 12px;
        color: var(--primary-color);
        font-weight: 500;
      }
    `,
  ];
  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) sources!: Sources;
  @property({ attribute: false }) sections: readonly DraftSection[] = [];
  @property({ attribute: false }) ignored: readonly string[] = [];

  protected override render(): TemplateResult {
    return html`
      ${this.column("left")}
      ${this.column("right")}
      <h3>${this.texts.add_section}</h3>
      <div class="add">
        ${SECTIONS.map(
          (kind) => html`
          <button data-kind=${kind} @click=${this.add}>
            ＋ ${this.sectionTitle(kind)}<rp-ripple></rp-ripple>
          </button>
        `,
        )}
      </div>
    `;
  }

  private sectionTitle(kind: Section): string {
    return this.texts[kind === "climate" ? "heating" : kind];
  }

  private column(side: Column): TemplateResult {
    const sections = this.sections.filter((s) => s.column === side);
    const rows = sections.map((s) => ({
      key: s.id,
      icon: icons[s.kind],
      title: this.sectionTitle(s.kind) + (s.name ? ` · ${s.name}` : ""),
    }));
    return html`
      <h3>${this.texts[side]}</h3>
      <rp-editor-list
        data-side=${side}
        .texts=${this.texts}
        .details=${"always"}
        .group=${"sections"}
        .sendLabel=${this.texts.move_over}
        .rows=${rows}
        @keys-changed=${this.arrange}
        @row-sent=${this.send}
      >
        ${repeat(
          sections,
          (s) => s.id,
          (s) => html`
            <rp-editor-section
              slot=${s.id}
              data-kind=${s.kind}
              .section=${s}
              .texts=${this.texts}
              .sources=${this.sources}
              .hass=${this.hass}
              .ignored=${this.ignored}
              @section-changed=${this.change}
              @lights-moved=${this.moveLights}
            ></rp-editor-section>
          `,
        )}
      </rp-editor-list>
    `;
  }

  private change({ detail }: CustomEvent<DraftSection>): void {
    this.announce(this.sections.map((s) => (s.id === detail.id ? detail : s)));
  }
  private moveLights({
    detail,
  }: CustomEvent<{ section: DraftSection; items: readonly DraftItem[] }>): void {
    const { section, items } = detail;
    const before = shown(section, this.sources);
    const added = items.find((i) => !before.some((b) => b.entity === i.entity));
    const origin =
      added &&
      this.sections.find(
        (s) =>
          s.kind === "lights" &&
          s.id !== section.id &&
          shown(s, this.sources).some((i) => i.entity === added.entity),
      );
    const old = origin && shown(origin, this.sources).find((i) => i.entity === added?.entity);
    this.announce(
      this.sections.map((s) => {
        if (s === origin)
          return editItems(
            s,
            shown(s, this.sources).filter((i) => i.entity !== added?.entity),
            this.sources,
          );
        if (s === section)
          return editItems(
            s,
            items.map((i) => (i === added && old ? old : i)),
            this.sources,
          );
        return s;
      }),
    );
  }
  private add(event: Event): void {
    const kind = (event.currentTarget as HTMLElement).dataset["kind"] as Section;
    const column = ["lights", "scenes", "plan", "actions"].includes(kind) ? "left" : "right";
    let n = 1;
    while (this.sections.some((s) => s.id === `${kind}-${n}`)) n++;
    this.announce([...this.sections, { kind, column, id: `${kind}-${n}` }]);
  }
  private arrange(event: CustomEvent<readonly string[]>): void {
    this.fill((event.currentTarget as HTMLElement).dataset["side"] as Column, event.detail);
  }
  private send({ detail }: CustomEvent<string>): void {
    const other = this.sections.find((s) => s.id === detail)?.column === "left" ? "right" : "left";
    this.fill(other, [detail, ...this.sections.filter((s) => s.column === other).map((s) => s.id)]);
  }
  private fill(column: Column, ids: readonly string[]): void {
    const rows = ids.flatMap((id) =>
      this.sections.filter((s) => s.id === id).map((s) => ({ ...s, column })),
    );
    this.announce([
      ...rows,
      ...this.sections.filter((s) => s.column !== column && !ids.includes(s.id)),
    ]);
  }
  private announce(rows: readonly DraftSection[]): void {
    const detail = [
      ...rows.filter((s) => s.column === "left"),
      ...rows.filter((s) => s.column === "right"),
    ];
    this.dispatchEvent(new CustomEvent("sections-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-sections": EditorSections;
  }
}
