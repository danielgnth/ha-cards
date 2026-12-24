/** Packs the built integration for HACS. */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = `${root}custom_components/room_panels`;
const staging = `${root}dist/room_panels`;
const archive = `${root}dist/room_panels.zip`;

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

// HACS unpacks the archive into custom_components/room_panels, so no top folder.
execFileSync("zip", ["-qr", archive, "."], { cwd: staging });
console.info(`Created ${archive}`);
