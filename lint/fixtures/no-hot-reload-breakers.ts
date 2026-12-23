class Element extends LitElement {
  #count = 0; // expect
  private readonly toggle = () => this.requestUpdate(); // expect
  private readonly value = new OptimisticValue(this);
  private readonly controller = new Controller(this, () => this.announce());
  private name = "";
  private method(): void {
    items.map((item) => item.id);
  }
}
class Tile extends RoomElement {
  private readonly toggle = (event: Event) => {}; // expect
}
class Store {
  readonly #states = new Map();
  private readonly listener = () => undefined;
}
