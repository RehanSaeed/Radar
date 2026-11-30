import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

// Exercise only an isolated copy, never the user's installed extension or state.
const temporary = await mkdtemp(join(tmpdir(), "radar-package-"));
const installed = join(temporary, "scheduling-work");
const workspace = join(temporary, "artifacts");
let canvas, opened, hooks;
try {
  await cp(
    new URL("../.github/extensions/scheduling-work/", import.meta.url),
    installed,
    {
      recursive: true,
      filter: (path) => !path.endsWith(".test.mjs") && !path.endsWith(".d.mts"),
    },
  );
  assert.ok(!(await readdir(installed)).includes("node_modules"));
  const html = await readFile(join(installed, "web", "index.html"), "utf8");
  assert.ok(Buffer.byteLength(html) < 1_000_000, "Installer's per-file limit");
  assert.match(html, /__REQUEST_TOKEN__/);
  assert.match(html, /__ESTIMATE_MESSAGING_AVAILABLE__/);
  assert.doesNotMatch(
    html,
    /<script[^>]+src=|<link[^>]+(?:href=.*\.css|rel="modulepreload")|@microsoft\/copilot-sdk|sourceMappingURL/,
  );
  assert.doesNotMatch(html, /localhost:5173|\/@vite|\/main\.ts/);
  await mkdir(join(workspace, "scheduling-dashboards"), { recursive: true });
  const chat = {
    id: "chat",
    name: "Synthetic conversation",
    url: "ghapp://session/chat",
  };
  const { columns } =
    await import("../.github/extensions/scheduling-work/model.mjs");
  await writeFile(
    join(workspace, "scheduling-dashboards", "synthetic.json"),
    JSON.stringify({
      config: null,
      rows: [
        {
          id: 1,
          title: "Synthetic change",
          url: "https://example.test/pr/1",
          status: "Active",
          mergeStatus: "conflicts",
          head: "synthetic-revision",
          sessions: [chat],
          workItemIds: [1],
          checks: Object.fromEntries(
            columns.map(([key]) => [
              key,
              {
                color: key === "build" ? "red" : "green",
                text: key === "build" ? "1 failed" : "Verified",
                detail: "Synthetic evidence",
              },
            ]),
          ),
        },
      ],
      workItems: [
        {
          id: 1,
          title: "Synthetic work item",
          type: "Synthetic task",
          state: "Active",
          url: "https://example.test/work/1",
          originalEstimate: 4,
          completedWork: 2,
          remainingWork: 2,
        },
      ],
      errors: [],
      autoRefreshEnabled: false,
      groups: [
        {
          id: "synthetic",
          name: "Synthetic group",
          kind: "Coordinator",
          chats: [chat],
        },
      ],
    }),
  );
  const sdk = `export const createCanvas = value => value;
export class CanvasError extends Error { constructor(code, message) { super(message); this.code = code; } }
export async function joinSession(options) { globalThis.__radarPackageCanvas = options.canvases.definitions[0]; return { workspacePath: ${JSON.stringify(workspace)}, rpc: { tools: { getCurrentMetadata: async () => ({ tools: [{ name: "send_session_message" }] }) } } }; }`;
  hooks = registerHooks({
    resolve(specifier, context, next) {
      return specifier === "@microsoft/copilot-sdk/extension"
        ? {
            url: "data:text/javascript," + encodeURIComponent(sdk),
            shortCircuit: true,
          }
        : next(specifier, context);
    },
  });
  await import(pathToFileURL(join(installed, "extension.mjs")).href);
  canvas = globalThis.__radarPackageCanvas;
  assert.ok(canvas, "MJS provider registers against the SDK runtime boundary");
  opened = await canvas.open({
    instanceId: "package-test",
    input: { dashboardId: "synthetic" },
  });
  assert.match(opened.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const response = await fetch(opened.url);
  assert.match(
    response.headers.get("content-security-policy"),
    /connect-src 'self'/,
  );
  const served = await response.text();
  assert.doesNotMatch(
    served,
    /__REQUEST_TOKEN__|__ESTIMATE_MESSAGING_AVAILABLE__/,
  );
  const token = served.match(/name="dashboard-token"\s+content="([^"]+)"/)?.[1];
  assert.ok(token);
  assert.equal((await fetch(opened.url + "state")).status, 403);
  const state = await (
    await fetch(opened.url + "state", {
      headers: { "X-Dashboard-Token": token },
    })
  ).json();
  assert.equal(state.groups[0].name, "Synthetic group");
  assert.equal((await fetch(opened.url + "web/index.html")).status, 403);
  assert.equal((await fetch(opened.url + "model.mjs")).status, 403);
  assert.equal(
    (
      await fetch(opened.url + "../extension.mjs", {
        headers: { "X-Dashboard-Token": token },
      })
    ).status,
    404,
  );
  if (process.argv.includes("--browser")) {
    const { chromium, expect } = await import("@playwright/test");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(opened.url);
      await page
        .getByRole("heading", { name: "Synthetic group", exact: false })
        .waitFor();
      assert.equal(await page.locator(".chat-title").count(), 1);
      await page
        .getByRole("button", { name: "Update estimates", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /Synthetic conversation/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator("dialog")).toHaveCount(0);
      await page
        .getByRole("button", {
          name: "Ask agent to fix broken builds for PR #1",
        })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(await page.getByRole("dialog").innerText(), /not merge it/);
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Turn on auto-complete for PR #1" })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /may merge this PR automatically/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator("dialog")).toHaveCount(0);
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT,
          fullPage: true,
        });
      await page
        .getByRole("button", { name: "Collapse all", exact: true })
        .click();
      await expect(page.locator(".card-body:visible")).toHaveCount(0);
      await page
        .getByRole("button", { name: "Expand all", exact: true })
        .click();
      await expect(page.locator(".card-body:visible")).toHaveCount(1);
      await page.getByRole("searchbox").fill("no matching conversation");
      await expect(page.locator(".chat-title")).toHaveCount(0);
      await page.getByRole("searchbox").fill("");
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.locator(".chat-title")).toHaveCount(1);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        "The mobile page must not overflow horizontally; calendars scroll inside their frames",
      );
      assert.deepEqual(errors, []);
      await page.close();
    } finally {
      await browser.close();
    }
  }
  process.stdout.write(
    "Installed-folder provider and built assets verified" +
      (process.argv.includes("--browser") ? " in Chromium" : "") +
      ".\n",
  );
} finally {
  if (opened) await canvas.onClose({ instanceId: "package-test" });
  hooks?.deregister();
  delete globalThis.__radarPackageCanvas;
  // Remove only the uniquely-created synthetic package and artifacts.
  assert.ok(basename(temporary).startsWith("radar-package-"));
  await rm(temporary, { recursive: true, force: true });
}
