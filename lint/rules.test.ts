import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

/**
 * A GritQL pattern that stops matching fails silently. So each rule has a fixture
 * in which exactly the lines marked with "// expect" must be reported.
 */
const path = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));
const BIOME = path("../node_modules/.bin/biome");

function reportedLines(rule: string, fixture: string): number[] {
  const directory = mkdtempSync(join(tmpdir(), "grit-rule-"));
  try {
    copyFileSync(rule, join(directory, "rule.grit"));
    copyFileSync(fixture, join(directory, "fixture.ts"));
    const config = { plugins: ["./rule.grit"], linter: { rules: { preset: "none" } } };
    writeFileSync(join(directory, "biome.json"), JSON.stringify(config));
    const { stdout } = spawnSync(
      BIOME,
      ["lint", "--only=plugin", "--reporter=github", "--max-diagnostics=none", "fixture.ts"],
      { cwd: directory, encoding: "utf8" },
    );
    const lines = [...stdout.matchAll(/^::error.*?\bline=(\d+)/gm)].map(([, line]) => Number(line));
    return [...new Set(lines)].sort((a, b) => a - b);
  } finally {
    rmSync(directory, { recursive: true });
  }
}

test.each(readdirSync(path("rules")).map((file) => file.replace(".grit", "")))("%s", (name) => {
  const fixture = path(`fixtures/${name}.ts`);
  const expected = readFileSync(fixture, "utf8")
    .split("\n")
    .flatMap((line, index) => (line.endsWith("// expect") ? [index + 1] : []));
  expect(expected.length).toBeGreaterThan(0);
  expect(reportedLines(path(`rules/${name}.grit`), fixture)).toEqual(expected);
});
