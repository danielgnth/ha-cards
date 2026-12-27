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
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { SECTIONS, type Section } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import { arranged, grouped, put, type Slot } from "./arrangement";
import { editItems, originOf, shown } from "./draft";
import type { Hass } from "./hass";
import type { DraftItem, DraftSection, Sources } from "./protocol.generated";
import type { EditorSection } from "./section";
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

const sideOf = (kind: Section) =>
  ["lights", "scenes", "plan", "actions"].includes(kind) ? "left" : "right";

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
    const { top, bottom } = grouped(this.sections);
    return html`
      ${top.length ? this.list("top", top) : nothing}
      ${this.list("left")}
      ${this.list("right")}
      ${bottom.length ? this.list("bottom", bottom) : nothing}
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

  private list(side: Slot, sections = grouped(this.sections)[side]): TemplateResult {
    const rows = sections.map((s) => ({
      key: s.id,
      icon: icons[s.kind],
      title: this.sectionTitle(s.kind) + (s.name ? ` · ${s.name}` : ""),
      note: originOf(s, this.sources, this.texts),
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
              .slotted=${side}
              @section-placed=${this.move}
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
    let n = 1;
    while (this.sections.some((s) => s.id === `${kind}-${n}`)) n++;
    this.announce([...this.sections, { kind, column: sideOf(kind), id: `${kind}-${n}` }]);
  }
  private arrange(event: CustomEvent<readonly string[]>): void {
    const side = (event.currentTarget as HTMLElement).dataset["side"] as Slot;
    this.announce(put(this.sections, side, event.detail));
  }
  private send({ detail }: CustomEvent<string>): void {
    const side = this.sections.find((s) => s.id === detail)?.column === "left" ? "right" : "left";
    this.place(detail, side);
  }
  private move({ currentTarget, detail }: CustomEvent<Slot>): void {
    const { section } = currentTarget as EditorSection;
    this.place(section.id, detail);
  }
  private place(id: string, side: Slot): void {
    const there = grouped(this.sections)[side].map((s) => s.id);
    this.announce(put(this.sections, side, [id, ...there]));
  }
  private announce(rows: readonly DraftSection[]): void {
    const detail = arranged(grouped(rows));
    this.dispatchEvent(new CustomEvent("sections-changed", { detail }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "rp-editor-sections": EditorSections;
  }
}
