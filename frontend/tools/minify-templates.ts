import type { Plugin } from "vite";

interface Node {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}
interface Template extends Node {
  readonly tag: Node & { readonly name?: string };
  readonly quasi: { readonly quasis: readonly Node[] };
}

/**
 * Only what is safe without parsing: spaces inside of values and selectors can matter. So can those
 * at both ends, as a value may follow: `calc(100vw - ${edge}px)`.
 */
const minifyStyles = (styles: string): string =>
  styles
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/ ?([{};,]) ?/g, "$1")
    .replaceAll(";}", "}")
    .replaceAll(/([{;][\w-]+): /g, "$1:");

/** Browsers treat a line break with indentation like a single space as well. */
const minifyMarkup = (markup: string): string => markup.replaceAll(/\s*\n\s*/g, " ");

const MINIFIERS: Readonly<Record<string, (text: string) => string>> = {
  css: minifyStyles,
  html: minifyMarkup,
  svg: minifyMarkup,
};

function findTemplates(value: unknown, found: Template[] = []): Template[] {
  if (Array.isArray(value)) {
    for (const item of value) findTemplates(item, found);
  } else if (value !== null && typeof value === "object") {
    if ("type" in value && value.type === "TaggedTemplateExpression") found.push(value as Template);
    for (const child of Object.values(value)) findTemplates(child, found);
  }
  return found;
}

/** Removes indentation and comments from Lit templates, which bundlers leave alone. */
export function minifyTemplates(): Plugin {
  return {
    name: "minify-templates",
    apply: "build",
    enforce: "post",
    transform: {
      filter: { id: /\/frontend\/src\/.*\.ts$/ },
      handler(code) {
        const texts = findTemplates(this.parse(code)).flatMap(({ tag, quasi }) => {
          const minify = MINIFIERS[tag.name ?? ""];
          return minify ? quasi.quasis.map(({ start, end }) => ({ start, end, minify })) : [];
        });
        // From the end, so that the positions before stay valid.
        texts.sort((one, other) => other.start - one.start);
        let result = code;
        for (const { start, end, minify } of texts) {
          result = result.slice(0, start) + minify(result.slice(start, end)) + result.slice(end);
        }
        return { code: result, map: null };
      },
    },
  };
}
