import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const RUNTIME = fileURLToPath(new URL("./lit-hmr-runtime.ts", import.meta.url));

/** Hot reload for Lit elements: every module that defines one accepts its own updates. */
export function litHmr(): Plugin {
  return {
    name: "lit-hmr",
    apply: "serve",
    enforce: "pre",
    transform: {
      filter: { id: /\/src\/.*\.ts$/, code: "@customElement(" },
      handler(code) {
        return {
          // Same line, so line numbers in stack traces stay correct.
          code: `import ${JSON.stringify(RUNTIME)};${code}\nimport.meta.hot?.accept();\n`,
          map: null,
        };
      },
    },
  };
}
