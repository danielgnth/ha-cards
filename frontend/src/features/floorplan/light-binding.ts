import { AsyncDirective, directive } from "lit/async-directive.js";
import type { EntityState, EntityStates } from "#shared/domain";
import { lightLiveState } from "./state";

export interface LightReader {
  get(id: string): EntityState | undefined;
  subscribe(ids: readonly string[], listener: () => void): () => void;
}

type Paint = (value: ReturnType<typeof lightLiveState>, name: string) => unknown;

/** On panels each lamp updates just its button and glow. The editor passes a snapshot. */
class LightBinding extends AsyncDirective {
  private stop: (() => void) | undefined;
  private read: (() => unknown) | undefined;
  private listen: (() => void) | undefined;
  render(
    entity: string,
    states: EntityStates,
    reader: LightReader | undefined,
    paint: Paint,
  ): unknown {
    this.disconnected();
    this.read = () => {
      const state = reader ? reader.get(entity) : states.get(entity);
      const name = state?.attributes["friendly_name"];
      return paint(
        lightLiveState(entity, reader ?? states),
        typeof name === "string" ? name : entity,
      );
    };
    this.listen = () => {
      this.stop = reader?.subscribe([entity], () => this.setValue(this.read?.()));
    };
    if (this.isConnected) this.listen();
    return this.read();
  }
  protected override disconnected(): void {
    this.stop?.();
    this.stop = undefined;
  }
  protected override reconnected(): void {
    this.listen?.();
    this.setValue(this.read?.());
  }
}
export const lightBinding = directive(LightBinding);
