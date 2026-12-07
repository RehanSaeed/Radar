import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { buildDistribution } from "./build-distribution";

test("stages an isolated, versioned marketplace and excludes development files", async () => {
  const temporary = await mkdtemp(join(tmpdir(), "radar-distribution-"));
  const source = join(temporary, "source");
  const output = join(temporary, "output");
  try {
    const github = join(source, ".github");
    const extension = join(github, "extensions", "radar");
    await mkdir(extension, { recursive: true });
    await mkdir(join(github, "plugin"), { recursive: true });
    await mkdir(join(source, "provider"));
    await writeFile(join(source, "LICENSE"), "synthetic license");
    await writeFile(
      join(github, "plugin.json"),
      JSON.stringify({ version: "1.0.0" }),
    );
    await writeFile(
      join(github, "plugin", "marketplace.json"),
      JSON.stringify({
        metadata: { version: "1.0.0" },
        plugins: [{ name: "radar", version: "1.0.0" }],
      }),
    );
    await writeFile(join(extension, "extension.mjs"), "runtime");
    await writeFile(join(extension, "model.mjs"), "stale generated module");
    await mkdir(join(extension, "web"));
    await writeFile(join(extension, "web", "index.html"), "stale generated UI");
    await writeFile(join(extension, "model.d.mts"), "development only");
    await writeFile(join(extension, "private.txt"), "not part of the package");
    await mkdir(output);
    await writeFile(join(output, "obsolete"), "old");
    await buildDistribution(source, output, "2.3.4");
    const plugin = JSON.parse(
      await readFile(join(output, ".github", "plugin.json"), "utf8"),
    ) as { version: string };
    const catalog = JSON.parse(
      await readFile(
        join(output, ".github", "plugin", "marketplace.json"),
        "utf8",
      ),
    ) as { metadata: { version: string }; plugins: { version: string }[] };
    assert.equal(plugin.version, "2.3.4");
    assert.equal(catalog.metadata.version, "2.3.4");
    assert.equal(catalog.plugins[0]?.version, "2.3.4");
    assert.equal(
      await readFile(
        join(output, ".github", "extensions", "radar", "extension.mjs"),
        "utf8",
      ),
      "runtime",
    );
    assert.equal(
      await readFile(
        join(output, ".github", "extensions", "radar", "LICENSE"),
        "utf8",
      ),
      "synthetic license",
    );
    await assert.rejects(readFile(join(output, "obsolete")));
    await assert.rejects(
      readFile(join(output, ".github", "extensions", "radar", "model.d.mts")),
    );
    await assert.rejects(
      readFile(join(output, ".github", "extensions", "radar", "private.txt")),
    );
    await assert.rejects(
      readFile(join(output, ".github", "extensions", "radar", "model.mjs")),
    );
    await assert.rejects(
      readFile(
        join(output, ".github", "extensions", "radar", "web", "index.html"),
      ),
    );
    await assert.rejects(buildDistribution(source, output, "not-a-version"));
    assert.equal(
      await readFile(
        join(output, ".github", "extensions", "radar", "extension.mjs"),
        "utf8",
      ),
      "runtime",
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});
