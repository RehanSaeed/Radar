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
    delete process.env[key];
}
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
  const { columns, workItemRecord } =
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
          scope: {
            provider: "ado",
            organization: "synthetic",
            project: "synthetic",
            repository: "repo",
          },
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
  const mergedPrs = [0, 1, 150, 300].map((daysAgo, index) => ({
    pullRequestId: index + 10,
    title: [
      "Add repository filters",
      "Correct UTC calendar alignment",
      "Retain merge-date history",
      "Add keyboard support",
    ][index],
    status: "completed",
    closedDate: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    createdBy: { id: index % 2 ? "synthetic-other" : "synthetic-mine" },
  }));
  const sdk = `export const createCanvas = value => value;
export class CanvasError extends Error { constructor(code, message) { super(message); this.code = code; } }
const denied = async () => { throw new Error("Synthetic package: account operations are disabled."); };
const prs = ${JSON.stringify(mergedPrs)};
const readFixture = async ({toolName, arguments: args}) => {
  if (toolName === "core_list_projects") return {content:[{type:"text",text:JSON.stringify(args.skip ? [] : [{name:"synthetic"}])}]};
  if (toolName === "repo_repository" && args.action === "list" && args.project === "synthetic") {
    const records = ["repo","repo-two"].filter(name => name.includes(args.repoNameFilter || "")).map(name => ({name,webUrl:"https://dev.azure.com/synthetic/synthetic/_git/" + name}));
    return {content:[{type:"text",text:JSON.stringify(records.slice(args.skip, args.skip + args.top))}]};
  }
  if (toolName !== "repo_pull_request" || args.action !== "list" || args.orgName !== "synthetic" || args.project !== "synthetic" || !["repo", "repo-two"].includes(args.repositoryId)) return denied();
  globalThis.__radarPackageReads = (globalThis.__radarPackageReads || 0) + 1;
  const records = args.repositoryId === "repo-two" ? prs.slice(0, 1) : prs;
  return {content:[{type:"text",text:JSON.stringify(records.filter(pr => !args.createdByMe || pr.createdBy.id === "synthetic-mine").slice(args.skip, args.skip + args.top))}]};
};
export async function joinSession(options) { globalThis.__radarPackageCanvas = options.canvases.definitions[0]; return { workspacePath: ${JSON.stringify(workspace)}, rpc: { mcp: { callTool: readFixture }, tools: { execute: async ({name}) => { if(name === "get_sessions_status") return {sessions:[{id:"chat", activity:"idle"}]}; return denied(); }, getCurrentMetadata: async () => ({ tools: [{ name: "send_session_message" }] }) } } }; }`;
  const githubFixture = `
export const execFile = () => { throw new Error("Synthetic package: account operations are disabled."); };
execFile[Symbol.for("nodejs.util.promisify.custom")] = async (command, args) => {
  if (command !== "gh" || args[0] !== "api") throw new Error("Synthetic package: account operations are disabled.");
  const endpoint = args[1];
  const names = ["synthetic/radar", "synthetic/flight"];
  let value;
  if (endpoint.startsWith("user/repos?")) value = endpoint.endsWith("page=1") ? names.map(full_name => ({full_name})) : [];
  else if (endpoint === "user") value = {login:"synthetic-mine"};
  else if (names.some(name => endpoint.startsWith("repos/" + name + "/pulls?"))) value = ${JSON.stringify(mergedPrs)}.map(pr => ({number:pr.pullRequestId,title:pr.title,updated_at:pr.closedDate,merged_at:pr.closedDate,user:{login:pr.createdBy.id}}));
  else throw new Error("Synthetic package: account operations are disabled.");
  return {stdout:JSON.stringify(value),stderr:""};
};`;
  hooks = registerHooks({
    resolve(specifier, context, next) {
      if (
        specifier === "node:child_process" &&
        context.parentURL ===
          pathToFileURL(join(installed, "pr-activity.mjs")).href
      )
        return {
          url: "data:text/javascript," + encodeURIComponent(githubFixture),
          shortCircuit: true,
        };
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
  const readMerged = async (input, authenticated = true) =>
    fetch(opened.url + "pr-activity", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authenticated ? { "X-Dashboard-Token": token } : {}),
      },
      body: JSON.stringify(input),
    });
  assert.equal(
    (
      await fetch(opened.url + "repositories", {
        method: "POST",
        body: JSON.stringify({ provider: "github", query: "" }),
      })
    ).status,
    403,
  );
  for (const provider of ["github", "ado"]) {
    const discovered = await fetch(opened.url + "repositories", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dashboard-Token": token,
      },
      body: JSON.stringify({ provider, query: "" }),
    });
    assert.equal(discovered.status, 200);
    const result = await discovered.json();
    assert.equal(result.repositories.length, 2);
    assert.ok(result.repositories.every((repo) => repo.provider === provider));
  }
  const mergedInput = {
    repository: "https://dev.azure.com/synthetic/synthetic/_git/repo",
    audience: "mine",
    months: 3,
  };
  assert.equal((await readMerged(mergedInput, false)).status, 403);
  assert.equal(
    (
      await readMerged({
        ...mergedInput,
        repository: "https://example.test/repo",
      })
    ).status,
    500,
  );
  const mergedResponse = await readMerged(mergedInput);
  assert.equal(mergedResponse.status, 200);
  const merged = await mergedResponse.json();
  assert.equal(merged.prs.length, 1);
  assert.equal(merged.audience, "mine");
  const reads = globalThis.__radarPackageReads;
  await readMerged(mergedInput);
  assert.equal(
    globalThis.__radarPackageReads,
    reads,
    "Identical filters reuse the bounded cache",
  );
  const allMerged = await (
    await readMerged({ ...mergedInput, audience: "all", months: 12 })
  ).json();
  assert.equal(
    allMerged.prs.length,
    4,
    "Author and interval filters must not share cached results",
  );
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
    const assertCount = async (locator, count) => {
      await locator.waitFor({
        state: count === 0 ? "detached" : "visible",
        timeout: 5000,
      });
      assert.equal(await locator.count(), count);
    };
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(opened.url);
      await page
        .getByRole("heading", { name: "Synthetic group", exact: false })
        .waitFor();
      assert.equal(await page.locator(".chat-card__title").count(), 1);
      assert.equal(
        await page.locator(".radar__header + .merged-activity").count(),
        1,
        "Merged PR activity sits directly below the title header",
      );
      const picker = page.getByRole("dialog", {
        name: "Choose repository",
        exact: true,
      });
      const pickerTrigger = page.getByRole("button", {
        name: /^(Repository: |Choose repository$)/,
      });
      const openPicker = async () => {
        if (!(await picker.isVisible())) await pickerTrigger.click();
        await picker.waitFor();
      };
      const assertPickerFits = async (width, height, context) => {
        await openPicker();
        const bounds = await picker.boundingBox();
        assert.ok(
          bounds &&
            bounds.x >= 0 &&
            bounds.y >= 0 &&
            bounds.x + bounds.width <= width &&
            bounds.y + bounds.height <= height,
          `Repository popover fits the ${width}x${height} viewport ${context}: ${JSON.stringify(bounds)}`,
        );
        await page.keyboard.press("Escape");
        await picker.waitFor({ state: "hidden" });
      };
      const chooseRepository = async (name) => {
        await openPicker();
        await picker.getByRole("radio", { name, exact: true }).focus();
        await page.keyboard.press("Space");
        await picker.waitFor({ state: "hidden" });
        await page
          .getByRole("button", { name: "Repository: " + name, exact: true })
          .waitFor();
        assert.equal(
          await pickerTrigger.evaluate(
            (element) => element === document.activeElement,
          ),
          true,
          "Repository selection restores trigger focus",
        );
      };
      assert.equal(
        await picker.isVisible(),
        false,
        "Repository options are hidden until requested",
      );
      const toolbar = await page
        .locator(".merged-activity__toolbar")
        .boundingBox();
      assert.ok(
        toolbar && toolbar.height <= 34,
        "Desktop filters fit in a compact, single-row toolbar",
      );
      await openPicker();
      assert.equal(
        await page
          .getByRole("searchbox", { name: "Find a repository", exact: true })
          .evaluate((element) => element === document.activeElement),
        true,
      );
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "hidden" });
      assert.equal(
        await pickerTrigger.evaluate(
          (element) => element === document.activeElement,
        ),
        true,
        "Escape restores focus to the repository trigger",
      );
      await openPicker();
      await page
        .getByRole("heading", { name: "Merged pull requests", exact: true })
        .click();
      await picker.waitFor({ state: "hidden" });
      await openPicker();
      await page
        .getByRole("button", {
          name: "Search available repositories",
          exact: true,
        })
        .click();
      await page
        .getByRole("radio", { name: "GitHub synthetic/radar", exact: true })
        .waitFor();
      await page
        .getByRole("radio", {
          name: "Azure DevOps synthetic/synthetic/repo-two",
          exact: true,
        })
        .waitFor();
      assert.equal(await page.getByRole("radio").count(), 4);
      await page
        .getByRole("button", {
          name: "Load more Azure DevOps repositories",
          exact: true,
        })
        .click();
      await picker
        .getByRole("button", {
          name: "Load more Azure DevOps repositories",
          exact: true,
        })
        .waitFor({ state: "hidden" });
      await page
        .getByRole("searchbox", { name: "Find a repository", exact: true })
        .fill("repo-two");
      await page
        .getByRole("searchbox", { name: "Find a repository", exact: true })
        .press("Enter");
      await picker
        .getByRole("button", {
          name: "Search available repositories",
          exact: true,
        })
        .waitFor();
      await page
        .getByRole("radio", {
          name: "Azure DevOps synthetic/synthetic/repo-two",
          exact: true,
        })
        .waitFor();
      assert.equal(await page.getByRole("radio").count(), 1);
      await page
        .getByRole("searchbox", { name: "Find a repository", exact: true })
        .fill("");
      await page
        .getByRole("button", {
          name: "Search available repositories",
          exact: true,
        })
        .click();
      await picker
        .getByRole("button", {
          name: "Search available repositories",
          exact: true,
        })
        .waitFor();
      if (process.env.RADAR_PICKER_SCREENSHOT)
        await picker.screenshot({ path: process.env.RADAR_PICKER_SCREENSHOT });
      await chooseRepository("GitHub synthetic/radar");
      // Selecting the current option must also dismiss the popover.
      await chooseRepository("GitHub synthetic/radar");
      await page
        .getByRole("button", { name: "Load activity", exact: true })
        .click();
      await page.getByText("1 merged PR", { exact: true }).waitFor();
      await chooseRepository("Azure DevOps synthetic/synthetic/repo");
      await page
        .getByRole("button", { name: "Load activity", exact: true })
        .click();
      await page.getByText("1 merged PR", { exact: true }).waitFor();
      await page.getByLabel("Whose PRs").selectOption("all");
      await page.getByLabel("Time interval").selectOption("12");
      assert.equal(
        await page.locator(".merged-activity .activity-calendar").count(),
        0,
        "Changed filters hide prior results",
      );
      await page
        .getByRole("button", { name: "Load activity", exact: true })
        .click();
      await page.getByText("4 merged PRs", { exact: false }).waitFor();
      await page
        .locator(".merged-activity .activity-calendar__day")
        .first()
        .focus();
      await page.keyboard.press("Enter");
      await page
        .getByRole("button", { name: "Show latest merged", exact: true })
        .click();
      if (process.env.RADAR_ACTIVITY_SCREENSHOT) {
        await page.setViewportSize({ width: 1280, height: 1200 });
        await page
          .getByRole("region", { name: "Merged pull requests", exact: true })
          .screenshot({ path: process.env.RADAR_ACTIVITY_SCREENSHOT });
        await page.setViewportSize({ width: 1280, height: 720 });
      }
      await chooseRepository("Azure DevOps synthetic/synthetic/repo-two");
      await page
        .getByRole("button", { name: "Load activity", exact: true })
        .click();
      await page.getByText("1 merged PR", { exact: true }).waitFor();
      await chooseRepository("Azure DevOps synthetic/synthetic/repo");
      await page
        .getByRole("button", { name: "Load activity", exact: true })
        .click();
      await page.getByText("4 merged PRs", { exact: false }).waitFor();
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
      for (const colorScheme of ["light", "dark"]) {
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
        await openPicker();
        assert.equal(
          await picker.evaluate(
            (element) => getComputedStyle(element).backgroundColor,
          ),
          colors.background,
        );
        if (colorScheme === "dark" && process.env.RADAR_PICKER_SCREENSHOT)
          await picker.screenshot({
            path: process.env.RADAR_PICKER_SCREENSHOT.replace(
              ".png",
              "-dark.png",
            ),
          });
        await page.keyboard.press("Escape");
        await picker.waitFor({ state: "hidden" });
      }
      await page.emulateMedia({
        colorScheme: "light",
        forcedColors: "active",
        reducedMotion: "reduce",
      });
      assert.equal(await work.isVisible(), true);
      await assertPickerFits(1280, 720, "in forced colors with reduced motion");
      await page.emulateMedia({
        forcedColors: "none",
        reducedMotion: "no-preference",
      });
      await page.evaluate(() => {
        window.scrollTo(0, 0);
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
      if (process.env.RADAR_SCREENSHOT) {
        await page.evaluate(() => {
          window.scrollTo(0, 0);
        });
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT,
          fullPage: true,
        });
      }
      await page
        .getByRole("button", { name: "Collapse all", exact: true })
        .click();
      await assertCount(page.locator(".chat-card__body:visible"), 0);
      await page
        .getByRole("button", { name: "Expand all", exact: true })
        .click();
      await assertCount(page.locator(".chat-card__body:visible"), 1);
      await page
        .getByRole("searchbox", {
          name: "Filter chats and work items",
          exact: true,
        })
        .fill("no matching conversation");
      await assertCount(page.locator(".chat-card__title"), 0);
      await page
        .getByRole("searchbox", {
          name: "Filter chats and work items",
          exact: true,
        })
        .fill("");
      await page.setViewportSize({ width: 390, height: 844 });
      await assertCount(page.locator(".chat-card__title"), 1);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        "The mobile page must not overflow horizontally; calendars scroll inside their frames",
      );
      await assertPickerFits(390, 844, "on mobile");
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
      await assertPickerFits(640, 450, "at 200% zoom on a small viewport");
      // Exercise the reported partial-month boundary regardless of today's date.
      await page.route("**/pr-activity", async (route) => {
        const response = await route.fetch();
        const data = await response.json();
        const starts = { 3: "2026-08-30", 6: "2026-05-30", 12: "2025-11-30" };
        const input = route.request().postDataJSON();
        const end = "2026-11-30";
        const shift = Date.parse(end) - Date.parse(data.end);
        await route.fulfill({
          response,
          json: {
            ...data,
            start: starts[input.months],
            end,
            prs: data.prs.map((pr) => ({
              ...pr,
              mergedAt: new Date(Date.parse(pr.mergedAt) + shift).toISOString(),
            })),
          },
        });
      });
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.getByLabel("Whose PRs", { exact: true }).selectOption("mine");
      for (const interval of ["3", "6", "12"]) {
        await page.evaluate(() => {
          document.documentElement.style.zoom = "100%";
        });
        await page
          .getByLabel("Time interval", { exact: true })
          .selectOption(interval);
        await page
          .getByRole("button", { name: "Load activity", exact: true })
          .click();
        await page.locator(".merged-activity .activity-calendar").waitFor();
        for (const zoom of ["100%", "200%"]) {
          await page.evaluate((value) => {
            document.documentElement.style.zoom = value;
          }, zoom);
          const labels = await page
            .locator(".activity-calendar__calendar-months span")
            .evaluateAll((nodes) =>
              nodes
                .filter((node) => node.textContent)
                .map((node) => {
                  const range = document.createRange();
                  range.selectNodeContents(node);
                  const bounds = range.getBoundingClientRect();
                  return {
                    month: node.textContent,
                    left: bounds.left,
                    right: bounds.right,
                  };
                }),
            );
          for (let index = 1; index < labels.length; index++)
            assert.ok(
              labels[index].left >= labels[index - 1].right + 4,
              `${interval} months at ${zoom}: ${labels[index - 1].month} and ${labels[index].month} must not overlap`,
            );
          await assertPickerFits(1280, 1000, `at ${zoom}`);
          if (
            interval === "3" &&
            zoom === "100%" &&
            process.env.RADAR_CALENDAR_SCREENSHOT
          ) {
            await page
              .getByRole("heading", {
                name: "Merged pull requests",
                exact: true,
              })
              .click();
            await page
              .getByRole("region", {
                name: "Merged pull requests",
                exact: true,
              })
              .screenshot({ path: process.env.RADAR_CALENDAR_SCREENSHOT });
          }
        }
      }
      await page.unroute("**/pr-activity");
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
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  }
} finally {
  if (opened) await canvas.onClose({ instanceId: "package-test" });
  hooks?.deregister();
  delete globalThis.__radarPackageCanvas;
  delete globalThis.__radarPackageReads;
  // Remove only the uniquely-created synthetic package and artifacts.
  assert.ok(basename(temporary).startsWith("radar-package-"));
  await rm(temporary, { recursive: true, force: true });
}
