import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vitest";

test("pinning a draft preserves its release tag", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/release.yml", import.meta.url),
    "utf8",
  );
  const update = workflow
    .split("\n")
    .find((line) =>
      line.includes(
        'gh api --method PATCH "repos/$GH_REPO/releases/$release_id"',
      ),
    );
  assert.ok(update, "Draft release update must exist");
  assert.match(update, /-f "tag_name=\$TAG"/);
  assert.match(update, /-f "target_commitish=\$SOURCE_SHA"/);
});
