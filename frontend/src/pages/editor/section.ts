import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { Section } from "#shared/domain";
import { buttonReset } from "#shared/ui";
import type { Slot } from "./arrangement";
import { editItems, isNewSection, shown } from "./draft";
import { type Field, selectField } from "./fields";
import type { Hass } from "./hass";
import {
  DEFAULTS,
  type DraftItem,
  type DraftSection,
  type SectionSource,
  type Sources,
} from "./protocol.generated";
import { place, settings, visibility } from "./section-fields";
import { cardStyles } from "./styles";
import type { EditorTexts } from "./texts";
import "./items";
import "./stepper";

/** Actions are chosen one by one, and the status is about the whole house. */
const isFromAreas = (kind: Section): boolean => !["actions", "status", "plan"].includes(kind);

const hasContent = (area: SectionSource, kind: Section): boolean =>
  Boolean(area.items[kind]?.length || (kind === "climate" && (area.temperature || area.humidity)));

/** Sets the chips of buildings apart from those of areas. */
const BUILDING = "building:";

@customElement("rp-editor-section")
export class EditorSection extends LitElement {
  static override styles = [
    buttonReset,
    cardStyles,
    css`
      :host {
        display: block;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 0 0 10px;
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        position: relative;
        overflow: hidden;
        padding: 7px 12px;
        min-height: 36px;
        border-radius: 20px;
        border: 1px solid var(--divider-color);
        color: var(--primary-text-color);
        font-weight: 500;
      }
      button[aria-pressed="true"],
      button.confirm {
        background: var(--primary-color);
        border-color: var(--primary-color);
        color: var(--text-primary-color, #fff);
      }
      .more {
        border-style: dashed;
        color: var(--secondary-text-color);
      }
      ha-icon {
        --mdc-icon-size: 18px;
      }
      summary {
        padding-top: 2px;
        font-weight: 500;
        color: var(--primary-color);
        cursor: pointer;
      }
      .settings,
      .proposal {
        display: flex;
        flex-direction: column;
        gap: 12px;
        margin: 16px 0 4px;
        overflow-wrap: anywhere;
      }
      h3 {
        color: var(--secondary-text-color);
      }
      .proposal {
        padding: 12px;
        background: var(--secondary-background-color);
        border-radius: 12px;
      }
    `,
  ];
  @property({ attribute: false }) hass!: Hass;
  @property({ attribute: false }) texts!: EditorTexts;
  @property({ attribute: false }) sources!: Sources;
  @property({ attribute: false }) section!: DraftSection;
  @property({ attribute: false }) ignored: readonly string[] = [];
  /** Where it is on the page. */
  @property({ attribute: false }) slotted: Slot = "left";
  @state() private proposal?: string | undefined;
  @state() private expanded = false;
  /** Whether also those areas are offered that have nothing of this kind yet. */
  @state() private isShowingAll = false;
  protected override willUpdate(): void {
    // There is nothing to look at yet, so it has to be chosen first.
    if (!this.hasUpdated && isNewSection(this.section)) this.expanded = true;
  }
  protected override render(): TemplateResult {
    const { texts: t } = this;
    return html`
      <details ?open=${this.expanded} @toggle=${this.toggle}>
        <summary>${t.customize}</summary>
        ${this.expanded ? this.customized() : nothing}
      </details>
    `;
  }

  private areaChips(): TemplateResult | typeof nothing {
    const { section: s } = this;
    const selected = s.areas ?? [];
    const areas = this.sources.areas.filter(
      (a) => selected.includes(a.id) || hasContent(a, s.kind),
    );
    const missing = selected.filter((id) => !this.sources.areas.some((a) => a.id === id));
    if (!isFromAreas(s.kind) && !missing.length) return nothing;
    const { texts: t } = this;
    const others = this.sources.areas.filter((a) => !areas.includes(a));
    const empty = this.sources.areas.filter(
      (a) => selected.includes(a.id) && !hasContent(a, s.kind),
    );
    return html`
      <h3>${t.areas}</h3>
      <div class="chips">
        ${areas.map((a) => this.chip(a.id, a.name, selected.includes(a.id), a.icon))}
        ${missing.map((id) => this.chip(id, id, true, null))}
        ${this.isShowingAll ? others.map((a) => this.chip(a.id, a.name, false, a.icon)) : nothing}
        ${
          others.length > 0
            ? html`<button class="more" @click=${this.toggleOthers}>
                ${this.isShowingAll ? t.areas_fewer : `${t.areas_more} (${others.length})`}<rp-ripple></rp-ripple>
              </button>`
            : nothing
        }
      </div>
      ${
        empty.length > 0
          ? html`<p>
              <strong>${empty.map(({ name }) => name).join(", ")}:</strong> ${t.areas_empty}
              <a href="/better-areas">Better Areas</a>
            </p>`
          : nothing
      }
    `;
  }

  private toggleOthers(): void {
    this.isShowingAll = !this.isShowingAll;
  }

  private toggle(event: Event): void {
    this.expanded = (event.currentTarget as HTMLDetailsElement).open;
  }

