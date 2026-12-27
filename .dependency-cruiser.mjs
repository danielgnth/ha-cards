/**
 * Module boundaries of the frontend.
 *
 * Every directory in `frontend/src` is a module with a facade, its `index.ts`,
 * which others import as `#name`. This table says who may use whom.
 */
const ALLOWED = {
  domain: [],
  i18n: [],
  ui: [],
  popup: ["ui"],
  session: ["domain", "i18n"],
  gateway: ["domain", "session"],
  features: ["floorplan", "thermostat", "domain", "i18n", "session", "ui", "popup"],
  room: ["domain", "i18n", "session", "gateway", "features", "ui"],
  pairing: ["domain", "gateway", "ui"],
  offline: ["gateway", "ui"],
  lovelace: ["domain", "gateway", "room", "ui"],
  editor: ["domain", "gateway", "room", "ui"],
  floorplan: ["domain", "ui"],
  house3d: ["domain", "floorplan", "ui"],
  thermostat: ["domain", "ui"],
  areas: ["domain", "floorplan", "house3d", "thermostat", "ui"],
  entries: ["gateway", "room", "pairing", "offline", "lovelace", "editor", "areas", "thermostat"],
};

/** npm packages that only some modules may use. */
const PACKAGES = {
  "home-assistant-js-websocket": ["gateway"],
  lit: [
    "session",
    "ui",
    "popup",
    "features",
    "room",
    "pairing",
    "offline",
    "lovelace",
    "editor",
    "floorplan",
    "house3d",
    "thermostat",
    "areas",
  ],
  "@mdi/js": [
    "features",
    "popup",
    "offline",
    "editor",
    "floorplan",
    "house3d",
    "thermostat",
    "areas",
  ],
};

const SRC = "^frontend/src";

const layers = Object.entries(ALLOWED).map(([module, allowed]) => ({
  name: `${module}-dependencies`,
  comment: `${module} may only use: ${allowed.join(", ") || "nothing"}. See .dependency-cruiser.mjs.`,
  severity: "error",
  from: { path: `${SRC}/${module}/` },
  to: { path: `${SRC}/`, pathNot: `${SRC}/(${[module, ...allowed].join("|")})/` },
}));

const packages = Object.entries(PACKAGES).map(([name, modules]) => ({
  name: `${name.replaceAll(/\W+/g, "-").replace(/^-/, "")}-package`,
  comment: `Only ${modules.join(", ")} may use ${name}. See .dependency-cruiser.mjs.`,
  severity: "error",
  from: { path: `${SRC}/`, pathNot: `${SRC}/(${modules.join("|")})/` },
  to: { path: `node_modules/${name}/` },
}));

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    ...layers,
    ...packages,
    {
      name: "facade-only",
      comment: "Import other modules through their facade, as `#name`.",
      severity: "error",
      from: { path: `${SRC}/([^/]+)/` },
      to: { path: `${SRC}/[^/]+/.+`, pathNot: [`${SRC}/$1/`, `${SRC}/[^/]+/index\\.ts$`] },
    },
    {
      name: "features-are-independent",
      comment: "A feature must not know other features. Share code through ui, session or domain.",
      severity: "error",
      from: { path: `${SRC}/features/([^/]+)/` },
      to: { path: `${SRC}/features/`, pathNot: `${SRC}/features/$1/` },
    },
    {
      name: "no-circular",
      comment: "Circular imports make the load order of elements unpredictable.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-unknown-module",
      comment: "New directories need an entry in ALLOWED in .dependency-cruiser.mjs.",
      severity: "error",
      from: {},
      to: { path: `${SRC}/`, pathNot: `${SRC}/(${Object.keys(ALLOWED).join("|")})/` },
    },
    {
      name: "no-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-dev-dependencies",
      comment: "This would end up in the bundle. Move the package to `dependencies`.",
      severity: "error",
      from: { path: `${SRC}/` },
      to: { dependencyTypes: ["npm-dev", "npm-no-pkg", "npm-unknown"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "frontend/tsconfig.json" },
    enhancedResolveOptions: { conditionNames: ["import", "types", "default"] },
  },
};
