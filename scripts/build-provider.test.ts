import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import { test } from "vitest";
import { buildProvider } from "./build-provider";

test("builds a small, isolated and reproducible provider while pruning stale chunks", async () => {
  const outdir = await mkdtemp(join(tmpdir(), "radar-build-"));
  try {
    await mkdir(join(outdir, "chunks"));
    await writeFile(join(outdir, "chunks", "obsolete.mjs"), "obsolete");
    await writeFile(join(outdir, "extension.mjs"), "preserve entry point");
    await buildProvider(outdir);
    const snapshot = async () => {
      const files = (await readdir(outdir, { recursive: true }))
        .filter((name) => name.endsWith(".mjs"))
        .sort();
      return Promise.all(
        files.map(async (name) => ({
          name,
          content: await readFile(join(outdir, name), "utf8"),
        })),
      );
    };
    const first = await snapshot();
    assert.ok(
      first.reduce(
        (size, { content }) => size + Buffer.byteLength(content),
        0,
      ) < 1_000_000,
      "Shared provider dependencies must keep the complete provider below 1 MB",
    );
    assert.ok(!first.some(({ name }) => name.endsWith("obsolete.mjs")));
    const notices = await readFile(
      join(outdir, "THIRD-PARTY-NOTICES.txt"),
      "utf8",
    );
    assert.match(notices, /^zod \d+\.\d+\.\d+ \(MIT\)$/m);
    assert.match(notices, /Permission is hereby granted/);
    assert.equal(
      await readFile(join(outdir, "extension.mjs"), "utf8"),
      "preserve entry point",
    );
    await promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        "await Promise.all(process.argv.slice(1).map(url => import(url)))",
        ...first
          .filter(({ name }) => name !== "extension.mjs")
          .map(({ name }) => pathToFileURL(join(outdir, name)).href),
      ],
      { cwd: outdir },
    );
    await buildProvider(outdir);
    assert.deepEqual(await snapshot(), first);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
}, 30_000);
