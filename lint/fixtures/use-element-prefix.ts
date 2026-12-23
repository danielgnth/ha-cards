@customElement("my-card") // expect
class A extends LitElement {}
customElements.define("light-tile", B); // expect

@customElement("rp-light-tile")
class C extends LitElement {}
customElements.define("room-panels-card", D);
