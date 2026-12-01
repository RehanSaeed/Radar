import {
  cp,
  lstat,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

const versionSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const pluginSchema = z.object({ version: versionSchema }).loose();
const catalogSchema = z
  .object({
    metadata: z.object({ version: versionSchema }).loose(),
    plugins: z.tuple([
      z.object({ name: z.literal("radar"), version: versionSchema }).loose(),
    ]),
  })
  .loose();

export const buildDistribution = async (
  sourceRoot: string,
  outputRoot: string,
  releaseVersion?: string,
) => {
  const source = join(sourceRoot, ".github");
  const output = join(outputRoot, ".github");
  const extension = join(source, "extensions", "radar");
  const modules = new Set(
    (await readdir(join(sourceRoot, "provider")))
      .filter(
        (name) =>
          name.endsWith(".mts") &&
          !name.endsWith(".test.mts") &&
          !name.endsWith(".d.mts"),
      )
      .map((name) => name.replace(/\.mts$/, ".mjs")),
  );
  const plugin = pluginSchema.parse(
    JSON.parse(await readFile(join(source, "plugin.json"), "utf8")),
  );
  const catalog = catalogSchema.parse(
    JSON.parse(
      await readFile(join(source, "plugin", "marketplace.json"), "utf8"),
    ),
  );
  const version = versionSchema.parse(releaseVersion ?? plugin.version);
  if (
    plugin.version !== catalog.metadata.version ||
    plugin.version !== catalog.plugins[0].version
  ) {
    throw new Error("Source plugin and marketplace versions must agree");
  }
  plugin.version = version;
  catalog.metadata.version = version;
  catalog.plugins[0].version = version;
  await rm(outputRoot, { recursive: true, force: true });
  await mkdir(join(output, "plugin"), { recursive: true });
  await writeFile(
    join(output, "plugin.json"),
    `${JSON.stringify(plugin, null, 2)}\n`,
  );
  await writeFile(
    join(output, "plugin", "marketplace.json"),
    `${JSON.stringify(catalog, null, 2)}\n`,
  );
  await cp(extension, join(output, "extensions", "radar"), {
    recursive: true,
    filter: async (path) => {
      const parts = relative(extension, path).split(/[\\/]/);
      let included: boolean;
      if (parts.length === 1) {
        included =
          parts[0] === "" ||
          [
            "chunks",
            "web",
            "extension.mjs",
            "dependencies.mjs",
            "copilot-extension.json",
            "radar.png",
          ].includes(parts[0] ?? "") ||
          modules.has(parts[0] ?? "");
      } else {
        included =
          parts.length === 2 &&
          ((parts[0] === "chunks" &&
            /^chunk-[A-Z0-9]+\.mjs$/.test(parts[1] ?? "")) ||
            (parts[0] === "web" && parts[1] === "index.html"));
      }
      if (included && (await lstat(path)).isSymbolicLink()) {
        throw new Error(`Distribution cannot include a symbolic link: ${path}`);
      }
      return included;
    },
  });
};

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const source = fileURLToPath(new URL("../", import.meta.url));
  await buildDistribution(
    source,
    join(source, "dist", "radar"),
    process.argv[2],
  );
}
