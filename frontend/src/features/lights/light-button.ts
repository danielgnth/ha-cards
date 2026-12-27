import { property } from "lit/decorators.js";
import { displayName, type LightView, lightView, type RoomEntity } from "#shared/domain";
import { PowerButton } from "./power-button";

export interface LightLook {
  readonly name: string;
  readonly view: LightView;
  readonly isOn: boolean;
  /** `undefined` if there is nothing to say about it. */
  readonly brightness: string | undefined;
  readonly status: string;
  readonly color: string;
}

/**
 * Base of whatever stands for one light. Holding it fires `light-selected` to open its
 * popup, if there is anything to adjust.
 */
export abstract class LightButton extends PowerButton {
  @property({ attribute: false }) light!: RoomEntity;

  protected override entityIds(): readonly string[] {
    return [this.light.entity];
  }

  protected get look(): LightLook {
    const { localize } = this.session;
    const entity = this.entity(this.light.entity);
    const view = lightView(entity);
    // "All on" is also meant for those that cannot be reached.
    const isOn = view.available && this.power.resolve(view.isOn, this.light.entity);
    // Whether it is on is visible anyway, so only a screen reader says it.
    const brightness =
      isOn && view.brightness !== undefined ? localize.percent(view.brightness) : undefined;
    const status = view.available
      ? (brightness ?? localize.text(isOn ? "light.on" : "light.off"))
      : localize.text("state.unavailable");
    const color = isOn
      ? (this.light.accent ?? view.color ?? "var(--rp-light)")
      : "var(--rp-text-muted)";
    return { name: displayName(this.light, entity), view, isOn, brightness, status, color };
  }

  protected override open(): boolean {
    if (!lightView(this.entity(this.light.entity)).adjustable) return false;
    this.dispatchEvent(new CustomEvent("light-selected"));
    return true;
  }

  protected override tap(): void {
    const { entity } = this.light;
    const turnOn = !this.power.resolve(lightView(this.entity(entity)).isOn, entity);
    this.expect(turnOn, this.session.actions.setPower([entity], turnOn));
  }
}
