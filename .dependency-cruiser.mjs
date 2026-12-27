/**
 * Module boundaries of the frontend.
 *
 * `frontend/src` has four layers: `entries` load `pages`, pages put `features` together, and
 * all of them use what is `shared`. Every directory in a layer is a module with a facade, its
 * `index.ts`, which others import as `#layer/name`. This table says who may use whom.
 */

/** What a feature of a display gets. */
const DISPLAY = ["shared/domain", "shared/i18n", "shared/session", "shared/ui", "shared/popup"];
/** What a feature of Better Areas gets. */
const AREAS = ["shared/domain", "shared/house", "shared/areas-kit", "shared/ui"];

const ALLOWED = {
  "shared/domain": [],
  "shared/house": ["shared/domain"],
  "shared/i18n": [],
  "shared/ui": [],
  "shared/popup": ["shared/ui"],
  "shared/session": ["shared/domain", "shared/i18n"],
  "shared/gateway": ["shared/domain", "shared/session"],
  "shared/areas-kit": ["shared/domain", "shared/house", "shared/ui"],

  "features/actions": DISPLAY,
  "features/cameras": DISPLAY,
  "features/climate": [...DISPLAY, "features/thermostat"],
  "features/clock": DISPLAY,
  "features/covers": DISPLAY,
  "features/lights": DISPLAY,
  "features/notifications": DISPLAY,
  "features/scenes": DISPLAY,
  "features/status": DISPLAY,
  "features/tabs": DISPLAY,
  "features/area-plan": [...DISPLAY, "shared/house", "features/floorplan", "features/lights"],
  "features/pairing": ["shared/domain", "shared/gateway", "shared/ui"],
  "features/offline": ["shared/gateway", "shared/ui"],

  "features/floorplan": ["shared/domain", "shared/house", "shared/ui"],
  "features/thermostat": ["shared/domain", "shared/ui"],
  "features/thermostat-more-info": ["shared/domain", "features/thermostat"],

  "features/house3d": [...AREAS, "features/floorplan"],
  "features/house-overview": [...AREAS, "features/floorplan"],
  "features/plan-editor": [...AREAS, "features/floorplan", "features/house3d"],
  "features/map-import": AREAS,
  "features/drawing-import": AREAS,
  "features/schedules": [...AREAS, "features/floorplan", "features/thermostat"],
  "features/plugins": AREAS,
  "features/rooms": [...AREAS, "features/floorplan", "features/schedules"],

  "pages/room": ["shared/", "features/"],
  "pages/areas": ["shared/", "features/"],
  "pages/editor": ["shared/", "pages/room"],
  "pages/lovelace": ["shared/", "pages/room"],
};

/** npm packages that only some modules may use. */
const PACKAGES = {
  "home-assistant-js-websocket": ["shared/gateway"],
  "pdfjs-dist": ["features/drawing-import"],
  three: ["features/house3d"],
};

const SRC = "^frontend/src";
const MODULE = `${SRC}/([^/]+/[^/]+)/`;

const modules = Object.entries(ALLOWED).map(([module, allowed]) => ({
  name: `${module.replace("/", "-")}-dependencies`,
  comment: `${module} may only use: ${allowed.join(", ") || "nothing"}. See .dependency-cruiser.mjs.`,
  severity: "error",
  from: { path: `${SRC}/${module}/` },
  to: {
    path: `${SRC}/`,
    pathNot: `${SRC}/(${[module, ...allowed].map((name) => (name.endsWith("/") ? name : `${name}/`)).join("|")})`,
  },
}));

const packages = Object.entries(PACKAGES).map(([name, users]) => ({
  name: `${name.replaceAll(/\W+/g, "-")}-package`,
  comment: `Only ${users.join(", ")} may use ${name}. See .dependency-cruiser.mjs.`,
  severity: "error",
  from: { path: `${SRC}/`, pathNot: `${SRC}/(${users.join("|")})/` },
  to: { path: `node_modules/(@types/)?${name}/` },
}));

/** @type {import("dependency-cruiser").IConfiguration} */
export default {
  forbidden: [
    ...modules,
    ...packages,
    {
      name: "facade-only",
      comment: "Import other modules through their facade, as `#layer/name`.",
      severity: "error",
      from: { path: MODULE },
      to: { path: MODULE, pathNot: [`${SRC}/$1/`, `${SRC}/[^/]+/[^/]+/index\\.ts$`] },
    },
    {
      name: "thin-entries",
      comment: "Entries only load pages and features, through their facades.",
      severity: "error",
      from: { path: `${SRC}/entries/` },
      to: { path: MODULE, pathNot: `${SRC}/[^/]+/[^/]+/index\\.ts$` },
    },
    {
      name: "no-entry-imports",
      comment: "Nothing may use an entry but another one.",
      severity: "error",
      from: { path: `${SRC}/`, pathNot: `${SRC}/entries/` },
      to: { path: `${SRC}/entries/` },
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
      to: { path: `${SRC}/`, pathNot: `${SRC}/(entries|${Object.keys(ALLOWED).join("|")})/` },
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
    enhancedResolveOptions: {
      conditionNames: ["import", "types", "default"],
      exportsFields: ["exports"],
    },
  },
};