  private customized(): TemplateResult {
    const { section: s, texts: t } = this;
    return html`
      <div class="settings">
        ${s.kind === "plan" ? this.plan() : this.areaChips()}
        ${this.proposal ? this.previewArea(this.proposal) : nothing}
        ${s.kind === "plan" || s.kind === "status" ? nothing : this.contents()}
        <h3>${t.settings}</h3>
        ${this.fields(settings(s, t))}
        ${
          s.kind === "status" && s.status?.includes("batteries")
            ? html`<div class="chips">
        ${t.battery_below}<rp-editor-stepper .label=${t.battery_below} .value=${s.battery_below ?? DEFAULTS.DraftSection.battery_below} .min=${1} .max=${100} .step=${1} .unit=${"%"}
        @number-changed=${this.battery}></rp-editor-stepper></div>`
            : nothing
        }
        <h3>${t.place_and_time}</h3>
        ${this.fields([place(t), ...visibility(s, t, this.sources)])}
      </div>
    `;
  }

  private battery({ detail }: CustomEvent<number>) {
    this.patch({ battery_below: detail });
  }
  private contents(): TemplateResult {
    const { section: s, texts: t } = this;
    return html`
      <h3>${t.shown}</h3>
      ${s.kind === "actions" ? html`<p>${t.actions_help}</p>` : nothing}
      <rp-editor-items
        data-list=${s.kind}
        .hass=${this.hass}
        .texts=${t}
        .kind=${s.kind}
        .items=${shown(s, this.sources)}
        .group=${s.kind === "lights" ? "lights" : undefined}
        @items-changed=${this.items}
      ></rp-editor-items>
      ${
        s.hidden?.length
          ? html`
        <h3>${t.hidden}</h3>
        <div class="chips">
          ${s.hidden.map(
            (id) => html`
            <button data-id=${id} @click=${this.restore}>
              ＋ ${this.label(id)}<rp-ripple></rp-ripple>
            </button>
          `,
          )}
        </div>
      `
          : nothing
      }
      ${
        s.kind === "covers"
          ? html`
        <h3>${t.cover_actions}</h3>
        <p>${t.cover_actions_help}</p>
        <rp-editor-items
          data-list="cover_actions"
          .hass=${this.hass}
          .texts=${t}
          .kind=${"cover_actions"}
          .items=${s.cover_actions ?? []}
          @items-changed=${this.actions}
        ></rp-editor-items>
      `
          : nothing
      }
    `;
  }

  private fields(fields: Field[]): TemplateResult {
    return html`
      <rp-editor-fields
        .hass=${this.hass}
        .texts=${this.texts}
        .data=${{ ...DEFAULTS.DraftSection, ...this.section, place: this.slotted }}
        .fields=${fields}
        @fields-changed=${this.change}
      ></rp-editor-fields>
    `;
  }

  private chip(id: string, name: string, on: boolean, icon: string | null): TemplateResult {
    return html`
      <button data-id=${id} aria-pressed=${on} @click=${this.choose}>
        ${icon ? html`<ha-icon .icon=${icon}></ha-icon>` : nothing}
        ${name}<rp-ripple></rp-ripple>
      </button>
    `;
  }

  private plan(): TemplateResult {
    const { section: s, texts: t, sources } = this;
    const plan = sources.plans.find((p) => p.id === s.plan);
    if (!sources.plans.length) return html`<p>${t.no_plan}</p>`;
    const options = sources.plans.map((p) => ({ value: p.id, label: p.name }));
    return html`
      ${this.fields([selectField("plan", options)])}
      ${
        plan
          ? html`
        <div class="chips">
          ${this.chip("", plan.outdoors ? t.outdoors : t.floor, !s.areas?.length && !s.building, null)}
          ${plan.buildings.map((b) => this.chip(BUILDING + b.id, b.name, s.building === b.id, null))}
          ${sources.areas
            .filter((a) => plan.areas.includes(a.id))
            .map((a) => this.chip(a.id, a.name, !!s.areas?.includes(a.id), a.icon))}
        </div>
      `
          : nothing
      }
    `;
  }

  private choose(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["id"] ?? "";
    const s = this.section;
    if (s.kind === "plan") {
      const building = id.startsWith(BUILDING) ? id.slice(BUILDING.length) : "";
      this.patch({ areas: id && !building ? [id] : [], outdoors: false, building });
      return;
    }
    const selected = s.areas ?? [];
    if (!selected.length && (s.items?.length || s.sensor_area || s.temperature || s.humidity)) {
      this.proposal = id;
      return;
    }
    const areas = selected.includes(id) ? selected.filter((key) => key !== id) : [...selected, id];
    this.patch({ areas });
  }
  private label(id: string): string {
    return this.hass.states[id]?.attributes.friendly_name ?? id;
  }
  private heatingAreas(ids: readonly string[]): SectionSource[] {
    const byId = new Map(this.sources.areas.map((a) => [a.id, a]));
    const keys = new Set<string>();
    for (const id of ids) {
      const source = byId.get(id);
      for (const member of source?.members ?? [id]) keys.add(member);
    }
    return [...keys].map((k) => byId.get(k)).filter((a): a is SectionSource => Boolean(a));
  }

