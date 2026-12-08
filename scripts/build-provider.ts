import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { bundledPackage, thirdPartyNotices } from "./third-party-notices.ts";

const source = fileURLToPath(new URL("../provider/", import.meta.url));
const nodeModules = fileURLToPath(new URL("../node_modules/", import.meta.url));

export const buildProvider = async (outdir: string) => {
  const entries = (await readdir(source))
    .filter(
      (name) =>
        name.endsWith(".mts") &&
        !name.endsWith(".test.mts") &&
        !name.endsWith(".d.mts"),
    )
    .sort()
    .map((name) => join(source, name));
  const result = await build({
    entryPoints: entries,
    outdir,
    outExtension: { ".js": ".mjs" },
    chunkNames: "chunks/[name]-[hash]",
    bundle: true,
    splitting: true,
    minify: true,
    format: "esm",
    platform: "node",
    banner: {
      js: 'import { createRequire as __radarCreateRequire } from "node:module"; const require = __radarCreateRequire(import.meta.url);',
    },
    write: false,
    metafile: true,
  });
  const packages = Object.keys(result.metafile.inputs).flatMap(
    (path) => bundledPackage(path) ?? [],
  );

  // Keep the staged entry point and assets; remove only obsolete build chunks.
  await rm(join(outdir, "chunks"), { recursive: true, force: true });
  for (const file of result.outputFiles) {
    await mkdir(dirname(file.path), { recursive: true });
    await writeFile(file.path, file.contents);
  }
  await writeFile(
    join(outdir, "THIRD-PARTY-NOTICES.txt"),
    await thirdPartyNotices(packages, nodeModules),
  );
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  await buildProvider(
    fileURLToPath(
      new URL("../dist/radar/.github/extensions/radar/", import.meta.url),
    ),
  );
}
