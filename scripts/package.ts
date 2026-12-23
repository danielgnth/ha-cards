/** Packs the built integration for HACS: `node scripts/package.ts 1.2.0`. */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = `${root}custom_components/room_panels`;
const staging = `${root}dist/room_panels`;
const archive = `${root}dist/room_panels.zip`;

const [version = ""] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+([-.]?[a-z0-9.]+)?$/.test(version)) {
  throw new Error(`Not a version: "${version}"`);
}
if (!existsSync(`${source}/frontend/manifest.json`)) {
  throw new Error("The frontend is missing. Run `pnpm build` first.");
}

rmSync(`${root}dist`, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
const isShipped = (file: string): boolean =>
  !relative(source, file)
    .split(sep)
    .some((part) => part.startsWith(".") || part === "__pycache__");
cpSync(source, staging, { recursive: true, filter: isShipped });

const manifestPath = `${staging}/manifest.json`;
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);

// HACS unpacks the archive into custom_components/room_panels, so no top folder.
execFileSync("zip", ["-qr", archive, "."], { cwd: staging });
console.info(`Created ${archive}`);
