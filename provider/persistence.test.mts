import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { writeJsonAtomically } from "./persistence.mjs";

test("replaces JSON without leaving a temporary file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-persistence-"));
    try {
        const path = join(directory, "state.json");
        await writeJsonAtomically(path, { value: 1 });
        await writeJsonAtomically(path, { value: 2 }, 2);
        expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ value: 2 });
        expect(await readdir(directory)).toEqual(["state.json"]);
    } finally {
        await rm(directory, { recursive: true });
    }
});
