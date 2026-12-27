import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { litHmr } from "./frontend/tools/lit-hmr.ts";
import { minifyTemplates } from "./frontend/tools/minify-templates.ts";
import { releaseAssets } from "./frontend/tools/release-assets.ts";
import { splitIcons } from "./frontend/tools/split-icons.ts";

/**
 * Oldest browser we support. Wall displays run a system WebView that is rarely
 * updated: the original Shelly Wall Display reports Chromium 119 and the XL 131,
 * but the X2 is based on Android 8.1 and unconfirmed, hence the margin.
 * `lib` in `frontend/tsconfig.json` limits built-in APIs accordingly.
 */
const BROWSER_TARGET = "chrome87";

const KIB = 1024;
const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/** Other addresses go into HA_ORIGIN, separated by commas. */
const homeAssistantOrigins = [
  /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/,
  "http://homeassistant.local:8123",
  ...(process.env["HA_ORIGIN"]?.split(",") ?? []),
];

export default defineConfig({
  root: path("./frontend"),
  publicDir: false,
  plugins: [
    litHmr(),
    splitIcons(),
    minifyTemplates(),
    releaseAssets({ budgets: { wall: 56 * KIB, lovelace: 56 * KIB } }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    // Home Assistant serves the page, so scripts are requested from its origin.
    cors: { origin: homeAssistantOrigins },
    // The repository also contains the credentials of the development instance.
    fs: { allow: [path("./frontend"), path("./node_modules")] },
  },
  build: {
    outDir: path("./custom_components/room_panels/frontend"),
    emptyOutDir: true,
    target: BROWSER_TARGET,
    manifest: "manifest.json",
    modulePreload: false,
    reportCompressedSize: false,
    // Those of the libraries want to be named wherever their code goes.
    license: { fileName: "licenses.md" },
    rolldownOptions: {
      input: {
        areas: path("./frontend/src/entries/areas.ts"),
        dashboards: path("./frontend/src/entries/dashboards.ts"),
        editor: path("./frontend/src/entries/editor.ts"),
        preview: path("./frontend/src/entries/preview.ts"),
        lovelace: path("./frontend/src/entries/lovelace.ts"),
        wall: path("./frontend/src/entries/wall.ts"),
      },
      output: {
        entryFileNames: "[name]-[hash].js",
        chunkFileNames: "[name]-[hash].js",
      },
    },
  },
  test: {
    environment: "happy-dom",
    dir: path("."),
    include: ["frontend/tests/**/*.test.ts", "lint/**/*.test.ts"],
  },
});