  private adoption(area: SectionSource): DraftSection {
    const { sensor_area: _, cover_targets: _targets, ...section } = this.section;
    const inherited = area.items[section.kind] ?? [];
    const items =
      section.items?.filter(
        (i) =>
          inherited.some((a) => a.entity === i.entity) && (i.name || i.icon || i.color || i.accent),
      ) ?? [];
    const ignored = new Set([...this.ignored, ...(this.section.cover_targets ?? [])]);
    const climateSensors = new Set(
      section.kind === "climate"
        ? this.heatingAreas([area.id]).flatMap((member) =>
            [member.temperature, member.humidity].filter((s): s is string => Boolean(s)),
          )
        : [],
    );
    const hidden = [
      ...new Set([
        ...(section.hidden ?? []),
        ...[...ignored].filter(
          (id) =>
            !items.some((item) => item.entity === id) &&
            (inherited.some((a) => a.entity === id) || climateSensors.has(id)),
        ),
      ]),
    ];
    return { ...section, areas: [area.id], items, hidden };
  }
  private previewArea(id: string): TemplateResult | typeof nothing {
    const area = this.sources.areas.find((a) => a.id === id);
    if (!area) return nothing;
    const before = this.selection(this.section);
    const after = this.selection(this.adoption(area));
    const { texts: t } = this;
    const diff = (from: Map<string, string>, other: Map<string, string>) =>
      [...from]
        .filter(([key]) => !other.has(key))
        .map(([, name]) => name)
        .join(", ") || "—";
    return html`
      <div class="proposal">
        <strong>${t.adopt} · ${area.name}</strong>
        <p>${t.added} · ${diff(after, before)}</p>
        <p>${t.removed} · ${diff(before, after)}</p>
        <p>${t.shown} · ${[...after.values()].join(" · ") || "—"}</p>
        <div class="chips">
          <button class="confirm" @click=${this.accept}>${t.confirm_adopt}<rp-ripple></rp-ripple></button>
          <button @click=${this.combine}>${t.combine_area}<rp-ripple></rp-ripple></button>
          <button @click=${this.cancel}>${t.cancel_adopt}<rp-ripple></rp-ripple></button>
        </div>
      </div>
    `;
  }

  private climateSensorIds(section: DraftSection): string[] {
    const ids = section.areas?.length
      ? section.areas
      : section.sensor_area
        ? [section.sensor_area]
        : [];
    const resolved = this.heatingAreas(ids);
    const targets = resolved.length ? resolved : [undefined];
    const hidden = new Set(section.hidden ?? []);
    const sensors: string[] = [];
    for (const area of targets) {
      for (const id of [
        section.temperature || area?.temperature,
        section.humidity || area?.humidity,
      ]) {
        if (id && !hidden.has(id)) sensors.push(id);
      }
    }
    return sensors;
  }

  private selection(section: DraftSection): Map<string, string> {
    const labels = new Map(
      shown(section, this.sources).map((i) => [i.entity, i.name || this.label(i.entity)]),
    );
    if (section.kind === "climate") {
      for (const id of this.climateSensorIds(section)) labels.set(id, this.label(id));
    }
    return labels;
  }

  private accept(): void {
    const area = this.sources.areas.find((a) => a.id === this.proposal);
    if (area) this.announce(this.adoption(area));
    this.cancel();
  }
  private combine(): void {
    const area = this.sources.areas.find((a) => a.id === this.proposal);
    if (area) this.patch({ areas: [area.id], hidden: this.adoption(area).hidden ?? [] });
    this.cancel();
  }
  private cancel(): void {
    this.proposal = undefined;
  }
  private restore(event: Event): void {
    const id = (event.currentTarget as HTMLElement).dataset["id"];
    this.patch({ hidden: this.section.hidden?.filter((key) => key !== id) ?? [] });
  }
  private items({ detail }: CustomEvent<readonly DraftItem[]>): void {
    if (this.section.kind === "lights") {
      this.dispatchEvent(
        new CustomEvent("lights-moved", { detail: { section: this.section, items: detail } }),
      );
    } else this.announce(editItems(this.section, detail, this.sources));
  }
  private actions({ detail }: CustomEvent<readonly DraftItem[]>): void {
    this.patch({ cover_actions: detail });
  }
  private change({ detail }: CustomEvent<Partial<DraftSection> & { place?: Slot }>): void {
    if (detail.place) {
      this.dispatchEvent(new CustomEvent("section-placed", { detail: detail.place }));
      return;
    }
    this.patch("plan" in detail ? { ...detail, areas: [], outdoors: false, building: "" } : detail);
  }
  private patch(changes: Partial<DraftSection>): void {
    this.announce({ ...this.section, ...changes });
  }
  private announce(detail: DraftSection): void {
    this.dispatchEvent(new CustomEvent("section-changed", { detail }));
  }
}
