import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const manifestSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    license: z.string(),
  })
  .loose();

/** Returns the npm package name for a bundled module path, if it is in node_modules. */
export const bundledPackage = (path: string) => {
  const parts = path.split(/[\\/]/);
  const index = parts.lastIndexOf("node_modules");
  if (index < 0) return undefined;
  const scope = parts[index + 1];
  if (!scope) return undefined;
  if (!scope.startsWith("@")) return scope;
  const name = parts[index + 2];
  return name ? `${scope}/${name}` : undefined;
};

const licenseText = async (directory: string) => {
  const file = (await readdir(directory))
    .filter((name) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(name))
    .sort()[0];
  if (!file)
    throw new Error(`Bundled package has no license file: ${directory}`);
  return (await readFile(join(directory, file), "utf8")).trim();
};

/** Builds a third-party notice for packages bundled into a shipped Radar file. */
export const thirdPartyNotices = async (
  packages: Iterable<string>,
  nodeModules: string,
) => {
  const names = [...new Set(packages)].sort();
  const sections = await Promise.all(
    names.map(async (name) => {
      const directory = join(nodeModules, ...name.split("/"));
      const manifest = manifestSchema.parse(
        JSON.parse(await readFile(join(directory, "package.json"), "utf8")),
      );
      return `${manifest.name} ${manifest.version} (${manifest.license})\n\n${await licenseText(directory)}`;
    }),
  );
  return (
    [
      "Radar bundles the following third-party packages. Their licenses follow.",
      ...sections,
    ].join(`\n\n${"-".repeat(72)}\n\n`) + "\n"
  );
};
