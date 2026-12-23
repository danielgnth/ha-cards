import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import type { Plugin, Rolldown } from "vite";

const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

interface Options {
  /** Largest allowed gzip size, in bytes, of an entry with everything it loads up front. */
  readonly budgets: Readonly<Record<string, number>>;
}

function staticClosure(bundle: Rolldown.OutputBundle, entry: string): Set<string> {
  const files = new Set<string>();
  const visit = (file: string): void => {
    const chunk = bundle[file];
    if (files.has(file) || chunk?.type !== "chunk") return;
    files.add(file);
    for (const imported of chunk.imports) visit(imported);
  };
  visit(entry);
  return files;
}

/**
 * Writes `.gz` and `.br` files, which Home Assistant's web server picks up by
 * itself, and fails the build when an entry outgrows its budget.
 */
export function releaseAssets({ budgets }: Options): Plugin {
  return {
    name: "release-assets",
    apply: "build",
    async writeBundle({ dir = "" }, bundle) {
      const sizes = new Map<string, number>();
      for (const file of Object.keys(bundle).filter((name) => name.endsWith(".js"))) {
        const path = join(dir, file);
        const content = await readFile(path);
        const [zipped, brotli] = await Promise.all([
          compressGzip(content, { level: 9 }),
          compressBrotli(content),
        ]);
        await Promise.all([writeFile(`${path}.gz`, zipped), writeFile(`${path}.br`, brotli)]);
        sizes.set(file, zipped.length);
      }
      for (const output of Object.values(bundle)) {
        const budget = output.type === "chunk" && output.isEntry ? budgets[output.name] : undefined;
        if (budget === undefined) continue;
        const total = [...staticClosure(bundle, output.fileName)].reduce(
          (sum, file) => sum + (sizes.get(file) ?? 0),
          0,
        );
        const summary = `${output.fileName}: ${total} of ${budget} bytes (gzip, all chunks)`;
        if (total > budget) this.error(`Over the size budget. ${summary}`);
        this.info(summary);
      }
    },
  };
}
