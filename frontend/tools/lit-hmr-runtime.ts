/**
 * Browser half of the Lit hot reload. A custom element cannot be defined twice,
 * so a new version of a class is grafted onto the one already registered and
 * every instance on the page renders again, keeping its state.
 */
import { adoptStyles, type CSSResultOrNative, type LitElement } from "lit";

type ElementClass = CustomElementConstructor & {
  readonly elementStyles?: CSSResultOrNative[];
  readonly observedAttributes?: string[];
};

const OWN_PREFIXES = ["rp-", "room-panels-"];
const FIXED_STATICS = new Set<PropertyKey>(["length", "name", "prototype"]);
const PATCHED = Symbol.for("room-panels-hmr");

function graft(target: object, source: object, skip: ReadonlySet<PropertyKey>): void {
  for (const key of Reflect.ownKeys(target)) {
    if (!skip.has(key) && !Object.getOwnPropertyDescriptor(source, key)) {
      Reflect.deleteProperty(target, key);
    }
  }
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (descriptor && !skip.has(key)) Reflect.defineProperty(target, key, descriptor);
  }
  Object.setPrototypeOf(target, Object.getPrototypeOf(source));
}

function* elementsOf(root: Document | ShadowRoot, tag: string): Generator<LitElement> {
  for (const element of root.querySelectorAll("*")) {
    if (element.localName === tag) yield element as LitElement;
    if (element.shadowRoot) yield* elementsOf(element.shadowRoot, tag);
  }
}

function replaceClass(tag: string, registered: ElementClass, updated: ElementClass): void {
  // Reading this makes Lit collect the properties and styles of the new class.
  void updated.observedAttributes;
  graft(registered.prototype, updated.prototype, new Set(["constructor"]));
  graft(registered, updated, FIXED_STATICS);
  for (const element of elementsOf(document, tag)) {
    if (element.shadowRoot && registered.elementStyles) {
      adoptStyles(element.shadowRoot, registered.elementStyles);
    }
    element.requestUpdate();
  }
  console.info(`[hmr] <${tag}> updated`);
}

const registry = customElements as CustomElementRegistry & { [PATCHED]?: boolean };

if (!registry[PATCHED]) {
  registry[PATCHED] = true;
  const define = registry.define.bind(registry);
  registry.define = (tag, elementClass, options) => {
    const registered = registry.get(tag);
    const isOwn = OWN_PREFIXES.some((prefix) => tag.startsWith(prefix));
    if (registered && isOwn) replaceClass(tag, registered, elementClass);
    else define(tag, elementClass, options);
  };
}
