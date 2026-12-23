// biome-ignore lint/performance/noNamespaceImport: runs in Node, and looks icons up by name
import * as icons from "@mdi/js";
import type { Plugin } from "vite";

const PREFIX = "\0icon:";
const IMPORT = /import\s*\{([^}]*)\}\s*from\s*["']@mdi\/js["'];?/g;

/**
 * Makes a module of each icon. `@mdi/js` is a single file, so without this the
 * icons used by any page end up in the scripts of all pages.
 */
export function splitIcons(): Plugin {
  const paths = new Map(Object.entries(icons));
  return {
    name: "split-icons",
    apply: "build",
    resolveId: (id) => (id.startsWith("icon:") ? `\0${id}` : undefined),
    load(id) {
      if (!id.startsWith(PREFIX)) return;
      const path = paths.get(id.slice(PREFIX.length));
      if (!path) this.error(`Unknown icon ${id.slice(PREFIX.length)}`);
      return `export default ${JSON.stringify(path)};`;
    },
    transform: {
      filter: { id: /\/src\/.*\.ts$/, code: "@mdi/js" },
      handler: (code) => ({
        code: code.replaceAll(IMPORT, (_, names: string) =>
          names
            .split(",")
            .map((name) => name.trim())
            .filter(Boolean)
            .map((name) => `import ${name} from "icon:${name}";`)
            .join(""),
        ),
        map: null,
      }),
    },
  };
}
