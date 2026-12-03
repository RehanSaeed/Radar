import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "vitest";
import { z } from "zod";

test("browser validation retains the complete archived-package checker", async () => {
  const { scripts } = z
    .object({
      scripts: z.object({
        "check:package": z.string(),
        "test:browser": z.string(),
      }),
    })
    .parse(
      JSON.parse(
        await readFile(new URL("../package.json", import.meta.url), "utf8"),
      ),
    );
  assert.equal(
    scripts["test:browser"],
    `${scripts["check:package"]} --browser`,
  );
  for (const name of ["tests.yml", "release.yml"]) {
    const workflow = await readFile(
      new URL(`../.github/workflows/${name}`, import.meta.url),
      "utf8",
    );
    assert.match(
      workflow,
      /- run: npm run test:browser\r?\n {8}env:\r?\n {10}RADAR_PACKAGE_ROOT: \$\{\{ runner.temp \}\}\/radar-extracted/,
      `${name} must run the full package and browser checks on the extracted archive`,
    );
  }
});

test("CI preserves validation for every push, PR and manual dispatch", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/tests.yml", import.meta.url),
    "utf8",
  );
  assert.match(
    workflow,
    /^on:\r?\n {2}push:\r?\n {2}pull_request:\r?\n {2}workflow_dispatch:\r?\n\r?\nconcurrency:/m,
    "Pushes, PRs and manual runs must all remain unfiltered",
  );
  assert.match(
    workflow,
    / {2}test:\r?\n {4}if: always\(\)\r?\n {4}needs: \[clean-install, quality, package\]/,
    "The stable test check must require every validation job even on failure",
  );
  assert.ok(workflow.includes('test "$CLEAN_INSTALL_RESULT" = success'));
  assert.ok(workflow.includes('test "$QUALITY_RESULT" = success'));
  assert.ok(workflow.includes('test "$PACKAGE_RESULT" = success'));
});

test("CI verifies dependency availability without a restored npm cache", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/tests.yml", import.meta.url),
    "utf8",
  );
  const cleanInstall = workflow
    .split("  clean-install:")[1]
    ?.split("  quality:")[0];
  assert.ok(cleanInstall, "A dedicated clean-install job must exist");
  assert.ok(cleanInstall.includes("actions/setup-node@v4"));
  assert.ok(
    cleanInstall.includes(
      'npm ci --cache "$RUNNER_TEMP/radar-npm-clean-cache" --prefer-online',
    ),
    "The install must download and integrity-check the locked artifacts",
  );
  assert.doesNotMatch(
    cleanInstall,
    /cache: npm|actions\/cache|--prefer-offline/,
  );
});

test("distribution and releases still depend on successful main push validation", async () => {
  const [distribution, release, tests] = await Promise.all(
    ["distribution.yml", "release.yml", "tests.yml"].map((name) =>
      readFile(
        new URL(`../.github/workflows/${name}`, import.meta.url),
        "utf8",
      ),
    ),
  );
  assert.ok(distribution);
  assert.ok(release);
  assert.ok(tests);
  assert.match(
    distribution,
    /workflow_run:\s+workflows: \[Tests\]\s+types: \[completed\]\s+branches: \[main\]/,
  );
  assert.ok(
    distribution.includes(
      "if: github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push'",
    ),
    "PR and manual runs must not publish privileged distributions",
  );
  assert.ok(
    distribution.includes(
      '--name tested-radar-distribution --dir "$RUNNER_TEMP/archive"',
    ),
  );
  assert.ok(tests.includes("name: tested-radar-distribution"));
  assert.ok(
    release.includes(
      "actions/workflows/tests.yml/runs?event=push&head_sha=$sha&per_page=100",
    ),
  );
  assert.ok(
    release.includes(
      'select(.head_branch == "main" and .conclusion == "success")',
    ),
  );
});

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
