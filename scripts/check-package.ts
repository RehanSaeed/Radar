import assert from "node:assert/strict";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Locator } from "@playwright/test";
import { z } from "zod";

const canvasInput = z.object({
  instanceId: z.string(),
  input: z.object({ dashboardId: z.string() }),
});
const openedSchema = z.object({ title: z.string(), url: z.string() });
const canvasSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  icon: z.string(),
  open: z.custom<(input: z.infer<typeof canvasInput>) => unknown>(
    (value) => typeof value === "function",
  ),
  onClose: z.custom<(input: { instanceId: string }) => unknown>(
    (value) => typeof value === "function",
  ),
  actions: z.array(
    z.object({
      name: z.string(),
      handler: z.custom<(input: { instanceId: string }) => unknown>(
        (value) => typeof value === "function",
      ),
    }),
  ),
});
const snapshotSchema = z.object({
  groups: z.array(z.object({ name: z.string() })),
  config: z.object({ title: z.string() }).nullable(),
});

// Exercise only an isolated copy, never the user's installed extension or state.
const temporary = await mkdtemp(join(tmpdir(), "radar-package-"));
const installed = join(temporary, "radar");
const workspace = join(temporary, "artifacts");
const preview = process.argv.includes("--preview");
if (preview) {
  process.env.GH_CONFIG_DIR = join(temporary, "github");
  process.env.AZURE_CONFIG_DIR = join(temporary, "azure");
  for (const key of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
  ])
    Reflect.deleteProperty(process.env, key);
}
let canvas: z.infer<typeof canvasSchema> | undefined;
let opened: z.infer<typeof openedSchema> | undefined;
let hooks: ReturnType<typeof registerHooks> | undefined;
try {
  const version = z.string().regex(/^\d+\.\d+\.\d+$/);
  const catalog = z
    .object({
      name: z.literal("radar-marketplace"),
      owner: z.object({ name: z.string().min(1) }),
      metadata: z.object({ version }),
      plugins: z.tuple([
        z.object({
          name: z.literal("radar"),
          version,
          source: z.string(),
        }),
      ]),
    })
    .parse(
      JSON.parse(
        await readFile(
          new URL("../.github/plugin/marketplace.json", import.meta.url),
          "utf8",
        ),
      ),
    );
  const root = fileURLToPath(new URL("../", import.meta.url));
  const source = resolve(root, catalog.plugins[0].source);
  assert.equal(
    relative(root, source),
    ".github",
    "Catalog paths resolve from the repository root, not the catalog directory",
  );
  const plugin = z
    .object({
      name: z.literal("radar"),
      version,
      extensions: z.tuple([z.literal("./extensions")]),
    })
    .parse(JSON.parse(await readFile(join(source, "plugin.json"), "utf8")));
  assert.equal(plugin.version, catalog.plugins[0].version);
  assert.equal(plugin.version, catalog.metadata.version);
  await cp(join(source, plugin.extensions[0], "radar"), installed, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.mjs") && !path.endsWith(".d.mts"),
  });
  assert.ok(!(await readdir(installed)).includes("node_modules"));
  const github = z
    .object({
      readGithubActivity: z.custom<
        (
          env: Record<string, string>,
          query: (text: string) => Promise<unknown>,
        ) => unknown
      >((value) => typeof value === "function"),
    })
    .parse(
      (await import(
        pathToFileURL(join(installed, "github.mjs")).href
      )) as unknown,
    );
  const activity = z
    .object({
      sources: z.array(z.object({ organization: z.string() })),
    })
    .parse(
      await github.readGithubActivity({}, (text) =>
        Promise.resolve(
          text.includes("organization(login:")
            ? {
                org0: {
                  id: "org",
                  login: "synthetic",
                  url: "https://example.test/org",
                },
              }
            : {
                viewer: {
                  login: "synthetic",
                  url: "https://example.test/user",
                  org0: {
                    restrictedContributionsCount: 0,
                    contributionCalendar: { weeks: [] },
                  },
                },
              },
        ),
      ),
    );
  assert.equal(activity.sources[0]?.organization, "synthetic");
  const avatars = z
    .object({
      createAvatarCache: z.custom<
        (
          directory: string,
          fetchImage: (
            source: string,
            options?: RequestInit,
          ) => Promise<Response>,
        ) => (source: string) => Promise<unknown>
      >((value) => typeof value === "function"),
    })
    .parse(
      (await import(
        pathToFileURL(join(installed, "avatars.mjs")).href
      )) as unknown,
    );
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=",
    "base64",
  );
  const cache = avatars.createAvatarCache(join(temporary, "avatar-cache"), () =>
    Promise.resolve(
      new Response(image, { headers: { "content-type": "image/png" } }),
    ),
  );
  const cached = z
    .object({ content: z.string(), type: z.string() })
    .parse(await cache("https://avatars.githubusercontent.com/u/123"));
  assert.equal(cached.type, "image/png");
  assert.deepEqual(Buffer.from(cached.content, "base64"), image);
  const estimates = z
    .object({
      deliverChatRequest: z.custom<
        (
          request: {
            chat: { id: string; url: string; name: string };
            message: string;
          },
          execute: (input: {
            session_id: string | undefined;
            message: string;
            delivery_mode: "immediate";
          }) => Promise<unknown>,
        ) => unknown
      >((value) => typeof value === "function"),
    })
    .parse(
      (await import(
        pathToFileURL(join(installed, "estimates.mjs")).href
      )) as unknown,
    );
  const delivery = z.object({ status: z.string() }).parse(
    await estimates.deliverChatRequest(
      {
        chat: {
          id: "synthetic",
          url: "ghapp://session/synthetic",
          name: "Synthetic",
        },
        message: "Synthetic request",
      },
      () =>
        Promise.resolve({
          resultType: "success",
          textResultForLlm: '{"status":"accepted"}',
        }),
    ),
  );
  assert.equal(delivery.status, "submitted");
  const fixes = z
    .object({
      fixAvailable: z.custom<
        (row: { status: string; mergeStatus: string }, kind: string) => unknown
      >((value) => typeof value === "function"),
    })
    .parse(
      (await import(
        pathToFileURL(join(installed, "fixes.mjs")).href
      )) as unknown,
    );
  assert.equal(
    fixes.fixAvailable(
      { status: "Active", mergeStatus: "conflicts" },
      "conflicts",
    ),
    true,
  );
  for (const entry of await readdir(installed, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);
      assert.ok(
        (await stat(path)).size < 1_000_000,
        `Installer's per-file limit: ${path}`,
      );
    }
  }
  const html = await readFile(join(installed, "web", "index.html"), "utf8");
  assert.ok(Buffer.byteLength(html) < 1_000_000, "Installer's per-file limit");
  assert.match(html, /__REQUEST_TOKEN__/);
  assert.match(html, /__ESTIMATE_MESSAGING_AVAILABLE__/);
  assert.doesNotMatch(
    html,
    /<script[^>]+src=|<link[^>]+(?:href=.*\.css|rel="modulepreload")|@microsoft\/copilot-sdk|sourceMappingURL/,
  );
  assert.doesNotMatch(html, /localhost:5173|\/@vite|\/main\.ts/);
  await mkdir(join(workspace, "radar-dashboards"), { recursive: true });
  const chat = {
    id: "chat",
    name: "Synthetic conversation",
    url: "ghapp://session/chat",
  };
  const { columns, workItemRecord } =
    await import("../.github/extensions/radar/model.mjs");
  await writeFile(
    join(workspace, "radar-dashboards", "synthetic.json"),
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
        workItemRecord(
          {
            id: 1,
            fields: {
              "System.Title": "Synthetic work item",
              "System.WorkItemType": "Synthetic task",
              "System.State": "Active",
              "System.TeamProject": "synthetic",
              "Microsoft.VSTS.Scheduling.OriginalEstimate": 4,
              "Microsoft.VSTS.Scheduling.CompletedWork": 2,
              "Microsoft.VSTS.Scheduling.RemainingWork": 2,
            },
          },
          "synthetic",
        ),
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
const denied = async () => { throw new Error("Synthetic package: account operations are disabled."); };
export async function joinSession(options) { globalThis.__radarPackageCanvas = options.canvases.definitions[0]; return { workspacePath: ${JSON.stringify(workspace)}, rpc: { mcp: { callTool: denied }, tools: { execute: async ({name}) => { if(name === "get_sessions_status") return {sessions:[{id:"chat", activity:"idle"}]}; return denied(); }, getCurrentMetadata: async () => ({ tools: [{ name: "send_session_message" }] }) } } }; }`;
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
  canvas = canvasSchema.parse(Reflect.get(globalThis, "__radarPackageCanvas"));
  assert.ok(canvas, "MJS provider registers against the SDK runtime boundary");
  assert.equal(canvas.id, "radar");
  assert.equal(canvas.displayName, "Radar");
  assert.equal(
    z
      .object({ name: z.string() })
      .parse(
        JSON.parse(
          await readFile(join(installed, "copilot-extension.json"), "utf8"),
        ) as unknown,
      ).name,
    "radar",
  );
  assert.equal(canvas.icon, "radar.png");
  const icon = await readFile(join(installed, canvas.icon));
  assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(icon.toString("ascii", 12, 16), "IHDR");
  assert.equal(icon.readUInt32BE(16), 64);
  assert.equal(icon.readUInt32BE(20), 64);
  await canvas.open({
    instanceId: "fresh-install",
    input: { dashboardId: "fresh-install" },
  });
  try {
    const snapshotAction = canvas.actions.find(
      (action) => action.name === "get_snapshot",
    );
    assert.ok(snapshotAction);
    const fresh = z
      .object({
        config: z.null(),
        rows: z.array(z.unknown()),
        workItems: z.array(z.unknown()),
      })
      .parse(await snapshotAction.handler({ instanceId: "fresh-install" }));
    assert.equal(fresh.config, null, "A new install has no project selection");
    assert.deepEqual(fresh.rows, []);
    assert.deepEqual(fresh.workItems, []);
  } finally {
    await canvas.onClose({ instanceId: "fresh-install" });
  }
  opened = openedSchema.parse(
    await canvas.open({
      instanceId: "package-test",
      input: { dashboardId: "synthetic" },
    }),
  );
  assert.equal(opened.title, "Radar");
  assert.match(opened.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const response = await fetch(opened.url);
  assert.match(
    response.headers.get("content-security-policy") ?? "",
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
  const state = snapshotSchema.parse(
    (await (
      await fetch(opened.url + "state", {
        headers: { "X-Dashboard-Token": token },
      })
    ).json()) as unknown,
  );
  assert.equal(state.groups[0].name, "Synthetic group");
  const saved = z
    .looseObject({ config: z.unknown() })
    .parse(
      JSON.parse(
        await readFile(
          join(workspace, "radar-dashboards", "synthetic.json"),
          "utf8",
        ),
      ) as unknown,
    );
  saved.config = { title: "Synthetic portfolio", prs: [], workItemIds: [] };
  await writeFile(
    join(workspace, "radar-dashboards", "synthetic.json"),
    JSON.stringify(saved),
  );
  assert.equal(
    openedSchema.parse(
      await canvas.open({
        instanceId: "package-test",
        input: { dashboardId: "synthetic" },
      }),
    ).title,
    "Radar",
  );
  const action = canvas.actions.find((item) => item.name === "get_snapshot");
  assert.ok(action);
  const snapshot = snapshotSchema.parse(
    await action.handler({ instanceId: "package-test" }),
  );
  assert.equal(snapshot.config?.title, "Synthetic portfolio");
  assert.equal(snapshot.groups[0].name, "Synthetic group");
  assert.deepEqual(await readdir(workspace), ["radar-dashboards"]);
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
    const { chromium } = await import("@playwright/test");
    const assertCount = async (locator: Locator, count: number) => {
      await locator.waitFor({
        state: count === 0 ? "detached" : "visible",
        timeout: 5000,
      });
      assert.equal(await locator.count(), count);
    };
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(opened.url);
      assert.equal(await page.title(), "GitHub Copilot Radar");
      await page
        .getByRole("navigation", { name: "Page navigation" })
        .getByRole("link", { name: "Radar", exact: true })
        .waitFor();
      assert.deepEqual(
        await page.evaluate(
          async (source) => {
            const image = new Image();
            image.src = source;
            await image.decode();
            return [image.naturalWidth, image.naturalHeight];
          },
          "data:image/png;base64," + icon.toString("base64"),
        ),
        [64, 64],
      );
      await page
        .getByRole("heading", { name: "Synthetic group", exact: false })
        .waitFor();
      assert.equal(await page.locator(".chat-card__title").count(), 1);
      await page
        .getByRole("button", { name: "Update estimates", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /Synthetic conversation/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await assertCount(page.locator("dialog"), 0);
      const work = page.locator(".work-mosaic .work-link");
      await work.focus();
      const evidence = page.getByRole("dialog", {
        name: "Synthetic work item",
        exact: true,
      });
      await evidence.waitFor();
      await page.clock.install();
      await evidence
        .getByRole("link", { name: "Open evidence source" })
        .focus();
      await page.clock.runFor(250);
      assert.equal(
        await evidence.isVisible(),
        true,
        "Evidence persists while its source link has focus",
      );
      await page.keyboard.press("Escape");
      await assertCount(page.locator("#workTooltip"), 0);
      assert.equal(
        await work.evaluate((element) => element === document.activeElement),
        true,
        "Escape returns focus without reopening evidence",
      );
      await page.clock.resume();
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const colors = await page.locator("body").evaluate((element) => {
          const style = getComputedStyle(element);
          return { background: style.backgroundColor, color: style.color };
        });
        assert.equal(
          colors.background,
          colorScheme === "dark" ? "rgb(13, 17, 23)" : "rgb(255, 255, 255)",
        );
        assert.notEqual(colors.color, colors.background);
      }
      await page.emulateMedia({
        colorScheme: "light",
        forcedColors: "active",
        reducedMotion: "reduce",
      });
      assert.equal(await work.isVisible(), true);
      await page.emulateMedia({
        forcedColors: "none",
        reducedMotion: "no-preference",
      });
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await page
        .getByRole("button", {
          name: "Ask agent to fix broken builds for PR #1",
        })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(await page.getByRole("dialog").innerText(), /not merge it/);
      await page.keyboard.press("Escape");
      await assertCount(page.locator("dialog"), 0);
      await page
        .getByRole("button", { name: "Turn on auto-complete for PR #1" })
        .click();
      await page.getByRole("dialog").waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /may merge this PR automatically/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await assertCount(page.locator("dialog"), 0);
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT,
          fullPage: true,
        });
      await page
        .getByRole("button", { name: "Collapse all", exact: true })
        .click();
      await assertCount(page.locator(".chat-card__body:visible"), 0);
      await page
        .getByRole("button", { name: "Expand all", exact: true })
        .click();
      await assertCount(page.locator(".chat-card__body:visible"), 1);
      await page.getByRole("searchbox").fill("no matching conversation");
      await assertCount(page.locator(".chat-card__title"), 0);
      await page.getByRole("searchbox").fill("");
      await page.getByRole("checkbox", { name: "Synthetic group" }).uncheck();
      await assertCount(page.locator(".chat-card__title"), 0);
      await page
        .getByRole("button", { name: "All groups", exact: true })
        .click();
      await assertCount(page.locator(".chat-card__title"), 1);
      await page.setViewportSize({ width: 390, height: 844 });
      await assertCount(page.locator(".chat-card__title"), 1);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        "The mobile page must not overflow horizontally; calendars scroll inside their frames",
      );
      await page.setViewportSize({ width: 640, height: 450 });
      await page.evaluate(() => {
        document.documentElement.style.zoom = "200%";
      });
      if (
        await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        )
      ) {
        process.stdout.write(
          JSON.stringify(
            await page.locator("body").evaluate((element) => ({
              scrollWidth: document.documentElement.scrollWidth,
              viewport: window.innerWidth,
              overflowing: [...element.querySelectorAll("*")]
                .filter(
                  (node) =>
                    node.getBoundingClientRect().right > window.innerWidth,
                )
                .map((node) => ({
                  tag: node.tagName,
                  class: node.getAttribute("class"),
                  width: node.getBoundingClientRect().width,
                }))
                .slice(0, 20),
            })),
            null,
            2,
          ) + "\n",
        );
        if (process.env.RADAR_SCREENSHOT)
          await page.screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(".png", "-zoom.png"),
            fullPage: true,
          });
      }
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        "200% zoom must reflow without horizontal page overflow",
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
  if (preview) {
    process.stdout.write(
      `Synthetic compiled-provider preview: ${opened.url}\nAccount operations are disabled. Press Ctrl+C to stop.\n`,
    );
    await new Promise<void>((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} finally {
  if (opened && canvas) await canvas.onClose({ instanceId: "package-test" });
  hooks?.deregister();
  Reflect.deleteProperty(globalThis, "__radarPackageCanvas");
  // Remove only the uniquely-created synthetic package and artifacts.
  assert.ok(basename(temporary).startsWith("radar-package-"));
  await rm(temporary, { recursive: true, force: true });
}
