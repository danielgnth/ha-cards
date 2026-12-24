/** Copies the version from package.json to the manifest, where Home Assistant reads it. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

const { version } = JSON.parse(readFileSync(path("../package.json"), "utf8"));
const manifest = path("../custom_components/room_panels/manifest.json");
const before = readFileSync(manifest, "utf8");
const after = before.replace(/("version": ")[^"]*/, `$1${version}`);
if (JSON.parse(after).version !== version) throw new Error("The manifest has no version");
writeFileSync(manifest, after);
console.info(`Set the version of the manifest to ${version}`);
