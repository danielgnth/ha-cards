html`<button @click=${() => this.toggle()}></button>`; // expect
html`<ha-form .computeLabel=${(schema) => schema.name}></ha-form>`; // expect

html`<button @click=${this.toggle}></button>`;
html`${items.map((item) => html`<li>${item}</li>`)}`;
css`${() => 1}`;
