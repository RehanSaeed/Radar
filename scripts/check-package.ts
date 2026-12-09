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

type SyntheticMock = {
  calls: number;
  throttle: boolean;
  draft?: boolean;
  merged?: boolean;
};

declare global {
  var __radarPackageCanvas: unknown;
  var __radarGithubMock: SyntheticMock;
  var __radarAdoMock: SyntheticMock;
  var __radarFeedbackMock: { head: string; sent: number };
}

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
      handler: z.custom<(input?: unknown) => Promise<unknown>>(
        (value) => typeof value === "function",
      ),
    }),
  ),
});
const snapshotSchema = z.object({
  groups: z.array(z.object({ name: z.string() })),
  config: z.object({ title: z.string() }).nullable(),
});
const providerResultSchema = z.object({
  errors: z.array(z.string()),
  rows: z.array(
    z.object({
      title: z.string(),
      url: z.string().optional(),
      sessions: z
        .array(
          z.object({
            id: z.string().nullable().optional(),
            url: z.string().nullable().optional(),
          }),
        )
        .optional(),
      stale: z.boolean().optional(),
      scope: z.object({ account: z.string().optional() }).optional(),
      observedAt: z.string().optional(),
    }),
  ),
  groups: z
    .array(
      z.object({
        name: z.string(),
        url: z.string().nullish(),
        chats: z.array(z.unknown()),
      }),
    )
    .optional(),
  nextRefreshAt: z.number().optional(),
});
const providerSnapshotSchema = providerResultSchema.extend({
  groups: z.array(
    z.object({
      id: z.string(),
      chats: z.array(
        z.object({
          id: z.string().nullable().optional(),
          url: z.string().nullable().optional(),
        }),
      ),
    }),
  ),
  config: z.object({ title: z.string() }).nullable().optional(),
});
const dependenciesSchema = z.object({
  azureDevops: z.object({
    serverName: z.string(),
    readTools: z.array(z.string()),
  }),
  github: z.object({
    serverName: z.string(),
    readTools: z.array(z.string()),
  }),
  diagnostics: z.array(
    z.object({
      serverName: z.string(),
      authentication: z.literal("unverified"),
      errors: z.array(z.string()),
    }),
  ),
});

// Exercise only an isolated copy, never the user's installed extension or state.
const temporary = await mkdtemp(join(tmpdir(), "radar-package-"));
const installed = join(temporary, "radar");
const workspace = join(temporary, "artifacts");
const preview = process.argv.includes("--preview");
if (preview) {
  process.env.RADAR_SYNTHETIC_PREVIEW = "true";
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
let fresh: z.infer<typeof openedSchema> | undefined;
let githubPanel: z.infer<typeof openedSchema> | undefined;
let avatarPanel: z.infer<typeof openedSchema> | undefined;
let hooks: ReturnType<typeof registerHooks> | undefined;
try {
  const root =
    process.env.RADAR_PACKAGE_ROOT ??
    fileURLToPath(new URL("../dist/radar/", import.meta.url));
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
          join(root, ".github", "plugin", "marketplace.json"),
          "utf8",
        ),
      ),
    );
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
      sources: z.array(z.object({ login: z.string() })),
    })
    .parse(
      await github.readGithubActivity({}, (text) =>
        Promise.resolve(
          text.includes("contributionsCollection")
            ? {
                viewer: {
                  login: "synthetic",
                  url: "https://example.test/user",
                  contributionsCollection: {
                    restrictedContributionsCount: 0,
                    contributionCalendar: { weeks: [] },
                  },
                },
              }
            : {},
        ),
      ),
    );
  assert.equal(activity.sources[0]?.login, "synthetic");
  const avatars = z
    .object({
      readAvatarThreads: z.custom<
        typeof import("../provider/avatars.mjs").readAvatarThreads
      >((value) => typeof value === "function"),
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
  assert.match(html, /__GITHUB_REVIEW_AVAILABLE__/);
  assert.match(html, /__SYNTHETIC_PREVIEW__/);
  assert.doesNotMatch(
    html,
    /<script[^>]+src=|<link[^>]+(?:href=.*\.css|rel="modulepreload")|@microsoft\/copilot-sdk|sourceMappingURL/,
  );
  assert.doesNotMatch(html, /localhost:5173|\/@vite|\/main\.ts/);
  if (preview) {
    const previewHtml = html.replace(
      /(<body(?:\s[^>]*)?>)/i,
      '$1<style>.radar-synthetic-preview{margin:0;padding:.75rem 1rem;border-block-end:2px solid #9a6700;background:#fff3cd;color:#24292f;text-align:center;font:600 .875rem/1.4 "Segoe UI",sans-serif}@media(forced-colors:active){.radar-synthetic-preview{border-block-end-color:CanvasText;background:Canvas;color:Canvas}}</style><aside class="radar-synthetic-preview" role="note">Synthetic preview: Radar data and provider actions are simulated. Microsoft sign-in contacts Microsoft; do not approve any admin-consent request. No synthetic dashboard data is sent.</aside>',
    );
    if (previewHtml === html)
      throw new Error("Unable to add the synthetic preview notice.");
    await writeFile(join(installed, "web", "index.html"), previewHtml);
  }
  await mkdir(join(workspace, "radar-dashboards"), { recursive: true });
  const chat = {
    id: "chat",
    name: "Synthetic conversation",
    url: "ghapp://session/chat",
  };
  const githubChat = {
    id: "github-chat",
    name: "Synthetic GitHub conversation",
    url: "ghapp://session/github-chat",
  };
  const recreatedChat = {
    id: "recreated-chat",
    name: chat.name,
    url: "ghapp://session/recreated-chat",
  };
  const { columns, workItemRecord, commentAuthors } = z
    .object({
      columns: z.array(z.tuple([z.string(), z.string()])),
      workItemRecord: z.custom<
        typeof import("../provider/model.mjs").workItemRecord
      >((value) => typeof value === "function"),
      commentAuthors: z.custom<
        typeof import("../provider/model.mjs").commentAuthors
      >((value) => typeof value === "function"),
    })
    .parse(await import(pathToFileURL(join(installed, "model.mjs")).href));
  const azureAvatarSource =
    "https://dev.azure.com/synthetic/_apis/GraphProfile/MemberAvatars/synthetic";
  const syntheticAuthor = {
    id: "synthetic-author",
    displayName: "Synthetic reviewer",
    _links: { avatar: { href: azureAvatarSource } },
  };
  const syntheticThreadSource =
    "https://dev.azure.com/synthetic/project/_apis/git/repositories/repo/pullRequests/1/threads?api-version=7.1";
  const syntheticThreadMetadata = await avatars.readAvatarThreads(
    syntheticThreadSource,
    (source) => {
      if (source === syntheticThreadSource)
        return Promise.resolve(
          new Response(new Uint8Array(2097153), {
            headers: { "content-type": "application/json" },
          }),
        );
      assert.equal(
        source,
        syntheticThreadSource.replace("/threads?", "/threads/1/comments/1?"),
      );
      return Promise.resolve(Response.json({ id: 1, author: syntheticAuthor }));
    },
    [{ threadId: "1", commentId: "1" }],
  );
  const previewReviewers = [
    {
      name: "Optional reviewer",
      required: false,
      color: "amber",
      verdict: "Pending",
    },
    {
      name: "Required reviewer",
      required: true,
      color: "green",
      verdict: "Approved",
    },
    {
      name: "Another optional reviewer",
      required: false,
      color: "green",
      verdict: "Approved",
    },
  ];
  const previewWorkingDates = (() => {
    const date = new Date();
    date.setDate(date.getDate() - 21);
    const dates: string[] = [];
    const format = new Intl.DateTimeFormat("sv-SE");
    const today = format.format(new Date());
    while (dates.filter((day) => day >= today).length < 3) {
      if (date.getDay() !== 0 && date.getDay() !== 6)
        dates.push(format.format(date));
      date.setDate(date.getDate() + 1);
    }
    return dates.slice(-14);
  })();
  const syntheticSnapshot = {
    sprints: [
      {
        key: "synthetic-sprint",
        name: "Synthetic sprint",
        team: "Synthetic team",
        finish: previewWorkingDates.at(-1),
        workingDates: previewWorkingDates,
        capacity: {
          person: {
            name: "Synthetic contributor",
            avatarUrl: azureAvatarSource,
          },
          assigned: 36.5,
          total: 20,
        },
      },
    ],
    config: {
      title: "Synthetic feedback preview",
      provider: "azure-devops",
      organization: "feedback",
      project: "project",
      repository: "repo",
      prs: [{ id: 1, sessions: [chat] }],
      workItemIds: [],
    },
    columns,
    rows: [
      {
        id: 1,
        title: "Synthetic change",
        url: "https://dev.azure.com/feedback/project/_git/repo/pullrequest/1",
        status: "Active",
        mergeStatus: preview ? "succeeded" : "conflicts",
        head: "a".repeat(40),
        scope: {
          provider: "azure-devops",
          organization: "feedback",
          project: "project",
          repository: "repo",
        },
        sessions: [chat, recreatedChat],
        workItemIds: preview ? [1, 2, 3] : [1],
        commentAuthors: commentAuthors(
          {},
          [
            {
              id: 1,
              status: "Active",
              comments: [1, 2].map((id) => ({
                id,
                author: {
                  displayName: syntheticAuthor.displayName,
                  uniqueName: "synthetic-author",
                },
                content: "Synthetic finding",
              })),
            },
          ],
          syntheticThreadMetadata,
        ),
        evidence: { threads: { active: 1, other: 0 } },
        checks: Object.fromEntries(
          columns.map(([key]) => [
            key,
            {
              color:
                key === "comments"
                  ? "red"
                  : preview
                    ? "green"
                    : key === "build" || key === "comments"
                      ? "red"
                      : "green",
              text:
                key === "comments"
                  ? "2 active comments"
                  : preview
                    ? "Verified"
                    : key === "build"
                      ? "1 failed"
                      : key === "comments"
                        ? "2 active comments"
                        : "Verified",
              detail: "Synthetic evidence",
              ...(preview && key === "build"
                ? {
                    url: "https://github.com/synthetic/repo/actions/runs/10/job/2",
                  }
                : {}),
            },
          ]),
        ),
      },
      ...(preview
        ? [
            {
              id: 42,
              title: "Synthetic GitHub PR",
              url: "https://github.com/synthetic/repo/pull/42",
              status: "Active",
              mergeStatus: "Succeeded",
              head: "a".repeat(40),
              scope: {
                provider: "github",
                account: "selected",
                organization: "synthetic",
                project: "repo",
                repository: "repo",
              },
              sessions: [githubChat],
              workItemIds: [17],
              evidence: { reviewers: [], reviewRequestsKnown: true },
              checks: Object.fromEntries(
                columns.map(([key]) => [
                  key,
                  {
                    color:
                      key === "requested"
                        ? "amber"
                        : key === "reviewers"
                          ? "green"
                          : "gray",
                    text:
                      key === "requested"
                        ? "No user requests"
                        : key === "reviewers"
                          ? "Verified"
                          : "Synthetic preview evidence",
                    detail: "Synthetic GitHub review preview",
                  },
                ]),
              ),
            },
            {
              id: 2,
              title: "Synthetic draft for review",
              url: "https://dev.azure.com/synthetic/project/_git/repo/pullrequest/2",
              status: "Draft",
              head: "a".repeat(40),
              scope: {
                provider: "azure-devops",
                organization: "synthetic",
                project: "project",
                repository: "repo",
              },
              sessions: [chat],
              workItemIds: [],
              reviewers: previewReviewers,
              evidence: { reviewers: previewReviewers },
              checks: Object.fromEntries(
                columns.map(([key]) => [
                  key,
                  {
                    color: "gray",
                    text: "Synthetic",
                    detail: "Synthetic evidence",
                  },
                ]),
              ),
            },
          ]
        : []),
    ],
    workItems: [
      workItemRecord(
        {
          id: 1,
          fields: {
            "System.Title": "Synthetic work item",
            "System.WorkItemType": "Bug",
            "System.State": "Active",
            "System.TeamProject": "synthetic",
            "Microsoft.VSTS.Scheduling.OriginalEstimate": 4,
            "Microsoft.VSTS.Scheduling.CompletedWork": 2,
            "Microsoft.VSTS.Scheduling.RemainingWork": 2,
          },
        },
        "synthetic",
      ),
      ...(preview
        ? [
            {
              id: 17,
              title:
                "Synthetic linked GitHub issue with a long title that needs truncation",
              type: "Issue",
              state: "open",
              url: "https://github.com/synthetic/repo/issues/17",
              scope: {
                provider: "github",
                account: "selected",
                organization: "synthetic",
                project: "repo",
                repository: "repo",
              },
            },
            workItemRecord(
              {
                id: 2,
                fields: {
                  "System.Title": "Synthetic unestimated story",
                  "System.WorkItemType": "User Story",
                  "System.State": "Active",
                },
              },
              "synthetic",
            ),
            workItemRecord(
              {
                id: 3,
                relations: [
                  {
                    rel: "System.LinkTypes.Hierarchy-Reverse",
                    url: "https://dev.azure.com/synthetic/Synthetic%20Project/_apis/wit/workItems/2",
                  },
                ],
                fields: {
                  "System.Title": "Synthetic child task",
                  "System.WorkItemType": "Task",
                  "Microsoft.VSTS.Scheduling.OriginalEstimate": 38,
                  "Microsoft.VSTS.Scheduling.CompletedWork": 18,
                  "Microsoft.VSTS.Scheduling.RemainingWork": 20,
                },
              },
              "synthetic",
            ),
          ]
        : []),
    ],
    errors: [],
    autoRefreshEnabled: false,
    groups: [
      {
        id: "synthetic",
        name: "Synthetic group",
        kind: "Coordinator",
        chats: preview
          ? [
              chat,
              recreatedChat,
              githubChat,
              {
                id: "unlinked",
                name: "Synthetic unlinked chat",
                url: "ghapp://session/unlinked",
              },
              ...Array.from({ length: 4 }, (_, index) => ({
                id: `masonry-preview-${String(index)}`,
                name: `Synthetic layout chat ${String(index + 1)}`,
                url: `ghapp://session/masonry-preview-${String(index)}`,
              })),
            ]
          : [chat],
      },
    ],
  };
  if (preview) {
    syntheticSnapshot.groups.push({
      id: "empty-project",
      name: "Synthetic childless Project",
      kind: "Copilot coordination group",
      chats: [],
    });
    const feedbackRow = syntheticSnapshot.rows[0];
    if (!feedbackRow.commentAuthors)
      throw new Error(
        "The synthetic feedback preview requires comment evidence.",
      );
    syntheticSnapshot.rows.push({
      ...feedbackRow,
      title: "Synthetic ADO review feedback",
      url: "https://dev.azure.com/feedback/project/_git/repo/pullrequest/1",
      scope: {
        provider: "azure-devops",
        organization: "feedback",
        project: "project",
        repository: "repo",
      },
    });
    syntheticSnapshot.rows.push({
      ...syntheticSnapshot.rows[0],
      id: 3,
      title: "Synthetic merge conflict",
      url: "https://dev.azure.com/synthetic/project/_git/repo/pullrequest/3",
      mergeStatus: "conflicts",
      scope: {
        provider: "azure-devops",
        organization: "synthetic",
        project: "Synthetic project",
        repository: "synthetic",
      },
      commentAuthors: [],
      reviewers: undefined,
      evidence: { threads: { active: 0, other: 0 } },
      workItemIds: [],
    });
  }
  await writeFile(
    join(workspace, "radar-dashboards", "synthetic.json"),
    JSON.stringify(syntheticSnapshot),
  );
  const installedAvatars = avatars.createAvatarCache(
    join(workspace, "radar-dashboards", "avatar-cache"),
    (source, options) =>
      Promise.resolve(
        source === azureAvatarSource &&
          !new Headers(options?.headers)
            .get("Accept")
            ?.includes("image/svg+xml")
          ? new Response(null, { status: 406 })
          : source === azureAvatarSource
            ? new Response(
                '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="#287d36" d="M0 0h32v32H0z"/><circle fill="#fff" cx="16" cy="11" r="6"/><path fill="#fff" d="M5 32v-4a11 11 0 0 1 22 0v4z"/></svg>',
                { headers: { "content-type": "image/svg+xml" } },
              )
            : new Response(image, {
                headers: { "content-type": "image/png" },
              }),
      ),
  );
  await installedAvatars("https://avatars.githubusercontent.com/u/123");
  await installedAvatars(azureAvatarSource);
  const sdk = `export const createCanvas = value => value;
export class CanvasError extends Error { constructor(code, message) { super(message); this.code = code; } }
const denied = async () => { throw new Error("Synthetic package: account operations are disabled."); };
const preview = ${JSON.stringify(preview)};
globalThis.__radarPackageMessages = [];
let syntheticDraft = true;
export async function joinSession(options) { globalThis.__radarPackageCanvas = options.canvases.definitions[0]; return { workspacePath: ${JSON.stringify(workspace)}, sessionId: "parent", rpc: { mcp: { listTools: async ({serverName}) => ({tools: [...(serverName === "github" ? ["get_me", "pull_request_read", "issue_read", "request_copilot_review"] : ["repo_repository", "repo_pull_request", "repo_pull_request_thread", "pipelines_build", "wit_work_item"]).map(name => ({name})), ...(serverName === "github" ? [{name:"update_pull_request",inputSchema:{properties:{draft:{type:"boolean"}}}},{name:"merge_pull_request",inputSchema:{properties:{expectedHeadSha:{type:"string"},merge_method:{enum:["merge","squash","rebase"]}}}}] : []), ...(preview && serverName === "azure-devops" ? [{name:"repo_pull_request_write",inputSchema:{properties:{isDraft:{type:"boolean"}}}}] : [])]}), callTool: async ({serverName, toolName, arguments: args}) => {
  if (serverName === "azure-devops" && args.orgName === "feedback") {
    if (toolName === "repo_repository" && args.action === "get" && args.project === "project" && args.repositoryNameOrId === "repo") return {structuredContent:{id:"11111111-1111-4111-8111-111111111111",name:"repo",projectReference:{id:"22222222-2222-4222-8222-222222222222",name:"project"}}};
    if (args.project === "22222222-2222-4222-8222-222222222222" && args.repositoryId === "11111111-1111-4111-8111-111111111111" && args.pullRequestId === 1) {
      if (toolName === "repo_pull_request" && args.action === "get") return {structuredContent:{pullRequestId:1,title:"Synthetic feedback PR",status:"Active",lastMergeSourceCommit:{commitId:globalThis.__radarFeedbackMock.head},workItemRefs:[]}};
      if (toolName === "repo_pull_request_thread" && args.action === "list") return {structuredContent:[{status:"Active",comments:[{author:${JSON.stringify(syntheticAuthor)},content:"Synthetic finding"},{author:${JSON.stringify(syntheticAuthor)},content:"Synthetic reply"}]}]};
    }
  }
  if (preview && serverName === "azure-devops" && args.orgName === "synthetic" && args.project === "project" && args.repositoryId === "repo" && args.pullRequestId === 2) {
    if (toolName === "repo_pull_request" && args.action === "get") return {structuredContent:{pullRequestId:2,status:"active",isDraft:syntheticDraft,lastMergeSourceCommit:{commitId:"a".repeat(40)}}};
    if (toolName === "repo_pull_request_write" && args.action === "update" && args.isDraft === false) { syntheticDraft = false; return {structuredContent:{ok:true}}; }
  }
  if (serverName === "github") {
    const mock = globalThis.__radarGithubMock;
    if (toolName === "issue_read" && args.owner === "synthetic" && args.repo === "repo" && args.issue_number === 17) return {structuredContent:{issue:{number:17,html_url:"https://github.com/synthetic/repo/issues/17",title:"Synthetic linked GitHub issue with a long title that needs truncation",state:"open",closed_by_pull_requests:{total_count:1,references:[{url:"https://github.com/synthetic/repo/pull/42"}]}}}};
    if (args.owner === "synthetic" && args.repo === "repo" && args.pullNumber === 42) {
      if (toolName === "update_pull_request" && args.draft === false) { mock.draft = false; return {structuredContent:{ok:true}}; }
      if (toolName === "merge_pull_request" && args.expectedHeadSha === "a".repeat(40) && args.merge_method === "merge") { mock.merged = true; return {structuredContent:{merged:true}}; }
    }
    if (preview) {
      if (toolName === "get_me") return {structuredContent:{login:"selected"}};
      if (toolName === "pull_request_read" && args.owner === "synthetic" && args.repo === "repo" && args.pullNumber === 42 && args.method === "get") return {structuredContent:{number:42,html_url:"https://github.com/synthetic/repo/pull/42",title:"Synthetic GitHub PR",state:mock.merged?"closed":"open",draft:!!mock.draft,merged:!!mock.merged,auto_merge:null,requested_reviewers:[],body:"Fixes #17",mergeable:true,mergeable_state:"clean",head:{sha:"a".repeat(40),ref:"feature"},base:{sha:"b".repeat(40),ref:"main",repo:{full_name:"synthetic/repo"}}}};
      if (toolName === "request_copilot_review" && args.owner === "synthetic" && args.repo === "repo" && args.pullNumber === 42) { mock.calls++; return {structuredContent:{status:"submitted"}}; }
      return denied();
    }
    if (toolName === "get_me") { mock.calls++; if (mock.throttle) return {isError:true,content:[{type:"text",text:"GitHub API rate limit exceeded. Retry after 2m."}]}; return {structuredContent:{login:"selected"}}; }
    if (toolName === "pull_request_read" && args.owner === "synthetic" && args.repo === "repo" && args.pullNumber === 42) {
      if (args.method === "get") return {structuredContent:{number:42,html_url:"https://github.com/synthetic/repo/pull/42",title:"Synthetic GitHub PR",state:mock.merged?"closed":"open",draft:!!mock.draft,merged:!!mock.merged,auto_merge:null,requested_reviewers:["synthetic-reviewer"],body:"Fixes #17",mergeable:true,mergeable_state:"clean",head:{sha:"a".repeat(40),ref:"feature"},base:{sha:"b".repeat(40),ref:"main",repo:{full_name:"synthetic/repo"}}}};
      if (args.method === "get_status") return {structuredContent:{sha:"a".repeat(40),state:"pending",total_count:0,statuses:[]}};
      if (args.method === "get_check_runs") return {structuredContent:{total_count:2,check_runs:[{id:1,name:"Synthetic build",status:"completed",conclusion:"success"},{id:2,name:"Synthetic failed job",status:"completed",conclusion:"failure",html_url:"https://github.com/synthetic/repo/actions/runs/10/job/2"}]}};
      if (args.method === "get_reviews") return {structuredContent:[{user:{login:"synthetic-reviewer"},state:"APPROVED",commit_id:"a".repeat(40)}]};
      if (args.method === "get_review_comments") return {structuredContent:{pageInfo:{hasNextPage:false},review_threads:[{is_resolved:false,total_count:2,comments:[{path:"synthetic/example.ts",html_url:"https://github.com/synthetic/repo/pull/42#discussion_r123"}]}]}};
    }
    return denied();
  }
  if (preview || args.orgName !== "synthetic") return denied();
  globalThis.__radarAdoMock.calls++;
  if (globalThis.__radarAdoMock.throttle) { const error = new Error("429 throttled"); error.headers = {"retry-after":"120"}; throw error; }
  if (toolName === "repo_repository" && args.action === "get" && args.project === "project" && args.repositoryNameOrId === "repo") return {structuredContent:{id:"11111111-1111-4111-8111-111111111111",name:"repo",projectReference:{id:"22222222-2222-4222-8222-222222222222",name:"project"}}};
  if (args.project !== "22222222-2222-4222-8222-222222222222") throw new Error("Synthetic PR reads require a resolved project ID.");
  if (toolName !== "pipelines_build" && args.repositoryId !== "11111111-1111-4111-8111-111111111111") throw new Error("Synthetic PR reads require a resolved repository ID.");
  if (toolName === "repo_pull_request" && args.action === "get" && args.pullRequestId === 123) return {structuredContent:{pullRequestId:123,title:"Synthetic configured PR",status:"Active",reviewers:[{...${JSON.stringify(syntheticAuthor)},vote:10,isRequired:true}],workItemRefs:[]}};
  if (toolName === "repo_pull_request_thread" && args.action === "list") return {structuredContent:[{status:"Active",comments:[{author:${JSON.stringify(syntheticAuthor)},content:"Synthetic linked-avatar finding"}]}]};
  if (toolName === "pipelines_build" && args.action === "list") return {structuredContent:{items:[]}};
  return denied();
} }, tools: { execute: async ({name, arguments: args}) => {
  if(name === "send_session_message" && args.session_id === "chat" && typeof args.message === "string") {
    globalThis.__radarPackageMessages.push({session_id: args.session_id, message: args.message});
    globalThis.__radarFeedbackMock.sent++;
    return {resultType:"success",textResultForLlm:'{"status":"accepted"}'};
  }
  if(name === "get_sessions_status") return JSON.stringify({scope:"coordinated_sessions",sessions:[{id:"chat", activity:{status:"busy"}}]});
  if(name === "get_session" && args.project_session_id === "empty-project") return JSON.stringify({id:"empty-project",session_type:"agent"});
  if(name === "list_sessions_and_chats") return JSON.stringify([{id:"parent",title:"Synthetic group",app_url:"ghapp://session/parent"},{type:"session",id:"chat",name:"Synthetic conversation",app_url:"ghapp://session/chat",coordinating_creator_session_id:"parent",created_pr_repo:"synthetic/repo",created_pr_number:42},{type:"session",id:"other",name:"Unlinked conversation",app_url:"ghapp://session/other",coordinating_creator_session_id:"parent",created_pr_repo:"unselected/repo",created_pr_number:42},{type:"chat",id:"empty-project",title:"Z synthetic childless Project",app_url:"ghapp://session/empty-project"}]);
  return denied();
}, getCurrentMetadata: async () => ({ tools: [{ name: "send_session_message" }, {name:"list_sessions_and_chats"}, {name:"get_sessions_status"}, {name:"get_session"}] }) } } }; }`;
  globalThis.__radarGithubMock = { calls: 0, throttle: false };
  globalThis.__radarAdoMock = { calls: 0, throttle: false };
  globalThis.__radarFeedbackMock = { head: "a".repeat(40), sent: 0 };
  hooks = registerHooks({
    resolve(specifier, context, next) {
      if (
        specifier === "./ado-activity.mjs" &&
        context.parentURL ===
          pathToFileURL(join(installed, "extension.mjs")).href
      )
        return {
          url:
            "data:text/javascript," +
            encodeURIComponent(`
              import { adoIdentityKey as identify, createAdoActivityCache, createAdoActivityReader as reader } from ${JSON.stringify(pathToFileURL(join(installed, "ado-activity.mjs")).href)};
              export { createAdoActivityCache };
              const read = async (_organization, path) => {
                if (path.includes("/connectionData?")) return {data:{authenticatedUser:{id:"synthetic-self"}}};
                if (path.includes("/repositories/") && !path.includes("/pullRequests")) return {data:{id:"synthetic-repo"}};
                if (path.includes("/threads?")) return {data:{value:[]}};
                if (path.includes("/pullRequests?")) return {data:{value:[{pullRequestId:1,creationDate:new Date().toISOString(),createdBy:{id:"synthetic-self"}}]}};
                if (path.includes("/builds?")) return {data:{value:[]}};
                throw new Error("Unexpected synthetic contribution read");
              };
              export const createAdoActivityReader = () => reader(read);
              export const adoIdentityKey = (_read, config) => identify(read, config);`),
          shortCircuit: true,
        };
      if (
        specifier === "./sprint.mjs" &&
        context.parentURL ===
          pathToFileURL(join(installed, "extension.mjs")).href
      )
        return {
          url:
            "data:text/javascript," +
            encodeURIComponent(
              `export const createSprintReader = () => async ({ organization }) =>
                ["feedback", "synthetic"].includes(organization) ? ${JSON.stringify(syntheticSnapshot.sprints)} : [];`,
            ),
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
  const freshInstallInput = {
    instanceId: "fresh-install",
    input: { dashboardId: "fresh-install" },
  };
  const firstOpens = await Promise.all([
    canvas.open(freshInstallInput),
    canvas.open(freshInstallInput),
  ]);
  assert.equal(
    openedSchema.parse(firstOpens[0]).url,
    openedSchema.parse(firstOpens[1]).url,
    "Concurrent cold opens share one listener",
  );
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
  const lifecycleInput = {
    instanceId: "lifecycle-test",
    input: { dashboardId: "synthetic" },
  };
  const concurrentPanels = await Promise.all([
    canvas.open(lifecycleInput),
    canvas.open(lifecycleInput),
  ]);
  for (const panel of concurrentPanels)
    assert.equal(openedSchema.parse(panel).url, opened.url);
  await canvas.onClose({ instanceId: "lifecycle-test" });
  assert.equal(
    openedSchema.parse(await canvas.open(lifecycleInput)).url,
    opened.url,
    "Reopening retains the authenticated endpoint used by existing views",
  );
  await canvas.onClose({ instanceId: "lifecycle-test" });
  const activityResponse = await fetch(opened.url + "activity", {
    headers: { "X-Dashboard-Token": token },
  });
  assert.equal(
    activityResponse.status,
    200,
    "Closing an old view must not disconnect another view of the dashboard",
  );
  assert.equal(
    z
      .object({ sessions: z.array(z.object({ activity: z.string() })) })
      .parse(await activityResponse.json()).sessions[0].activity,
    "busy",
  );
  assert.equal((await fetch(opened.url + "state")).status, 403);
  const state = snapshotSchema.parse(
    (await (
      await fetch(opened.url + "state", {
        headers: { "X-Dashboard-Token": token },
      })
    ).json()) as unknown,
  );
  assert.equal(state.groups[0]?.name, "Synthetic group");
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
  saved.config = { ...syntheticSnapshot.config, title: "Synthetic portfolio" };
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
  assert.equal(snapshot.groups[0]?.name, "Synthetic group");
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
  if (!preview) {
    const freshPanel = openedSchema.parse(
      await canvas.open({
        instanceId: "fresh-test",
        input: { dashboardId: "fresh" },
      }),
    );
    fresh = freshPanel;
    const refresh = canvas.actions.find((action) => action.name === "refresh");
    const configure = canvas.actions.find(
      (action) => action.name === "configure",
    );
    const getSnapshot = canvas.actions.find(
      (action) => action.name === "get_snapshot",
    );
    const dependencyAction = canvas.actions.find(
      (action) => action.name === "get_dependencies",
    );
    assert.ok(dependencyAction);
    const dependencies = dependenciesSchema.parse(
      await dependencyAction.handler(),
    );
    assert.equal(dependencies.azureDevops.serverName, "azure-devops");
    assert.ok(dependencies.azureDevops.readTools.includes("repo_pull_request"));
    assert.equal(dependencies.github.serverName, "github");
    assert.deepEqual(dependencies.github.readTools, [
      "get_me",
      "pull_request_read",
    ]);
    assert.ok(
      dependencies.diagnostics.every((result) => result.errors.length === 0),
    );
    assert.ok(refresh);
    assert.ok(configure);
    assert.ok(getSnapshot);
    const initial = providerResultSchema.parse(
      await refresh.handler({ instanceId: "fresh-test" }),
    );
    assert.deepEqual(initial.errors, []);
    assert.deepEqual(initial.rows, []);
    assert.equal(initial.groups?.[0]?.chats.length, 2);
    assert.equal(initial.groups[0]?.name, "Synthetic group");
    assert.equal(initial.groups[0]?.url, "ghapp://session/parent");
    assert.equal(initial.groups[1]?.name, "Z synthetic childless Project");
    assert.deepEqual(initial.groups[1]?.chats, []);
    if (process.argv.includes("--browser")) {
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(freshPanel.url);
        const emptyProject = page.getByRole("heading", {
          name: "Z synthetic childless Project 0 chats",
          exact: true,
        });
        await emptyProject.waitFor();
        assert.equal(await emptyProject.locator("small").innerText(), "(0)");
        assert.equal(
          await page
            .getByText("No chats in this project.", { exact: true })
            .count(),
          1,
        );
        assert.equal(
          await page.getByRole("heading", { name: /Ungrouped chats/ }).count(),
          0,
        );
        await page
          .getByText("No active linked pull request. PR checks unavailable.")
          .first()
          .waitFor();
        assert.equal(
          await page.getByText(/PR discovery incomplete for/).count(),
          0,
        );
        assert.equal(await page.locator("#pr-setup").count(), 0);
        const omittedActivity = page.getByText("Not in live status", {
          exact: true,
        });
        await omittedActivity.waitFor();
        assert.match(
          (await omittedActivity.getAttribute("title")) || "",
          /only this project's coordinated sessions/,
        );
        assert.equal(
          await page.getByText("Working", { exact: true }).count(),
          1,
        );
      } finally {
        await browser.close();
      }
    }
    await configure.handler({
      instanceId: "fresh-test",
      input: {
        config: {
          title: "Synthetic",
          organization: "synthetic",
          project: "project",
          repository: "repo",
          prs: [{ id: 123, sessions: [chat] }],
          workItemIds: [],
        },
      },
    });
    const configured = providerResultSchema.parse(
      await refresh.handler({ instanceId: "fresh-test" }),
    );
    assert.deepEqual(configured.errors, []);
    assert.equal(configured.rows[0]?.title, "Synthetic configured PR");
    const freshSnapshot = providerSnapshotSchema.parse(
      await getSnapshot.handler({ instanceId: "fresh-test" }),
    );
    type ChatIdentity = { id?: string | null; url?: string | null };
    type GroupIdentity = { id: string; chats: ChatIdentity[] };
    type RowIdentity = {
      url?: string;
      sessions?: ChatIdentity[];
    };
    const model = z
      .object({
        groupChatPrs: z.custom<
          (
            groups: GroupIdentity[],
            rows: RowIdentity[],
          ) => { chat: ChatIdentity; prs: RowIdentity[] }[]
        >((value) => typeof value === "function"),
      })
      .parse(await import(pathToFileURL(join(installed, "model.mjs")).href));
    const cards = model.groupChatPrs(freshSnapshot.groups, freshSnapshot.rows);
    assert.equal(cards.find((card) => card.chat.id === "chat")?.prs.length, 1);
    assert.equal(cards.find((card) => card.chat.id === "other")?.prs.length, 0);
    if (process.argv.includes("--browser")) {
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(freshPanel.url);
        await page.getByText("Synthetic configured PR").first().waitFor();
        const commentPortrait = page.locator(
          ".signal-breakdown__comment-face .person-avatar__image",
        );
        await commentPortrait.waitFor();
        await commentPortrait.evaluate(async (element) => {
          if (!(element instanceof HTMLImageElement))
            throw new Error("The linked comment portrait must be an image.");
          await element.decode();
          if (element.naturalWidth !== 32 || element.naturalHeight !== 32)
            throw new Error("The linked comment portrait did not decode.");
        });
        assert.match(
          (await commentPortrait.getAttribute("src")) || "",
          /^data:image\/svg\+xml;base64,/,
          "The compiled provider must authorize and serve the linked avatar cache",
        );
        const reviewerPortrait = page.locator(
          ".signal-breakdown__reviewed-person .person-avatar__image",
        );
        await reviewerPortrait.waitFor();
        assert.equal(
          await reviewerPortrait.getAttribute("src"),
          await commentPortrait.getAttribute("src"),
        );
        if (process.env.RADAR_SCREENSHOT)
          await page.screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(".png", "-avatars.png"),
            fullPage: true,
          });
        assert.equal(
          await page
            .getByText("No active linked pull request. PR checks unavailable.")
            .count(),
          1,
        );
      } finally {
        await browser.close();
      }
    }
    const adoSnapshotPath = join(workspace, "radar-dashboards", "fresh.json");
    const ageAdoSnapshot = async () => {
      const current = z
        .looseObject({ updatedAt: z.string() })
        .parse(JSON.parse(await readFile(adoSnapshotPath, "utf8")) as unknown);
      current.updatedAt = new Date(Date.now() - 61000).toISOString();
      await writeFile(adoSnapshotPath, JSON.stringify(current));
    };
    const adoCalls = globalThis.__radarAdoMock.calls;
    await refresh.handler({ instanceId: "fresh-test" });
    assert.equal(globalThis.__radarAdoMock.calls, adoCalls);
    await ageAdoSnapshot();
    globalThis.__radarAdoMock.throttle = true;
    await refresh.handler({ instanceId: "fresh-test" });
    const throttledAdo = providerSnapshotSchema.parse(
      await getSnapshot.handler({ instanceId: "fresh-test" }),
    );
    assert.equal(throttledAdo.rows[0]?.stale, true);
    assert.equal(throttledAdo.rows[0]?.title, "Synthetic configured PR");
    assert.match(throttledAdo.errors.join(" "), /429 throttled/);
    assert.ok(
      typeof throttledAdo.nextRefreshAt === "number" &&
        throttledAdo.nextRefreshAt > Date.now(),
    );
    const throttledAdoCalls = globalThis.__radarAdoMock.calls;
    await ageAdoSnapshot();
    const blockedAdo = providerResultSchema.parse(
      await refresh.handler({ instanceId: "fresh-test" }),
    );
    assert.match(blockedAdo.errors.join(" "), /cooldown/);
    assert.equal(globalThis.__radarAdoMock.calls, throttledAdoCalls);
    globalThis.__radarAdoMock.throttle = false;
    const githubFreshPanel = openedSchema.parse(
      await canvas.open({
        instanceId: "github-test",
        input: { dashboardId: "github-fresh" },
      }),
    );
    githubPanel = githubFreshPanel;
    await configure.handler({
      instanceId: "github-test",
      input: {
        config: {
          title: "Synthetic GitHub",
          provider: "github",
          account: "selected",
          organization: "synthetic",
          repository: "repo",
          prs: [],
          workItemIds: [],
        },
      },
    });
    const githubInitial = providerResultSchema.parse(
      await refresh.handler({ instanceId: "github-test" }),
    );
    assert.deepEqual(githubInitial.errors, []);
    assert.equal(githubInitial.rows[0]?.title, "Synthetic GitHub PR");
    assert.equal(globalThis.__radarGithubMock.calls, 1);
    await refresh.handler({ instanceId: "github-test" });
    assert.equal(
      globalThis.__radarGithubMock.calls,
      1,
      "Cached refresh avoids another account read",
    );
    const githubSnapshotPath = join(
      workspace,
      "radar-dashboards",
      "github-fresh.json",
    );
    const ageSnapshot = async () => {
      const current = z
        .looseObject({ updatedAt: z.string() })
        .parse(
          JSON.parse(await readFile(githubSnapshotPath, "utf8")) as unknown,
        );
      current.updatedAt = new Date(Date.now() - 61000).toISOString();
      await writeFile(githubSnapshotPath, JSON.stringify(current));
    };
    if (process.argv.includes("--browser")) {
      const { chromium } = await import("@playwright/test");
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage();
        await page.goto(githubFreshPanel.url);
        await page.getByText("Synthetic GitHub PR").first().waitFor();
        assert.equal(
          await page.locator(".pull-request-panel__badge").innerText(),
          "Open",
        );
        assert.equal(
          await page.locator(".pull-request-panel--github").count(),
          1,
        );
        assert.equal(
          await page
            .locator(".pull-request-panel__provider-icon")
            .getAttribute("aria-label"),
          "GitHub",
        );
        for (const fontSize of ["12px", "16px", "32px"]) {
          await page.locator("html").evaluate((element, size) => {
            element.style.fontSize = size;
          }, fontSize);
          const icon = await page
            .locator(".pull-request-panel__provider-icon")
            .boundingBox();
          const badge = await page
            .locator(".pull-request-panel__badge")
            .boundingBox();
          assert.ok(icon && badge);
          assert.ok(
            Math.abs(icon.height - badge.height) < 0.1,
            `GitHub icon matches badge height at ${fontSize} root font size`,
          );
        }
        await page.locator("html").evaluate((element) => {
          element.style.removeProperty("font-size");
        });
        assert.match(
          await page
            .locator('[data-signal="build"] .signal-tile__status')
            .innerText(),
          /Checks failing/,
        );
        assert.match(
          await page
            .locator('[data-signal="reviewers"] .signal-tile__status')
            .innerText(),
          /1 approved · 0 changes requested/,
        );
        assert.match(
          await page
            .locator('[data-signal="comments"] .signal-tile__status')
            .innerText(),
          /2 active comments/,
        );
        assert.equal(
          await page
            .locator('[data-signal="build"] summary')
            .getByRole("link", {
              name: "Open evidence source for Build status",
            })
            .getAttribute("href"),
          "https://github.com/synthetic/repo/actions/runs/10/job/2",
        );
        const githubCard = page
          .locator(".chat-card")
          .filter({ hasText: "Synthetic GitHub PR" });
        const issueLink = githubCard.locator(
          'a[href="https://github.com/synthetic/repo/issues/17"]',
        );
        assert.equal(await issueLink.count(), 1);
        assert.equal(
          await githubCard
            .getByText("GitHub issue links may be incomplete", { exact: false })
            .count(),
          0,
        );
        assert.match(
          (await issueLink.innerText()).replace(/\s+/g, " ").trim(),
          /^#17 · Synthetic linked GitHub issue with a long title that needs truncation$/,
        );
        assert.equal(
          await issueLink.locator("svg.work-link__work-icon").count(),
          1,
        );
        assert.deepEqual(
          await issueLink.locator(".work-link__title").evaluate((element) => ({
            ellipsis: getComputedStyle(element).textOverflow,
            clipped: element.scrollWidth > element.clientWidth,
          })),
          { ellipsis: "ellipsis", clipped: true },
        );
        const titleWidth = await issueLink
          .locator(".work-link__title")
          .evaluate((element) => {
            const context = document.createElement("canvas").getContext("2d");
            if (!context) throw new Error("Missing canvas context");
            context.font = getComputedStyle(element).font;
            return (
              element.getBoundingClientRect().width /
              context.measureText("0").width
            );
          });
        assert.ok(
          titleWidth >= 25,
          "GitHub issue titles show at least 25 characters when space permits",
        );
        for (const [scheme, open, closed] of [
          ["light", "rgb(26, 127, 55)", "rgb(130, 80, 223)"],
          ["dark", "rgb(63, 185, 80)", "rgb(163, 113, 247)"],
        ] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          const palette = await issueLink.evaluate((element) => {
            const icon = element.querySelector(".work-link__work-icon");
            const outline = element.querySelector(".work-link__type-outline");
            if (!icon || !outline)
              throw new Error("Missing GitHub issue icon or outline");
            const openColor = getComputedStyle(icon).color;
            const openStroke = getComputedStyle(outline).stroke;
            element.classList.replace(
              "work-link--github-open",
              "work-link--github-closed",
            );
            const closedColor = getComputedStyle(icon).color;
            const closedStroke = getComputedStyle(outline).stroke;
            element.classList.replace(
              "work-link--github-closed",
              "work-link--github-open",
            );
            return { openColor, openStroke, closedColor, closedStroke };
          });
          assert.deepEqual(palette, {
            openColor: open,
            openStroke: open,
            closedColor: closed,
            closedStroke: closed,
          });
        }
        await page.emulateMedia({ colorScheme: "light" });
        await page.setViewportSize({ width: 320, height: 900 });
        const narrowIssue = await issueLink.evaluate((element) => {
          const title = element.querySelector(".work-link__title");
          if (!title) throw new Error("Missing GitHub issue title");
          const box = element.getBoundingClientRect();
          return {
            clipped: title.scrollWidth > title.clientWidth,
            left: box.left,
            right: box.right,
            viewport: window.innerWidth,
          };
        });
        assert.ok(
          narrowIssue.clipped,
          "Long issue titles truncate on narrow screens",
        );
        assert.ok(
          narrowIssue.left >= 0 && narrowIssue.right <= narrowIssue.viewport,
          "The issue badge fits the narrow viewport",
        );
        await page.setViewportSize({ width: 1280, height: 720 });
        assert.equal(
          await githubCard.locator(".linked-work-summary__totals").count(),
          0,
        );
        assert.equal(
          await githubCard.getByLabel("Update estimates").count(),
          0,
        );
        assert.equal(
          await page.getByText("Not read", { exact: true }).count(),
          0,
        );
        if (process.env.RADAR_SCREENSHOT)
          await page.screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(".png", "-github.png"),
            fullPage: true,
          });
        if (process.env.RADAR_SCREENSHOT)
          await page
            .locator(".chat-card")
            .first()
            .screenshot({
              path: process.env.RADAR_SCREENSHOT.replace(
                ".png",
                "-github-card.png",
              ),
            });
        assert.equal(
          await page
            .getByText("No active linked pull request. PR checks unavailable.")
            .count(),
          1,
        );
        assert.equal(
          await page
            .getByRole("button", { name: /auto-complete for PR #42/ })
            .count(),
          0,
        );
        const reviewerTile = page.locator('[data-signal="reviewers"]');
        await reviewerTile
          .getByRole("button", {
            name: "Ask agent to request human review for PR #42",
          })
          .click();
        await page
          .getByRole("heading", {
            name: "Ask agent to request a human review?",
          })
          .waitFor();
        await page
          .locator("dialog")
          .getByText(/verified ownership or team information/)
          .first()
          .waitFor();
        await page
          .locator("dialog")
          .getByText(/may notify the person/)
          .first()
          .waitFor();
        await page.getByText("Request text").click();
        await page.getByText(/Do not guess/).waitFor();
        await page.getByRole("button", { name: "Send request" }).click();
        await page
          .getByText(/agent has been asked to identify a suitable reviewer/)
          .waitFor();
        await page.getByRole("button", { name: "Close", exact: true }).click();
        const messages = Reflect.get(globalThis, "__radarPackageMessages") as {
          session_id: string;
          message: string;
        }[];
        const reviewMessage = messages.at(-1);
        assert.ok(reviewMessage);
        assert.equal(reviewMessage.session_id, "chat");
        assert.match(reviewMessage.message, /available, authorized sources/);
      } finally {
        await browser.close();
      }
    }
    const githubCallsBeforeThrottle = globalThis.__radarGithubMock.calls;
    await ageSnapshot();
    globalThis.__radarGithubMock.throttle = true;
    await refresh.handler({ instanceId: "github-test" });
    let githubSnapshot = providerSnapshotSchema.parse(
      await getSnapshot.handler({ instanceId: "github-test" }),
    );
    assert.equal(githubSnapshot.rows[0]?.stale, true);
    assert.match(githubSnapshot.errors.join(" "), /cooldown/);
    assert.equal(
      globalThis.__radarGithubMock.calls,
      githubCallsBeforeThrottle + 1,
    );
    await ageSnapshot();
    await refresh.handler({ instanceId: "github-test" });
    githubSnapshot = providerSnapshotSchema.parse(
      await getSnapshot.handler({ instanceId: "github-test" }),
    );
    assert.equal(githubSnapshot.rows[0]?.stale, true);
    assert.equal(
      globalThis.__radarGithubMock.calls,
      githubCallsBeforeThrottle + 1,
      "Manual refresh respects the GitHub cooldown",
    );
    await configure.handler({
      instanceId: "github-test",
      input: {
        config: {
          title: "Another selected account",
          provider: "github",
          account: "different",
          organization: "synthetic",
          repository: "repo",
          prs: [],
          workItemIds: [],
        },
      },
    });
    globalThis.__radarGithubMock.throttle = false;
    await refresh.handler({ instanceId: "github-test" });
    githubSnapshot = providerSnapshotSchema.parse(
      await getSnapshot.handler({ instanceId: "github-test" }),
    );
    assert.equal(githubSnapshot.rows[0]?.title, "Unable to read PR");
    assert.equal(githubSnapshot.rows[0]?.scope?.account, "different");
    assert.equal(githubSnapshot.rows[0]?.observedAt, undefined);
    assert.match(githubSnapshot.errors.join(" "), /different account/);
  }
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
      const freshnessPage = await browser.newPage();
      try {
        const now = Date.parse("2026-12-09T12:00:00Z");
        const observedAt = new Date(now - 300_000).toISOString();
        await freshnessPage.clock.install({ time: now });
        await freshnessPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              autoRefreshEnabled: false,
              discoveryObservedAt: observedAt,
              rows: syntheticSnapshot.rows.map((row) => ({
                ...row,
                observedAt,
                stale: true,
              })),
            },
          }),
        );
        await freshnessPage.goto(opened.url);
        const discovery = freshnessPage.getByRole("button", {
          name: "Project and session discovery: Updated 5 mins ago",
          exact: true,
        });
        await discovery.waitFor();
        await discovery.focus();
        const absoluteTime = await freshnessPage.evaluate(
          (value) => new Date(value).toLocaleString(),
          observedAt,
        );
        await freshnessPage
          .getByRole("tooltip")
          .getByText(absoluteTime, { exact: true })
          .waitFor();
        await freshnessPage.keyboard.press("Escape");
        await freshnessPage.clock.fastForward(300_000);
        await freshnessPage
          .getByRole("button", {
            name: "Project and session discovery: Stale · Updated 10 mins ago",
            exact: true,
          })
          .waitFor();
        assert.ok(
          (
            await freshnessPage
              .locator(".pull-request-panel .freshness-label")
              .first()
              .innerText()
          ).startsWith("Cached · "),
        );
      } finally {
        await freshnessPage.close();
      }
      const recoveryPage = await browser.newPage();
      try {
        let recovered = false;
        const recoverySnapshot = () => ({
          ...syntheticSnapshot,
          rows: [
            syntheticSnapshot.rows[0],
            {
              ...syntheticSnapshot.rows[0],
              id: 2,
              url: "https://example.test/pr/2",
              title: recovered
                ? "Confirmed completed work"
                : "Unable to read PR",
              status: recovered ? "Completed" : "Unavailable",
              stale: !recovered,
              observedAt: recovered ? new Date().toISOString() : undefined,
              lastAttemptedAt: "2026-01-01T09:00:00Z",
              refreshError: recovered
                ? undefined
                : "Azure DevOps MCP is unavailable; showing last-known data.",
            },
          ],
        });
        await recoveryPage.route("**/state", (route) =>
          route.fulfill({ json: recoverySnapshot() }),
        );
        await recoveryPage.route("**/refresh*", (route) => {
          recovered = true;
          return route.fulfill({ json: recoverySnapshot() });
        });
        await recoveryPage.goto(opened.url);
        const unreadTab = recoveryPage.getByRole("tab", {
          name: /Unable to read PR/,
        });
        await unreadTab.click();
        await recoveryPage
          .getByRole("button", {
            name: "Pull request: Cached · Not yet observed",
            exact: true,
          })
          .focus();
        await recoveryPage
          .getByText("Connection unavailable. Never successfully read.", {
            exact: false,
          })
          .waitFor();
        await recoveryPage
          .getByRole("button", { name: "Refresh now", exact: true })
          .click();
        await assertCount(recoveryPage.getByRole("tablist"), 0);
        await assertCount(
          recoveryPage.getByRole("link", { name: /Confirmed completed work/ }),
          0,
        );
        await assertCount(recoveryPage.locator(".pull-request-panel"), 1);
      } finally {
        await recoveryPage.close();
      }
      const masonryPage = await browser.newPage({
        viewport: { width: 1440, height: 900 },
      });
      try {
        const chats = Array.from({ length: 13 }, (_, index) => ({
          id: `masonry-${String(index)}`,
          name: `Masonry chat ${String(index)}${index < 2 ? " paired: Preserve responsive dashboard expansion and review readiness" : ""}`,
          url: `ghapp://session/masonry-${String(index)}`,
        }));
        await masonryPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              rows: [0, 1].map((index) => ({
                ...syntheticSnapshot.rows[0],
                id: index + 1,
                title:
                  index === 0
                    ? "Preserve expanded conversation cards across responsive dashboard layouts"
                    : "Improve pull request readiness signals and keyboard navigation",
                url: `https://dev.azure.com/feedback/project/_git/repo/pullrequest/${String(index + 1)}`,
                sessions: [chats[index]],
              })),
              groups: [
                {
                  id: "masonry",
                  name: "Synthetic masonry",
                  kind: "Coordinator",
                  chats: chats.slice(0, 12),
                },
                {
                  id: "following",
                  name: "Following project",
                  kind: "Coordinator",
                  chats: chats.slice(12),
                },
              ],
            },
          }),
        );
        await masonryPage.goto(opened.url);
        await masonryPage
          .getByRole("heading", { name: chats[12].name })
          .waitFor();
        const cards = masonryPage.locator(".conversation-list__cards").first();
        const assertMasonry = async (columnCount: number) => {
          await masonryPage.evaluate(
            () =>
              new Promise<void>((resolve) => {
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => {
                    resolve();
                  }),
                );
              }),
          );
          assert.equal(await cards.getAttribute("data-masonry-ready"), "");
          const layout = await cards.evaluate((list) => {
            const bounds = list.getBoundingClientRect();
            return {
              left: bounds.left,
              right: bounds.right,
              bottom: bounds.bottom,
              gap:
                Number.parseFloat(getComputedStyle(list).columnGap) *
                (bounds.width / list.clientWidth),
              scale: bounds.width / list.clientWidth,
              cards: [...list.children].map((item) => {
                const card = item.firstElementChild;
                if (!card) throw new Error("Missing masonry card");
                const rect = card.getBoundingClientRect();
                return {
                  x: rect.x,
                  y: rect.y,
                  right: rect.right,
                  bottom: rect.bottom,
                  fragments: card.getClientRects().length,
                  itemFragments: item.getClientRects().length,
                  name: card.querySelector("h4 a")?.textContent,
                };
              }),
            };
          });
          const columns = new Map<number, typeof layout.cards>();
          for (const card of layout.cards) {
            assert.equal(card.fragments, 1, "Cards must not fragment");
            assert.equal(card.itemFragments, 1, "List items must not fragment");
            assert.ok(
              card.x >= layout.left - 1 &&
                card.right <= layout.right + 1 &&
                card.bottom <= layout.bottom + 1,
              "Cards must remain inside their project's columns",
            );
            const x = Math.round(card.x);
            const column = columns.get(x) ?? [];
            const previous = column.at(-1);
            if (previous)
              assert.ok(
                card.y - previous.bottom >= layout.gap - 0.1 &&
                  card.y - previous.bottom < layout.gap + layout.scale + 0.1,
                "Each card must pack directly below its column predecessor without overlap or row-sized gaps",
              );
            column.push(card);
            columns.set(x, column);
          }
          assert.equal(columns.size, columnCount);
          assert.ok(
            Math.abs(layout.cards[columnCount - 1].right - layout.right) <= 1,
            "The first row must fill the group's width without an unused extra column",
          );
          if (columnCount > 1)
            assert.ok(
              layout.cards[0].right - layout.cards[0].x >=
                512 * layout.scale - 1,
              "Side-by-side cards must retain at least 32rem of width",
            );
          assert.deepEqual(
            layout.cards.map((card) => card.name),
            chats.slice(0, layout.cards.length).map((chat) => chat.name),
            "DOM order must preserve the existing chat order",
          );
          assert.deepEqual(
            layout.cards.map((card) => Math.round(card.x)),
            layout.cards.map((_, index) =>
              Math.round(layout.cards[index % columnCount].x),
            ),
            "Cards must fill each row left to right and wrap to the first column, regardless of preceding card heights",
          );
          assert.equal(
            new Set(layout.cards.slice(0, columnCount).map((card) => card.y))
              .size,
            1,
            "The first cards must fill the top row from left to right",
          );
          const following = await masonryPage
            .getByRole("heading", {
              name: "Following project 1 chat",
              exact: true,
            })
            .boundingBox();
          assert.ok(
            following && following.y >= layout.bottom,
            "The next project must remain below the entire masonry group",
          );
          assert.equal(
            await masonryPage.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
            true,
            "Masonry must not overflow the viewport",
          );
        };
        await assertMasonry(2);
        for (const [width, columns, expectedCardWidth] of [
          [1167, 2, 541.5],
          [1108, 2, 512],
          [1107, 1, 1043],
          [600, 1, 564],
        ]) {
          await masonryPage.setViewportSize({ width, height: 900 });
          await assertMasonry(columns);
          const expandedBounds = await cards
            .locator(".chat-card")
            .first()
            .boundingBox();
          assert.ok(
            expandedBounds &&
              Math.abs(expandedBounds.width - expectedCardWidth) <= 1,
            `Expanded card width at a ${String(width)}px canvas must be ${String(expectedCardWidth)}px`,
          );
          const overflowing = await cards
            .locator(".chat-card__body")
            .evaluateAll((bodies) =>
              bodies.flatMap((body) => {
                const bounds = body.getBoundingClientRect();
                return [...body.querySelectorAll("*")]
                  .filter((element) => {
                    const rect = element.getBoundingClientRect();
                    return (
                      rect.width > 0 &&
                      (rect.left < bounds.left - 1 ||
                        rect.right > bounds.right + 1)
                    );
                  })
                  .map((element) => element.className);
              }),
            );
          assert.deepEqual(
            overflowing,
            [],
            `Expanded PR evidence must fit its card at a ${String(width)}px canvas`,
          );
        }
        await masonryPage.setViewportSize({ width: 1440, height: 900 });
        await assertMasonry(2);
        const firstToggle = cards.locator(".chat-card__collapse").first();
        const firstCard = cards.locator(".chat-card").first();
        const expanded = await firstCard.boundingBox();
        await firstToggle.click();
        assert.equal(await firstToggle.getAttribute("aria-expanded"), "false");
        const collapsed = await firstCard.boundingBox();
        assert.ok(expanded && collapsed && collapsed.height < expanded.height);
        assert.equal(
          await firstToggle.evaluate(
            (button) => document.activeElement === button,
          ),
          true,
          "Rebalancing must retain keyboard focus on the same control",
        );
        await assertMasonry(2);
        await firstToggle.press("Enter");
        assert.equal(await firstToggle.getAttribute("aria-expanded"), "true");
        await assertMasonry(2);
        const growth = await masonryPage.addStyleTag({
          content:
            ".conversation-list__group:first-child .conversation-list__item:first-child .chat-card__body { min-block-size: 2200px; }",
        });
        await assertMasonry(2);
        const grown = await firstCard.boundingBox();
        assert.ok(
          grown && grown.height > 2200,
          "Late content can exceed 2000px without overlapping cards",
        );
        await growth.evaluate((style) => {
          if (!(style instanceof HTMLStyleElement))
            throw new Error("Missing synthetic growth stylesheet");
          style.remove();
        });
        await assertMasonry(2);
        const projectSaved = masonryPage.waitForResponse((response) => {
          if (
            new URL(response.url()).pathname !== "/expansion" ||
            response.request().method() !== "POST"
          )
            return false;
          const body: unknown = response.request().postDataJSON();
          const parsed = z
            .object({ projects: z.array(z.string()) })
            .safeParse(body);
          return parsed.success && parsed.data.projects.includes("masonry");
        });
        await masonryPage
          .getByRole("button", {
            name: "Collapse Synthetic masonry",
            exact: true,
          })
          .click();
        await projectSaved;
        await masonryPage.reload();
        await masonryPage
          .getByRole("button", {
            name: "Expand Synthetic masonry",
            exact: true,
          })
          .waitFor();
        assert.equal(await cards.isVisible(), false);
        await masonryPage
          .getByRole("button", {
            name: "Expand Synthetic masonry",
            exact: true,
          })
          .click();
        await assertMasonry(2);
        await masonryPage
          .getByRole("button", { name: "Collapse all", exact: true })
          .click();
        assert.equal(
          await cards.locator(".chat-card__body:visible").count(),
          0,
        );
        await assertMasonry(2);
        await masonryPage
          .getByRole("button", { name: "Expand all", exact: true })
          .click();
        assert.equal(
          await cards.locator(".chat-card__body:visible").count(),
          12,
        );
        await assertMasonry(2);
        await masonryPage.getByRole("searchbox").fill("paired");
        assert.equal(await cards.locator(".chat-card").count(), 2);
        const pairedWidth = await cards.evaluate((list) => {
          const first = list.firstElementChild;
          if (!first) throw new Error("Missing paired card");
          return {
            available: list.getBoundingClientRect().width,
            card: first.getBoundingClientRect().width,
            gap: Number.parseFloat(getComputedStyle(list).columnGap),
          };
        });
        assert.ok(
          Math.abs(
            pairedWidth.card * 2 + pairedWidth.gap - pairedWidth.available,
          ) <= 1,
          "Two-card groups must fill two equal columns",
        );
        await masonryPage.getByRole("searchbox").fill("Masonry chat 0");
        assert.equal(await cards.locator(".chat-card").count(), 1);
        assert.equal(
          await cards.evaluate(
            (list) =>
              list.firstElementChild?.getBoundingClientRect().width ===
              list.getBoundingClientRect().width,
          ),
          true,
          "A single card must fill the group's available width",
        );
        await masonryPage.getByRole("searchbox").fill("");
        for (const width of [
          5120, 3840, 2560, 1920, 1440, 1167, 1108, 1107, 1024, 600, 320, 1440,
        ]) {
          await masonryPage.setViewportSize({ width, height: 900 });
          const containerWidth = await cards.evaluate(
            (list) => list.clientWidth,
          );
          await assertMasonry(
            Math.max(1, Math.floor((containerWidth + 20) / 532)),
          );
          if (width >= 1108) {
            const wrapping = await cards
              .locator(".chat-card__heading > a, .pull-request-panel__link")
              .evaluateAll((links) =>
                links.map((link) => {
                  const range = document.createRange();
                  range.selectNodeContents(link);
                  const measure = link.cloneNode(true) as HTMLElement;
                  measure.style.setProperty("position", "absolute");
                  measure.style.setProperty("visibility", "hidden");
                  measure.style.setProperty("white-space", "nowrap");
                  link.after(measure);
                  const naturalWidth = measure.getBoundingClientRect().width;
                  measure.remove();
                  return {
                    text: link.textContent,
                    naturalWidth,
                    width: link.getBoundingClientRect().width,
                    cardWidth:
                      link.closest(".chat-card")?.getBoundingClientRect()
                        .width ?? 0,
                    lines: new Set(
                      [...range.getClientRects()].map((rect) =>
                        Math.round(rect.top),
                      ),
                    ).size,
                  };
                }),
              );
            for (const link of wrapping)
              assert.ok(
                link.lines <=
                  (link.cardWidth < 640
                    ? Math.ceil(link.naturalWidth / link.width) + 1
                    : 2),
                `Card titles must wrap readably at ${String(width)}px (${String(link.lines)} lines, ${String(link.naturalWidth)}px text in ${String(link.width)}px link, ${String(link.cardWidth)}px card): ${link.text}`,
              );
          }
        }
        await masonryPage.emulateMedia({
          colorScheme: "dark",
          reducedMotion: "reduce",
          forcedColors: "active",
        });
        await assertMasonry(2);
        await masonryPage.evaluate(() => {
          document.documentElement.style.zoom = "200%";
        });
        await assertMasonry(1);
      } finally {
        await masonryPage.close();
      }
      const lifecyclePage = await browser.newPage();
      let releaseGithub = () => {};
      const githubGate = new Promise<void>((resolve) => {
        releaseGithub = resolve;
      });
      await lifecyclePage.route("**/github-activity", async (route) => {
        await githubGate;
        await route.fulfill({
          json: {
            scope: "account",
            sources: [
              {
                login: "synthetic",
                url: "https://example.test/org",
                days: [{ date: "2026-01-01", count: 1 }],
              },
            ],
          },
        });
      });
      await lifecyclePage.route("**/state", (route) =>
        route.fulfill({
          json: {
            ...syntheticSnapshot,
            autoRefreshEnabled: true,
            updatedAt: new Date().toISOString(),
          },
        }),
      );
      await lifecyclePage.goto(opened.url);
      assert.equal(
        openedSchema.parse(
          await canvas.open({
            instanceId: "browser-lifecycle",
            input: { dashboardId: "synthetic" },
          }),
        ).url,
        opened.url,
      );
      await canvas.onClose({ instanceId: "browser-lifecycle" });
      const liveResponse = await lifecyclePage.waitForResponse(
        (response) => new URL(response.url()).pathname === "/activity",
      );
      assert.equal(liveResponse.status(), 200);
      await lifecyclePage
        .locator(".chat-card__subtitle")
        .filter({ hasText: /^Working$/ })
        .first()
        .waitFor();
      const workingCard = lifecyclePage
        .locator(".chat-card")
        .filter({ has: lifecyclePage.getByText("Working", { exact: true }) })
        .first();
      const assertActivityGeometry = async () => {
        // Measure all activity controls in the same layout frame.
        const geometry = await workingCard.evaluate((card) => {
          const bounds = (selector: string) => {
            const element = card.querySelector(selector);
            if (!element)
              throw new Error(`Missing activity geometry target: ${selector}`);
            const { x, y, width, height } = element.getBoundingClientRect();
            return { x, y, width, height };
          };
          return {
            indicator: bounds('.chat-card__heading [role="progressbar"]'),
            titleLink: bounds(".chat-card__heading .chat-card__link"),
            subtitle: bounds(".chat-card__subtitle"),
            action: bounds(".chat-card__summary-action"),
            copyAction: bounds(".copy-pr-link .action-button"),
          };
        });
        const { indicator, titleLink, subtitle, action, copyAction } = geometry;
        assert.ok(
          Math.abs(
            indicator.y +
              indicator.height / 2 -
              (titleLink.y + titleLink.height / 2),
          ) < 1,
          "Activity indicator and chat title must be vertically centered",
        );
        assert.ok(
          Math.abs(
            titleLink.y + titleLink.height / 2 - (action.y + action.height / 2),
          ) < 1 &&
            Math.abs(
              action.x + action.width - (copyAction.x + copyAction.width),
            ) < 1,
          `Chat action must align with the title and PR copy action: ${JSON.stringify(geometry)}`,
        );
        assert.ok(
          subtitle.y - (titleLink.y + titleLink.height) < 12,
          `Activity label gap must be under 12px: ${JSON.stringify(geometry)}`,
        );
        return geometry;
      };
      const beforeContributions = await assertActivityGeometry();
      const githubLoaded = lifecyclePage.waitForResponse("**/github-activity");
      releaseGithub();
      await githubLoaded;
      const afterContributions = await assertActivityGeometry();
      assert.ok(
        Math.abs(
          afterContributions.subtitle.y - beforeContributions.subtitle.y,
        ) < 1,
        "Loading Contributions below the chats must not move the chat cards",
      );
      const contributions = lifecyclePage.locator("#overview");
      const adoSource = contributions.getByRole("checkbox", {
        name: "Azure DevOps",
        exact: true,
      });
      const githubSource = contributions.getByRole("checkbox", {
        name: "GitHub",
        exact: true,
      });
      assert.equal(await adoSource.isChecked(), true);
      assert.equal(await githubSource.isChecked(), true);
      const contributionViewport = lifecyclePage.viewportSize();
      assert.ok(contributionViewport);
      for (const width of [320, 640, 1136]) {
        await lifecyclePage.setViewportSize({ width, height: 900 });
        for (const [ado, github] of [
          [true, true],
          [true, false],
          [false, true],
          [false, false],
        ]) {
          await adoSource.setChecked(ado);
          await githubSource.setChecked(github);
          assert.equal(
            await contributions.locator(".activity-calendar").count(),
            Number(ado || github),
          );
          const overflow = await contributions.evaluate((element) =>
            [element, ...element.querySelectorAll("*")]
              .filter(
                (child) =>
                  !child.classList.contains("u-visually-hidden") &&
                  child.scrollWidth > child.clientWidth + 1,
              )
              .map((child) => ({
                tag: child.tagName,
                class: child.getAttribute("class"),
                width: child.clientWidth,
                scroll: child.scrollWidth,
              })),
          );
          assert.deepEqual(
            overflow,
            [],
            `Contributions must not scroll horizontally at ${String(width)}px, ADO=${String(ado)}, GitHub=${String(github)}`,
          );
        }
      }
      await adoSource.check();
      await githubSource.uncheck();
      const todayUtc = new Date().toISOString().slice(0, 10);
      await contributions
        .getByRole("button", {
          name: `${todayUtc}: 1 contributions (UTC)`,
          exact: true,
        })
        .waitFor();
      await githubSource.check();
      await lifecyclePage.setViewportSize(contributionViewport);
      for (const selector of [
        ".conversation-list__group-link",
        ".chat-card__heading .chat-card__link",
        ".pull-request-panel__link",
      ]) {
        const link = lifecyclePage.locator(selector).first();
        await link.hover();
        assert.equal(
          await link.evaluate(
            (element) => getComputedStyle(element).textDecorationLine,
          ),
          "none",
          `${selector} must not be underlined on hover`,
        );
      }
      const chatTitleSize = await lifecyclePage
        .locator(".chat-card__heading")
        .first()
        .evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).fontSize),
        );
      const rootSize = await lifecyclePage.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
      assert.ok(
        chatTitleSize > rootSize,
        "Chat titles must be larger than 1rem",
      );
      assert.equal(
        await lifecyclePage
          .getByRole("alert")
          .filter({ hasText: "local dashboard connection" })
          .count(),
        0,
      );
      await lifecyclePage.close();
      const expansionPage = await browser.newPage();
      await expansionPage.goto(opened.url);
      const projectToggle = expansionPage
        .locator(".conversation-list__group-toggle")
        .first();
      const chatToggle = expansionPage.locator(".chat-card__collapse").first();
      await chatToggle.waitFor();
      const toggleAppearance = (element: Element) => {
        const style = getComputedStyle(element);
        const icon = element.querySelector("svg");
        if (!icon) throw new Error("Disclosure toggle icon is missing.");
        const iconStyle = getComputedStyle(icon);
        return {
          button: [
            "inline-size",
            "block-size",
            "padding",
            "border-width",
            "border-radius",
            "background-color",
            "color",
          ].map((property) => style.getPropertyValue(property)),
          icon: ["inline-size", "block-size", "fill"].map((property) =>
            iconStyle.getPropertyValue(property),
          ),
          path: icon.querySelector("path")?.getAttribute("d"),
        };
      };
      for (const colorScheme of ["light", "dark"] as const) {
        await expansionPage.emulateMedia({ colorScheme });
        for (const hovered of [false, true]) {
          await expansionPage.mouse.move(0, 0);
          if (hovered) await chatToggle.hover();
          const chatAppearance = await chatToggle.evaluate(toggleAppearance);
          await expansionPage.mouse.move(0, 0);
          if (hovered) await projectToggle.hover();
          assert.deepEqual(
            await projectToggle.evaluate(toggleAppearance),
            chatAppearance,
            `Project and chat toggles match in ${colorScheme} mode, hover=${String(hovered)}`,
          );
        }
      }
      const chatSaved = expansionPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/expansion" &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await chatToggle.click();
      await chatSaved;
      const collapsedPath = await chatToggle.locator("path").getAttribute("d");
      const projectSaved = expansionPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/expansion" &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await projectToggle.focus();
      await expansionPage.keyboard.press("Enter");
      await projectSaved;
      assert.equal(
        await projectToggle.locator("path").getAttribute("d"),
        collapsedPath,
      );
      await expansionPage.reload();
      await projectToggle.waitFor();
      await expansionPage.waitForFunction(
        () =>
          document
            .querySelector(".conversation-list__group-toggle")
            ?.getAttribute("aria-expanded") === "false",
      );
      const projectRestored = expansionPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/expansion" &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await projectToggle.click();
      await projectRestored;
      await chatToggle.waitFor();
      assert.equal(await chatToggle.getAttribute("aria-expanded"), "false");
      const chatRestored = expansionPage.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/expansion" &&
          response.request().method() === "POST" &&
          response.status() === 200,
      );
      await chatToggle.click();
      await chatRestored;
      await expansionPage.close();
      const relatedPage = await browser.newPage();
      await relatedPage.route("**/state", (route) =>
        route.fulfill({
          json: {
            ...syntheticSnapshot,
            groups: [
              { ...syntheticSnapshot.groups[0], chats: [chat, recreatedChat] },
            ],
          },
        }),
      );
      await relatedPage.goto(opened.url);
      const relatedLink = relatedPage
        .locator(".chat-card__related-chats")
        .getByRole("link", {
          name: "Synthetic conversation (session: recreated-chat)",
        });
      await relatedLink.waitFor();
      assert.equal(await relatedLink.getAttribute("href"), recreatedChat.url);
      assert.equal(await relatedPage.locator(".chat-card").count(), 2);
      const relatedPosition = await relatedLink.evaluate((element) => {
        const card = element.closest(".chat-card");
        const activity = card?.querySelector(".chat-card__subtitle");
        const related = element.closest(".chat-card__related-chats");
        if (!activity || !related) throw new Error("Missing card activity");
        const activityBox = activity.getBoundingClientRect();
        const relatedBox = related.getBoundingClientRect();
        return {
          leftDifference: Math.abs(relatedBox.left - activityBox.left),
          activityGap: relatedBox.top - activityBox.bottom,
        };
      });
      assert.ok(relatedPosition.leftDifference < 1);
      assert.ok(
        relatedPosition.activityGap >= 0 && relatedPosition.activityGap <= 8,
      );
      assert.equal(
        await relatedLink.evaluate(
          (element) => getComputedStyle(element).textDecorationLine,
        ),
        "none",
      );
      await relatedLink.hover();
      assert.equal(
        await relatedLink.evaluate(
          (element) => getComputedStyle(element).textDecorationLine,
        ),
        "underline",
      );
      await relatedLink.focus();
      assert.notEqual(
        await relatedLink.evaluate(
          (element) => getComputedStyle(element).outlineStyle,
        ),
        "none",
      );
      await relatedPage.close();
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(opened.url);
      assert.equal(await page.title(), "GitHub Copilot Radar");
      const microsoftSignIn = page
        .getByRole("navigation", { name: "Page navigation" })
        .getByRole("group", { name: "Microsoft sign-in" });
      const signInButton = microsoftSignIn.getByRole("button", {
        name: "Sign in to Microsoft",
      });
      await signInButton.waitFor();
      assert.equal(
        await signInButton.isDisabled(),
        false,
        "Sign-in must be available with the shared registration enabled",
      );
      await signInButton.focus();
      await page.locator("#workTooltip").waitFor();
      assert.match(
        await page.locator("#workTooltip").innerText(),
        /does not reconnect a disconnected MCP server/,
      );
      await signInButton.blur();
      await page
        .getByRole("navigation", { name: "Page navigation" })
        .getByRole("link", { name: "Radar", exact: true })
        .waitFor();
      const nav = page.getByRole("navigation", { name: "Page navigation" });
      assert.deepEqual(
        await page
          .locator("main > section")
          .evaluateAll((sections) => sections.map((section) => section.id)),
        ["chats", "work", "overview"],
      );
      assert.deepEqual(await nav.locator("ul a").allTextContents(), [
        "Projects & Sessions",
        "Work Items",
        "Contributions",
      ]);
      assert.equal(
        await nav
          .getByRole("link", { name: "Radar", exact: true })
          .getAttribute("href"),
        "#chats",
      );
      await nav
        .getByRole("button", { name: "Refresh now", exact: true })
        .waitFor();
      await nav.getByRole("switch").waitFor();
      const autoRefresh = nav.getByRole("switch", {
        name: "Automatic refresh",
      });
      await autoRefresh.focus();
      const refreshHelp = page.getByRole("tooltip");
      await refreshHelp.waitFor();
      assert.match(await refreshHelp.innerText(), /Last dashboard refresh:/);
      assert.match(await refreshHelp.innerText(), /one PR per minute/);
      assert.equal(
        await autoRefresh.getAttribute("aria-describedby"),
        "workTooltip",
      );
      await page.keyboard.press("Escape");
      await assertCount(refreshHelp, 0);
      await autoRefresh.hover();
      await refreshHelp.waitFor();
      await refreshHelp.hover();
      assert.equal(await refreshHelp.isVisible(), true);
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT.replace(".png", "-tooltip.png"),
        });
      await page.keyboard.press("Escape");
      await assertCount(refreshHelp, 0);
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const requested = page.locator('[data-signal="requested"] summary');
        await requested.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        await requested.focus();
        const richTip = page.locator("#workTooltip");
        await richTip.waitFor();
        const bounds = await richTip.boundingBox();
        assert.ok(
          bounds &&
            bounds.width >= Math.min(360, width - 24) - 1 &&
            bounds.x >= 0 &&
            bounds.x + bounds.width <= width,
          "Rich evidence must have readable width and fit the viewport",
        );
        assert.equal(
          await richTip.evaluate((element) =>
            [
              ...element.querySelectorAll(".evidence-tooltip__field-value"),
            ].every((field) => field.scrollWidth <= field.clientWidth + 1),
          ),
          true,
          "Rich evidence fields must wrap without horizontal clipping",
        );
        await page.keyboard.press("Escape");
        await requested.blur();
      }
      await page.setViewportSize({ width: 1280, height: 720 });
      assert.equal(await page.locator("#pr-setup").count(), 0);
      assert.equal(await page.locator(".portfolio-chart").count(), 0);
      assert.equal(
        await page.getByRole("heading", { level: 1 }).innerText(),
        "Radar",
      );
      assert.equal(
        await page
          .locator("main")
          .innerText()
          .then((text) => text.includes("Last dashboard refresh:")),
        false,
      );
      await nav.locator("img").evaluate(async (image) => {
        if (!(image instanceof HTMLImageElement))
          throw new Error("The Radar navigation icon must be an image.");
        await image.decode();
        if (!image.complete || image.naturalWidth !== 64)
          throw new Error("The bundled Radar navigation icon did not decode.");
      });
      const projectsLink = nav.getByRole("link", {
        name: "Projects & Sessions",
        exact: true,
      });
      await projectsLink.focus();
      await page.keyboard.press("Enter");
      await projectsLink
        .and(nav.locator('[aria-current="location"]'))
        .waitFor();
      await page
        .locator("#chats")
        .getByRole("group", {
          name: "Projects / coordination groups",
        })
        .waitFor();
      const workItemsLink = nav.getByRole("link", {
        name: "Work Items",
        exact: true,
      });
      await workItemsLink.click();
      await workItemsLink
        .and(nav.locator('[aria-current="location"]'))
        .waitFor();
      const sprint = page
        .locator("#work")
        .getByRole("region", { name: "Synthetic sprint · Synthetic team" });
      assert.match(await sprint.innerText(), /3\/14\s+working days remaining/);
      assert.match(await sprint.innerText(), /36[.,]5 of 20 h.*Over capacity/);
      const contributionsLink = nav.getByRole("link", {
        name: "Contributions",
        exact: true,
      });
      await contributionsLink.focus();
      await page.keyboard.press("Enter");
      await contributionsLink
        .and(nav.locator('[aria-current="location"]'))
        .waitFor();
      await page.getByRole("region", { name: "Contributions" }).waitFor();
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
      const assertTargetSizes = async () => {
        const undersizedTargets = await page
          .locator('button, summary, [role="button"], .group-selector__option')
          .evaluateAll((elements) =>
            elements.flatMap((element) => {
              const rect = element.getBoundingClientRect();
              if (!rect.width || !rect.height) return [];
              return rect.width < 24 || rect.height < 24
                ? [
                    {
                      tag: element.tagName,
                      label: element.getAttribute("aria-label"),
                      className: element.getAttribute("class"),
                      width: rect.width,
                      height: rect.height,
                    },
                  ]
                : [];
            }),
          );
        assert.deepEqual(
          undersizedTargets,
          [],
          "Visible buttons, disclosures and checkbox labels must be at least 24 by 24 CSS pixels",
        );
      };
      await assertTargetSizes();
      const calendarDays = page.locator(
        '[aria-label="Combined contributions calendar"] button',
      );
      assert.ok((await calendarDays.count()) >= 2);
      for (const index of [0, 1]) {
        const day = calendarDays.nth(index);
        await day.click({ position: { x: 2, y: 2 } });
        assert.equal(await day.getAttribute("aria-pressed"), "true");
      }
      const copyCard = page.locator(".chat-card").first();
      const copyButton = copyCard.getByRole("button", {
        name: "Copy PR link",
        exact: true,
      });
      const copyStatus = copyCard.locator('.copy-pr-link [role="status"]');
      const prHref = await copyCard
        .locator(".pull-request-panel__link")
        .getAttribute("href");
      assert.ok(prHref);
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"], {
          origin: new URL(opened.url).origin,
        });
      await copyButton.focus();
      await page.keyboard.press("Enter");
      await page.getByText("PR link copied.", { exact: true }).waitFor();
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        prHref,
        "The real browser clipboard must contain the selected PR URL, not a chat or dashboard URL",
      );
      // Playwright accumulates grants; reset before explicitly denying writes.
      await page.context().clearPermissions();
      await page.context().grantPermissions([], {
        origin: new URL(opened.url).origin,
      });
      await copyButton.click();
      await copyStatus.filter({ hasText: "Could not copy PR link:" }).waitFor();
      assert.match(await copyStatus.innerText(), /copy the PR link manually/);
      assert.equal(await copyButton.isEnabled(), true);
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"], {
          origin: new URL(opened.url).origin,
        });
      await copyButton.click();
      await page.getByText("PR link copied.", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      const cardTypography = await page
        .locator(".signal-tile")
        .first()
        .evaluate((element) => {
          const label = element.querySelector(".signal-tile__label");
          const status = element.querySelector(".signal-tile__status");
          const summary = element.querySelector(".signal-tile__summary");
          if (!label || !status || !summary)
            throw new Error("Missing signal typography");
          const labelStyle = getComputedStyle(label),
            statusStyle = getComputedStyle(status);
          return {
            labelSize: Number.parseFloat(labelStyle.fontSize),
            statusSize: Number.parseFloat(statusStyle.fontSize),
            labelLeading:
              Number.parseFloat(labelStyle.lineHeight) /
              Number.parseFloat(labelStyle.fontSize),
            statusLeading:
              Number.parseFloat(statusStyle.lineHeight) /
              Number.parseFloat(statusStyle.fontSize),
            gap: Number.parseFloat(getComputedStyle(summary).rowGap),
            padding: Number.parseFloat(getComputedStyle(element).paddingTop),
          };
        });
      assert.ok(
        cardTypography.labelSize >= 13 && cardTypography.statusSize >= 14,
      );
      assert.ok(
        cardTypography.labelLeading >= 1.45 &&
          cardTypography.statusLeading >= 1.45,
      );
      assert.ok(cardTypography.gap >= 8 && cardTypography.padding >= 16);
      assert.equal(
        await page.locator('[data-signal="build"] .person-avatar').count(),
        0,
        "Comment portraits must not create phantom rows in other signals",
      );
      const mosaicBug = page.locator(".work-link--mosaic.work-link--bug");
      await mosaicBug.waitFor();
      assert.match(
        (await mosaicBug.getAttribute("aria-label")) || "",
        /Synthetic work item/,
      );
      assert.deepEqual(
        await mosaicBug.locator(".work-link__title").evaluate((element) => ({
          ellipsis: getComputedStyle(element).textOverflow,
          clipped: element.scrollWidth > element.clientWidth,
        })),
        { ellipsis: "ellipsis", clipped: true },
      );
      assert.ok(
        (await mosaicBug
          .locator(".work-link__title")
          .evaluate((element) => element.getBoundingClientRect().width)) >= 92,
        "ADO mosaic titles have additional visible space",
      );
      assert.equal(
        await mosaicBug.locator("svg.work-link__work-icon").count(),
        1,
      );
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        const palette = await mosaicBug.evaluate((element) => {
          const identity = element.querySelector(".work-link__number");
          const estimate = element.querySelector("strong");
          const icon = element.querySelector(".work-link__work-icon");
          if (!identity || !estimate || !icon)
            throw new Error("Missing central label elements");
          return {
            number: getComputedStyle(identity).color,
            estimate: getComputedStyle(estimate).color,
            neutral: getComputedStyle(document.body).color,
            icon: getComputedStyle(icon).color,
            border: getComputedStyle(element).borderTopColor,
          };
        });
        assert.equal(
          palette.number,
          palette.neutral,
          "The central ID uses readable neutral text",
        );
        assert.equal(
          palette.estimate,
          palette.neutral,
          "The central estimate uses readable neutral text",
        );
        assert.equal(
          palette.icon,
          "rgb(207, 34, 46)",
          "The bug icon retains its red identity",
        );
        assert.equal(
          palette.border,
          palette.icon,
          "The bug label retains its red outline",
        );
      }
      await page.emulateMedia({ colorScheme: "light" });
      assert.equal(await page.locator(".chat-card__title").count(), 1);
      await page
        .getByRole("button", { name: "Update estimates", exact: true })
        .click();
      await page.getByRole("dialog").waitFor();
      await assertTargetSizes();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /Synthetic conversation/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(await page.locator("dialog[open]").count(), 0);
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") ===
          "Update estimates",
      );
      const work = page.locator(".work-mosaic .work-link");
      await page.mouse.move(0, 0);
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
        const conflict = page.locator(".pull-request-panel__warning");
        assert.equal(
          await conflict
            .locator(".pull-request-panel__warning-icon")
            .evaluate((element) => getComputedStyle(element).color),
          colors.color,
        );
        assert.equal(
          await conflict
            .locator(".pull-request-panel__warning-text")
            .evaluate((element) => getComputedStyle(element).color),
          colors.color,
        );
        assert.equal(
          await conflict
            .getByRole("button", {
              name: "Ask agent to fix merge conflicts for PR #1",
            })
            .evaluate((element) => getComputedStyle(element).color),
          colors.color,
        );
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
      assert.equal(await page.locator("dialog[open]").count(), 0);
      const reviewAction = page.getByRole("button", {
        name: "Ask agent to address review feedback for PR #1",
      });
      await reviewAction.click();
      const feedbackSent = globalThis.__radarFeedbackMock.sent;
      assert.match(
        await page.getByRole("dialog").innerText(),
        /include replies/,
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      assert.equal(await page.locator("dialog[open]").count(), 0);
      assert.equal(
        await reviewAction.evaluate(
          (element) => element === document.activeElement,
        ),
        true,
        "Cancelling review feedback restores focus",
      );
      assert.equal(globalThis.__radarFeedbackMock.sent, feedbackSent);
      globalThis.__radarFeedbackMock.head = "b".repeat(40);
      await reviewAction.click();
      await page
        .getByRole("button", { name: "Send request", exact: true })
        .click();
      await page.getByRole("button", { name: "Close", exact: true }).waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /The PR revision changed/,
      );
      assert.equal(globalThis.__radarFeedbackMock.sent, feedbackSent);
      await page.getByRole("button", { name: "Close", exact: true }).click();
      globalThis.__radarFeedbackMock.head = "a".repeat(40);
      await reviewAction.click();
      await page
        .getByRole("button", { name: "Send request", exact: true })
        .click();
      await page.getByRole("button", { name: "Close", exact: true }).waitFor();
      assert.match(
        await page.getByRole("dialog").innerText(),
        /does not mean feedback was addressed or threads were resolved/,
      );
      assert.equal(globalThis.__radarFeedbackMock.sent, feedbackSent + 1);
      await page.getByRole("button", { name: "Close", exact: true }).click();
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
      const originalViewport = page.viewportSize();
      if (!originalViewport) throw new Error("Missing browser viewport");
      await page.setViewportSize({ width: 360, height: 800 });
      assert.equal(
        await mosaicBug.evaluate((element) => {
          const label = element.getBoundingClientRect();
          const mosaic = element
            .closest(".work-mosaic__grid")
            ?.getBoundingClientRect();
          if (!mosaic) throw new Error("Missing work mosaic bounds");
          return (
            label.left >= mosaic.left &&
            label.right <= mosaic.right &&
            document.documentElement.scrollWidth <= window.innerWidth
          );
        }),
        true,
        "The wider label stays inside the mosaic on a narrow viewport",
      );
      await page.setViewportSize(originalViewport);
      const headerPage = await browser.newPage({
        viewport: { width: 1280, height: 900 },
      });
      try {
        for (const provider of ["azure-devops", "github"]) {
          for (const titleText of [
            "Short PR title",
            "A wrapped pull request title that keeps its provider icon, status badge and copy control at the top of the header ".repeat(
              3,
            ),
          ]) {
            await headerPage.route("**/state", (route) =>
              route.fulfill({
                json: {
                  ...syntheticSnapshot,
                  rows: syntheticSnapshot.rows.slice(0, 1).map((row) => ({
                    ...row,
                    title: titleText,
                    status: "Active",
                    scope: { ...row.scope, provider },
                  })),
                },
              }),
            );
            await headerPage.goto(opened.url);
            const title = headerPage.locator(".pull-request-panel__title");
            await title.waitFor();
            const titleBounds = await title.boundingBox();
            const linkBounds = await title
              .locator(".pull-request-panel__link")
              .boundingBox();
            assert.ok(titleBounds && linkBounds);
            const gaps = await title.evaluate((element) => {
              const box = element.getBoundingClientRect();
              const children = [...element.children].map((child) =>
                child.getBoundingClientRect(),
              );
              return {
                before:
                  Math.min(...children.map((child) => child.top)) - box.top,
                after:
                  box.bottom -
                  Math.max(...children.map((child) => child.bottom)),
              };
            });
            assert.ok(
              Math.abs(gaps.before - gaps.after) <= 1,
              "The PR header has equal space above and below its content",
            );
            const copy = title.locator(".copy-pr-link");
            const copyBounds = await copy.boundingBox();
            const copyButtonBounds = await copy
              .getByRole("button")
              .boundingBox();
            assert.ok(copyBounds && copyButtonBounds);
            assert.ok(
              Math.abs(
                copyBounds.x +
                  copyBounds.width -
                  copyButtonBounds.x -
                  copyButtonBounds.width,
              ) <= 1,
              "Empty copy feedback adds no trailing gap to the control",
            );
            if (titleText !== "Short PR title")
              assert.ok(
                linkBounds.height > 40,
                `${provider} regression fixture has a multiline title`,
              );
            for (const selector of [
              ".pull-request-panel__provider-icon",
              ".pull-request-panel__badge",
              ".copy-pr-link",
            ]) {
              const bounds = await title.locator(selector).boundingBox();
              assert.ok(bounds);
              assert.ok(
                Math.abs(bounds.y - linkBounds.y) <= 1,
                `${provider} ${selector} is top-aligned with the header`,
              );
            }
            await headerPage.unroute("**/state");
          }
        }
      } finally {
        await headerPage.close();
      }
      const tabsPage = await browser.newPage();
      try {
        await tabsPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              rows: Array.from({ length: 6 }, (_, index) => ({
                ...syntheticSnapshot.rows[0],
                id: index + 10,
                url: `https://example.test/pr/${String(index + 10)}`,
                title: "A long pull request title for wrapping tab navigation",
                status: index === 1 ? "Draft" : "Active",
              })),
            },
          }),
        );
        await tabsPage.goto(opened.url);
        const tabs = tabsPage.getByRole("tablist");
        await tabs.waitFor();
        const firstTab = tabs.getByRole("tab").first();
        const draftTab = tabs.getByRole("tab").nth(1);
        assert.match(
          (await firstTab.getAttribute("aria-label")) || "",
          /^Active/,
        );
        assert.match(
          (await draftTab.getAttribute("aria-label")) || "",
          /^Draft/,
        );
        assert.notEqual(
          await firstTab
            .locator(".pull-request-tabs__dot")
            .evaluate((element) => getComputedStyle(element).backgroundColor),
          await draftTab
            .locator(".pull-request-tabs__dot")
            .evaluate((element) => getComputedStyle(element).backgroundColor),
          "Lifecycle status, not readiness signals, determines the tab dot",
        );
        await firstTab.focus();
        assert.equal(
          await firstTab.evaluate((element) =>
            element.matches(":focus-visible"),
          ),
          true,
        );
        const focused = await firstTab.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            outlineStyle: style.outlineStyle,
            outlineWidth: style.outlineWidth,
            borderBottomStyle: style.borderBottomStyle,
            borderBottomColor: style.borderBottomColor,
            borderRightWidth: style.borderRightWidth,
          };
        });
        assert.equal(focused.outlineStyle, "solid");
        assert.equal(focused.outlineWidth, "2px");
        assert.equal(focused.borderBottomStyle, "solid");
        assert.equal(focused.borderRightWidth, "0px");
        await tabsPage.emulateMedia({ forcedColors: "active" });
        const forcedColors = await firstTab.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            border: style.borderBottomColor,
            outline: style.outlineStyle,
          };
        });
        assert.notEqual(forcedColors.border, "rgba(0, 0, 0, 0)");
        assert.equal(forcedColors.outline, "solid");
        await tabsPage.emulateMedia({ forcedColors: "none" });
        const card = tabsPage
          .locator(".chat-card")
          .filter({ has: tabsPage.locator(".pull-request-tabs") });
        const collapse = card.locator(".chat-card__collapse");
        for (const expanded of [true, false]) {
          assert.equal(
            await collapse.getAttribute("aria-expanded"),
            String(expanded),
          );
          for (const hovered of [false, true]) {
            if (hovered) await collapse.hover();
            else
              await card.locator(".chat-card__title .chat-card__link").hover();
            assert.equal(
              await collapse.evaluate((element) => element.matches(":hover")),
              hovered,
            );
            const alignment = await card.evaluate((element) => {
              const triangle = element.querySelector(
                ".disclosure-toggle__icon path",
              );
              const title = element.querySelector(".chat-card__title");
              const button = element.querySelector(".chat-card__collapse");
              if (!triangle || !title || !button)
                throw new Error("Missing card heading controls");
              const triangleBounds = triangle.getBoundingClientRect();
              const buttonBounds = button.getBoundingClientRect();
              return {
                inset: Math.abs(
                  triangle.getBoundingClientRect().left -
                    title.getBoundingClientRect().left,
                ),
                center: Math.abs(
                  triangleBounds.left +
                    triangleBounds.width / 2 -
                    buttonBounds.left -
                    buttonBounds.width / 2,
                ),
              };
            });
            assert.ok(
              alignment.inset <= 1,
              "The collapse triangle itself aligns with the content inset, with and without hover",
            );
            assert.ok(
              alignment.center <= 1,
              "The collapse triangle remains centered inside its full button target",
            );
          }
          await collapse.click();
        }
        for (const width of [1280, 640, 360]) {
          await tabsPage.setViewportSize({ width, height: 900 });
          for (const zoom of [1, 2]) {
            await tabsPage.evaluate((value) => {
              document.documentElement.style.zoom = String(value);
            }, zoom);
            const layout = await tabs.evaluate((element) => {
              const card = element.closest(".chat-card");
              if (!(card instanceof HTMLElement))
                throw new Error("Missing PR tab card");
              const bounds = element.getBoundingClientRect();
              const cardBounds = card.getBoundingClientRect();
              const scale = cardBounds.width / card.offsetWidth;
              const style = getComputedStyle(card);
              return {
                leftInset:
                  bounds.left -
                  cardBounds.left -
                  parseFloat(style.borderLeftWidth) * scale,
                rightInset:
                  cardBounds.right -
                  bounds.right -
                  parseFloat(style.borderRightWidth) * scale,
                overflow: element.scrollWidth > element.clientWidth,
                rows: new Set(
                  [...element.children].map(
                    (child) => child.getBoundingClientRect().top,
                  ),
                ).size,
                clipped: [...element.children].some(
                  (child) =>
                    child.getBoundingClientRect().right >
                    element.getBoundingClientRect().right + 1,
                ),
              };
            });
            assert.ok(
              Math.abs(layout.leftInset) <= 1 &&
                Math.abs(layout.rightInset) <= 1,
              "PR tabs extend to both card borders at every viewport and zoom",
            );
            assert.equal(
              layout.overflow,
              false,
              "PR tabs never need horizontal scrolling",
            );
            assert.equal(
              layout.clipped,
              false,
              "Every PR tab remains within the card",
            );
            if (width === 360)
              assert.ok(
                layout.rows > 1,
                "Narrow cards wrap their tabs into visible rows",
              );
            await tabs.getByRole("tab").first().press("End");
            assert.equal(
              await tabs.getByRole("tab").last().getAttribute("aria-selected"),
              "true",
            );
          }
        }
      } finally {
        await tabsPage.close();
      }
      const githubActionsPage = await browser.newPage();
      try {
        const githubRow = {
          ...syntheticSnapshot.rows[0],
          id: 42,
          title: "Synthetic GitHub PR",
          url: "https://github.com/synthetic/repo/pull/42",
          status: "Draft",
          mergeStatus: "Succeeded",
          scope: {
            provider: "github",
            account: "selected",
            organization: "synthetic",
            project: "repo",
            repository: "repo",
          },
          checks: Object.fromEntries(
            Object.entries(syntheticSnapshot.rows[0].checks).map(
              ([key, check]) => [
                key,
                { ...check, color: "green", text: "Verified" },
              ],
            ),
          ),
        };
        const writeGithubSnapshot = () =>
          writeFile(
            join(workspace, "radar-dashboards", "synthetic.json"),
            JSON.stringify({ ...syntheticSnapshot, rows: [githubRow] }),
          );
        globalThis.__radarGithubMock.draft = true;
        await writeGithubSnapshot();
        await githubActionsPage.goto(opened.url);
        await githubActionsPage
          .getByRole("button", { name: "Ready for review PR #42" })
          .click();
        const dialog = githubActionsPage.getByRole("dialog");
        assert.doesNotMatch(await dialog.innerText(), /Azure DevOps/);
        assert.equal(
          globalThis.__radarGithubMock.draft,
          true,
          "Opening confirmation never publishes",
        );
        await dialog
          .getByRole("button", { name: "Ready for review", exact: true })
          .click();
        await dialog
          .getByText("GitHub confirmed the pull request is ready for review.", {
            exact: false,
          })
          .waitFor();
        assert.equal(globalThis.__radarGithubMock.draft, false);
        await dialog
          .getByRole("button", { name: "Close", exact: true })
          .click();
        githubRow.status = "Active";
        await writeGithubSnapshot();
        await githubActionsPage.reload();
        await githubActionsPage
          .getByRole("button", { name: "Merge pull request PR #42" })
          .click();
        assert.match(await dialog.innerText(), /selected/);
        assert.match(await dialog.innerText(), /expected head SHA/);
        assert.notEqual(
          globalThis.__radarGithubMock.merged,
          true,
          "Opening confirmation never merges",
        );
        await dialog
          .getByRole("button", { name: "Merge pull request", exact: true })
          .click();
        await dialog
          .getByText("GitHub confirmed this pull request is merged.", {
            exact: false,
          })
          .waitFor();
        assert.equal(globalThis.__radarGithubMock.merged, true);
      } finally {
        await githubActionsPage.close();
        globalThis.__radarGithubMock.draft = false;
        globalThis.__radarGithubMock.merged = false;
        await writeFile(
          join(workspace, "radar-dashboards", "synthetic.json"),
          JSON.stringify(syntheticSnapshot),
        );
      }
      const completionPage = await browser.newPage({
        viewport: { width: 1280, height: 900 },
      });
      try {
        const writes: string[] = [];
        await completionPage.route("**/completion/prepare", (route) => {
          writes.push("prepare");
          return route.fulfill({
            json: {
              requestId: "11111111-1111-4111-8111-111111111111",
              identity: "Synthetic user",
              organization: "synthetic",
              project: "project",
              repository: "repo",
              strategy: "squash",
              title: "Synthetic change",
              id: 1,
              source: "refs/heads/source",
              target: "refs/heads/target",
              head: "a".repeat(40),
            },
          });
        });
        await completionPage.route("**/completion/complete", (route) => {
          writes.push("complete");
          return route.fulfill({ json: { status: "completed" } });
        });
        await completionPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              rows: syntheticSnapshot.rows.map((row) => ({
                ...row,
                mergeStatus: "succeeded",
                evidence: {
                  ...row.evidence,
                  requiredPoliciesPassed: true,
                  requiredPoliciesObservedAt: new Date().toISOString(),
                  requiredPoliciesHead: row.head,
                },
                checks: Object.fromEntries(
                  Object.entries(row.checks).map(([key, check]) => [
                    key,
                    { ...check, color: "green", text: "Verified" },
                  ]),
                ),
              })),
            },
          }),
        );
        await completionPage.goto(opened.url);
        const completion = completionPage.getByRole("button", {
          name: "Complete PR #1",
        });
        await completion.waitFor();
        assert.equal(await completion.isEnabled(), true);
        const title = completionPage.locator(".pull-request-panel__title");
        const titleBounds = await title.boundingBox();
        const buttonBounds = await completion.boundingBox();
        assert.ok(titleBounds && buttonBounds);
        assert.ok(
          buttonBounds.height >= 24 && buttonBounds.height < 44,
          "Complete is compact without losing its accessible target",
        );
        for (const selector of [
          ".pull-request-panel__provider-icon",
          ".pull-request-panel__badge",
          ".pull-request-panel__link",
          ".copy-pr-link",
        ]) {
          const bounds = await title.locator(selector).boundingBox();
          assert.ok(bounds);
          assert.ok(
            Math.abs(bounds.y - buttonBounds.y) <= 1,
            `${selector} is top-aligned with Complete`,
          );
        }
        assert.ok(
          Math.abs(
            titleBounds.x +
              titleBounds.width -
              buttonBounds.x -
              buttonBounds.width,
          ) < 24,
          "Completion is right-aligned with the PR title",
        );
        await completion.click();
        assert.match(
          await completionPage.getByRole("dialog").innerText(),
          /Synthetic user/,
        );
        assert.deepEqual(writes, ["prepare"]);
        await completionPage
          .getByRole("button", { name: "Complete PR", exact: true })
          .click();
        await completionPage
          .getByText("Azure DevOps now reports this PR completed.", {
            exact: true,
          })
          .waitFor();
        assert.deepEqual(writes, ["prepare", "complete"]);
        await completionPage
          .getByRole("button", { name: "Close", exact: true })
          .click();
        await completionPage.setViewportSize({ width: 320, height: 900 });
        assert.equal(
          await completionPage.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
          true,
          "The completion title row reflows on a narrow screen",
        );
      } finally {
        await completionPage.close();
      }
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT,
          fullPage: true,
        });
      if (process.env.RADAR_SCREENSHOT) {
        await page.setViewportSize({ width: 600, height: 1000 });
        await page
          .locator(".chat-card")
          .first()
          .screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(".png", "-card.png"),
          });
        await page.emulateMedia({ colorScheme: "dark" });
        await page
          .locator(".chat-card")
          .first()
          .screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(
              ".png",
              "-card-dark.png",
            ),
          });
        await page.emulateMedia({ colorScheme: "light" });
        await page.setViewportSize({ width: 1280, height: 900 });
      }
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
      await assertTargetSizes();
      await page.evaluate(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
      });
      await page.mouse.move(0, 0);
      await nav
        .getByRole("button", { name: "Refresh now", exact: true })
        .focus();
      await refreshHelp.waitFor();
      assert.equal(await refreshHelp.locator("h3").innerText(), "Refresh now");
      const helpBounds = await refreshHelp.boundingBox();
      assert.ok(
        helpBounds &&
          helpBounds.x >= 0 &&
          helpBounds.x + helpBounds.width <= 390,
      );
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT.replace(
            ".png",
            "-narrow-tooltip.png",
          ),
        });
      await page.keyboard.press("Escape");
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        true,
        "The mobile page must not overflow horizontally",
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
      await autoRefresh.focus();
      await refreshHelp.waitFor();
      const zoomHelpBounds = await refreshHelp.boundingBox();
      assert.ok(
        zoomHelpBounds &&
          zoomHelpBounds.x >= 0 &&
          zoomHelpBounds.x + zoomHelpBounds.width <= 640,
        "Zoomed refresh help must fit the viewport: " +
          JSON.stringify(zoomHelpBounds),
      );
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        document.documentElement.style.zoom = "100%";
      });
      await page.setViewportSize({ width: 1280, height: 900 });
      const motionPage = await browser.newPage();
      motionPage.on("pageerror", (error) => errors.push(error.message));
      await motionPage.goto(opened.url);
      const motionNav = motionPage.getByRole("navigation", {
        name: "Page navigation",
      });
      const refreshed = motionPage.waitForResponse(
        (response) => new URL(response.url()).pathname === "/refresh",
      );
      await motionNav
        .getByRole("button", { name: "Refresh now", exact: true })
        .click();
      await refreshed;
      await motionNav
        .getByRole("button", { name: "Refresh now", exact: true })
        .waitFor();
      const working = motionPage.getByRole("progressbar", {
        name: /Chat is working/,
      });
      await working.waitFor();
      await working.evaluate((element) => {
        element.scrollIntoView({ block: "center", behavior: "instant" });
      });
      // Use a fresh page without the tooltip test's virtual clock.
      await motionPage.emulateMedia({ reducedMotion: "no-preference" });
      const motionBounds = await working.boundingBox();
      assert.ok(motionBounds, "Working must have a rendered indicator");
      assert.equal(
        motionBounds.width,
        16,
        "Working retains its small footprint",
      );
      assert.equal(
        motionBounds.height,
        16,
        "Working retains its small footprint",
      );
      const sampleMotion = async (preference: "normal" | "reduced") => {
        const samples = new Set<string>();
        if (process.env.RADAR_MOTION_FRAMES) {
          await mkdir(process.env.RADAR_MOTION_FRAMES, { recursive: true });
          await motionPage.screenshot({
            path: join(
              process.env.RADAR_MOTION_FRAMES,
              `${preference}-context.png`,
            ),
            fullPage: true,
          });
        }
        for (
          let index = 0;
          index < (preference === "normal" ? 24 : 4);
          index++
        ) {
          const image = await working.screenshot({ animations: "allow" });
          samples.add(image.toString("base64"));
          if (process.env.RADAR_MOTION_FRAMES) {
            await writeFile(
              join(
                process.env.RADAR_MOTION_FRAMES,
                `${preference}-${String(index).padStart(2, "0")}.png`,
              ),
              image,
            );
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return samples.size;
      };
      assert.equal(
        await motionNav.getByRole("switch").getAttribute("aria-checked"),
        "false",
      );
      const motionSamples = await sampleMotion("normal");
      assert.ok(
        motionSamples > 4,
        `Rendered Working pixels must change over time even when automatic refresh is off; captured ${String(motionSamples)} distinct frames`,
      );
      const dotOrder = await working.evaluate((element) => {
        const dots = [...element.children];
        const animations = dots.map((dot) => dot.getAnimations()[0]);
        const visibleOrders: (string | null)[][] = [];
        for (const time of [800, 1480, 1740, 1980, 2300]) {
          for (const animation of animations) {
            animation.pause();
            animation.currentTime = time;
          }
          visibleOrders.push(
            dots
              .filter((dot) => Number(getComputedStyle(dot).opacity) > 0.99)
              .map((dot) => dot.getAttribute("data-order")),
          );
        }
        for (const animation of animations) animation.play();
        return visibleOrders;
      });
      assert.deepEqual(
        dotOrder,
        [
          ["6", "7", "4", "5", "2", "3", "0", "1"],
          ["6", "7", "4", "5", "2", "3", "0", "1"],
          ["6", "7", "4", "5"],
          ["7"],
          [],
        ],
        "The reference fills completely, holds, then empties bottom-to-top before refilling",
      );
      await motionPage.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await sampleMotion("reduced"),
        1,
        "Reduced motion keeps dots still",
      );
      assert.equal(
        await working
          .locator("span")
          .first()
          .evaluate((element) => {
            const style = getComputedStyle(element);
            return style.opacity;
          }),
        "1",
        "Reduced motion retains a visible working indicator",
      );
      process.stdout.write(
        `Working rendered motion: ${String(motionSamples)} distinct normal-motion frames; reduced-motion pixels stay still.\n`,
      );
      await motionPage.close();
      const layoutPage = await browser.newPage({
        viewport: { width: 320, height: 900 },
      });
      try {
        let missingEstimate = false;
        const zeroItem = {
          ...syntheticSnapshot.workItems[0],
          originalEstimate: 0,
          completedWork: 0,
          remainingWork: 0,
        };
        await layoutPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              workItems: [
                missingEstimate
                  ? {
                      ...zeroItem,
                      originalEstimate: null,
                      remainingWork: null,
                      completedWork: null,
                      remainingWorkState: "missing",
                    }
                  : zeroItem,
              ],
            },
          }),
        );
        await layoutPage.goto(opened.url);
        const section = layoutPage.locator(".linked-work-summary");
        const badge = section.locator(".work-mosaic__missing .work-link");
        await badge.waitFor();
        assert.equal(await section.locator(".work-mosaic__grid").count(), 0);
        assert.match(
          await badge.innerText(),
          /#1\s*·\s*Synthetic work item\s*·\s*0/,
        );
        assert.match(
          await section.locator(".linked-work-summary__values").innerText(),
          /0\s*\(remaining\)\s*\/\s*0\s*\(total\)/,
        );
        const layout = await section.evaluate((element) => {
          const mosaic = element.querySelector(".work-mosaic");
          const badge = element.querySelector(".work-link");
          const totals = element.querySelector(".linked-work-summary__totals");
          if (!mosaic || !badge || !totals)
            throw new Error("Missing work summary elements");
          const sectionBox = element.getBoundingClientRect();
          const badgeBox = badge.getBoundingClientRect();
          const totalsBox = totals.getBoundingClientRect();
          return {
            topGap: badgeBox.top - sectionBox.top,
            rowGap: totalsBox.top - badgeBox.bottom,
            aligned: Math.abs(badgeBox.left - sectionBox.left) < 1,
            border: getComputedStyle(badge).borderTopColor,
            frame: badge.querySelector(".work-link__type-frame") !== null,
            overflow: element.scrollWidth > element.clientWidth,
          };
        });
        assert.ok(layout.topGap <= 14, "No extra gap above a standalone badge");
        assert.ok(layout.rowGap <= 13, "No excessive gap before totals");
        assert.equal(
          layout.aligned,
          true,
          "Work and totals share the card inset",
        );
        assert.equal(layout.border, "rgba(0, 0, 0, 0)");
        assert.equal(layout.frame, true);
        assert.equal(layout.overflow, false);
        await layoutPage.emulateMedia({ forcedColors: "active" });
        assert.notEqual(
          await badge.evaluate(
            (element) => getComputedStyle(element).borderTopColor,
          ),
          "rgba(0, 0, 0, 0)",
          "Badge retains an outline in forced colors",
        );
        await layoutPage.emulateMedia({ forcedColors: "none" });
        missingEstimate = true;
        await layoutPage.reload();
        await badge.getByText(/not estimated/).waitFor();
        const geometry = await badge.evaluate((element) => {
          const icon = element.querySelector(".work-link__work-icon");
          const number = element.querySelector(".work-link__number");
          const title = element.querySelector(".work-link__title");
          const separator = element.querySelector(".work-link__separator");
          const estimate = element.querySelector(".work-link__estimate");
          const frame = element.querySelector(".work-link__type-frame");
          const outline = frame?.querySelector("rect");
          if (
            !icon ||
            !number ||
            !title ||
            !separator ||
            !estimate ||
            !frame ||
            !outline
          )
            throw new Error("Missing work-item badge elements");
          const box = element.getBoundingClientRect(),
            iconBox = icon.getBoundingClientRect();
          const frameBox = frame.getBoundingClientRect(),
            outlineBox = outline.getBoundingClientRect(),
            halfStroke =
              Number.parseFloat(getComputedStyle(outline).strokeWidth) / 2;
          const textBox = (node: Element) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getBoundingClientRect();
          };
          const numberBox = textBox(number),
            separatorBox = textBox(separator),
            estimateBox = textBox(estimate);
          const style = getComputedStyle(element);
          return {
            height: box.height,
            centerError: Math.abs(
              (iconBox.top + iconBox.bottom - box.top - box.bottom) / 2,
            ),
            top: style.paddingTop,
            bottom: style.paddingBottom,
            progress: element.classList.contains("work-link--progress"),
            beforeDot: separatorBox.left - title.getBoundingClientRect().right,
            afterDot: estimateBox.left - separatorBox.right,
            numberCenterError: Math.abs(
              (numberBox.top + numberBox.bottom - box.top - box.bottom) / 2,
            ),
            estimateCenterError: Math.abs(
              (estimateBox.top + estimateBox.bottom - box.top - box.bottom) / 2,
            ),
            textAlignmentError: Math.abs(numberBox.bottom - estimateBox.bottom),
            outlineInsets: [
              outlineBox.left - halfStroke - frameBox.left,
              frameBox.right - outlineBox.right - halfStroke,
              outlineBox.top - halfStroke - frameBox.top,
              frameBox.bottom - outlineBox.bottom - halfStroke,
            ],
          };
        });
        assert.ok(
          geometry.height >= 24 && geometry.height <= 30,
          "Unestimated badges have a compact, readable height",
        );
        assert.ok(
          geometry.centerError <= 1,
          "The type icon is vertically centered in an unestimated badge",
        );
        assert.equal(
          geometry.top,
          geometry.bottom,
          "No hidden progress gutter below an unestimated badge",
        );
        assert.equal(geometry.progress, false);
        assert.ok(
          geometry.outlineInsets.every((inset) => inset >= -0.02),
          "The entire badge outline stays inside its SVG viewport instead of clipping the right border",
        );
        assert.ok(
          geometry.beforeDot >= 3 && geometry.afterDot >= 3,
          "The title and estimate both have breathing room around the dot",
        );
        assert.ok(
          Math.abs(geometry.beforeDot - geometry.afterDot) <= 0.5,
          "The dot has equal space on both sides",
        );
        assert.ok(
          geometry.numberCenterError <= 1 && geometry.estimateCenterError <= 1,
          "The ID and estimate text are vertically centered",
        );
        assert.ok(
          geometry.textAlignmentError <= 0.5,
          "The ID and estimate share the same baseline",
        );
        assert.equal(
          await layoutPage
            .locator(".pull-request-panel__checks")
            .evaluate(
              (element) =>
                getComputedStyle(element).gridTemplateColumns.split(" ").length,
            ),
          1,
          "Narrow cards stack their signal tiles",
        );
        if (process.env.RADAR_SCREENSHOT)
          await layoutPage.screenshot({
            path: process.env.RADAR_SCREENSHOT.replace(
              ".png",
              "-unestimated.png",
            ),
            fullPage: true,
          });
      } finally {
        await layoutPage.close();
      }
      const publishPage = await browser.newPage();
      try {
        await publishPage.route("**/state", (route) =>
          route.fulfill({
            json: {
              ...syntheticSnapshot,
              rows: syntheticSnapshot.rows.slice(0, 1).map((row) => ({
                ...row,
                status: "Draft",
                mergeStatus: "succeeded",
                head: "a".repeat(40),
                scope: {
                  provider: "azure-devops",
                  organization: "synthetic",
                  project: "project",
                  repository: "repo",
                },
              })),
            },
          }),
        );
        await publishPage.goto(opened.url);
        const publish = publishPage.getByRole("button", {
          name: "Publish PR #1",
        });
        await publish.waitFor();
        const draftIcon = publishPage.locator(
          ".pull-request-panel__provider-icon",
        );
        assert.equal(
          await draftIcon.getAttribute("aria-label"),
          "Azure DevOps",
        );
        const draftIconBounds = await draftIcon.boundingBox();
        const draftBadgeBounds = await publishPage
          .locator(".pull-request-panel__badge")
          .boundingBox();
        const publishBounds = await publish.boundingBox();
        assert.ok(draftIconBounds && draftBadgeBounds && publishBounds);
        assert.ok(
          Math.abs(draftIconBounds.height - draftBadgeBounds.height) < 0.1,
          "Azure DevOps icon matches badge height",
        );
        assert.ok(
          publishBounds.height >= 24 && publishBounds.height < 44,
          "Publish is compact without losing its accessible target",
        );
        assert.ok(
          Math.abs(draftIconBounds.y - publishBounds.y) <= 1,
          "Draft provider icon is top-aligned with Publish",
        );
        for (const width of [1280, 640, 360]) {
          await publishPage.setViewportSize({ width, height: 900 });
          const layout = await publish.evaluate((button) => {
            const title = button.closest(".pull-request-panel__title");
            const link = title?.querySelector(".pull-request-panel__link");
            if (!title || !link) throw new Error("Missing PR title or link");
            const titleBox = title.getBoundingClientRect();
            const linkBox = link.getBoundingClientRect();
            const buttonBox = button.getBoundingClientRect();
            return {
              rightGap:
                titleBox.right -
                Number.parseFloat(getComputedStyle(title).paddingInlineEnd) -
                buttonBox.right,
              separate:
                buttonBox.top >= linkBox.bottom ||
                buttonBox.left >= linkBox.right,
            };
          });
          assert.ok(
            Math.abs(layout.rightGap) < 1,
            `Publish is right aligned at ${String(width)}px`,
          );
          assert.equal(
            layout.separate,
            true,
            `Publish does not overlap the PR title at ${String(width)}px`,
          );
        }
      } finally {
        await publishPage.close();
      }
      await page.route("**/state", (route) =>
        route.fulfill({
          json: {
            ...syntheticSnapshot,
            groups: [{ ...syntheticSnapshot.groups[0], chats: [chat] }],
            rows: [],
            workItems: [],
          },
        }),
      );
      await page.reload();
      const emptyCard = page.locator(".chat-card");
      await emptyCard
        .getByText("No active linked pull request. PR checks unavailable.")
        .waitFor();
      assert.equal(await emptyCard.locator(".readiness-ring").count(), 0);
      assert.equal(await emptyCard.locator('a[href="#pr-setup"]').count(), 0);
      const emptyBounds = await emptyCard.boundingBox();
      assert.ok(
        emptyBounds && emptyBounds.height < 160,
        "No-PR cards must remain compact",
      );
      if (process.env.RADAR_SCREENSHOT)
        await page.screenshot({
          path: process.env.RADAR_SCREENSHOT.replace(".png", "-no-pr.png"),
          fullPage: true,
        });
      assert.deepEqual(errors, []);
      await page.close();
      const avatarPage = await browser.newPage();
      const avatarErrors: string[] = [];
      avatarPage.on("pageerror", (error) => avatarErrors.push(error.message));
      const portraitSnapshot = {
        ...syntheticSnapshot,
        rows: syntheticSnapshot.rows.map((row) => ({
          ...row,
          reviewers: [
            {
              name: "Synthetic reviewer",
              avatarUrl: "https://avatars.githubusercontent.com/u/123",
              color: "green",
              required: true,
              verdict: "Approved",
            },
          ],
        })),
      };
      await writeFile(
        join(workspace, "radar-dashboards", "synthetic-avatar.json"),
        JSON.stringify(portraitSnapshot),
      );
      avatarPanel = openedSchema.parse(
        await canvas.open({
          instanceId: "avatar-test",
          input: { dashboardId: "synthetic-avatar" },
        }),
      );
      await avatarPage.route("**/refresh?manual=true", (route) =>
        route.fulfill({ json: portraitSnapshot }),
      );
      let avatarUnavailable = true;
      let browserAuthentication = false;
      await avatarPage.route("**/avatar?**", async (route) => {
        if (avatarUnavailable)
          await route.fulfill({
            status: 503,
            json: { error: "Synthetic temporary avatar failure" },
          });
        else if (
          browserAuthentication &&
          !new URL(route.request().url()).searchParams.has("cacheOnly") &&
          route.request().method() === "GET"
        )
          await route.fulfill({
            status: 500,
            json: {
              error:
                "Azure CLI token acquisition failed (exit 1). Please run 'az login'. Existing sign-in was not changed; no failed photo is cached.",
            },
          });
        else await route.continue();
      });
      await avatarPage.goto(avatarPanel.url);
      await avatarPage
        .getByText(/Synthetic temporary avatar failure/)
        .waitFor();
      avatarUnavailable = false;
      await avatarPage
        .getByRole("button", { name: "Refresh now", exact: true })
        .click();
      const avatar = avatarPage.locator(
        '.person-avatar--review[title="Synthetic reviewer"] .person-avatar__image',
      );
      await avatar.waitFor();
      await avatar.evaluate(async (element) => {
        if (!(element instanceof HTMLImageElement))
          throw new Error("The portrait must be an image.");
        await element.decode();
        if (element.naturalWidth !== 1 || element.naturalHeight !== 1)
          throw new Error("The recovered synthetic avatar did not decode.");
      });
      assert.equal(
        await avatarPage
          .getByText(/Synthetic temporary avatar failure/)
          .count(),
        0,
      );
      browserAuthentication = true;
      const browserSource =
        "https://dev.azure.com/example/_api/_common/identityImage?id=synthetic";
      for (const row of portraitSnapshot.rows)
        row.reviewers[0].avatarUrl = browserSource;
      await writeFile(
        join(workspace, "radar-dashboards", "synthetic-avatar.json"),
        JSON.stringify(portraitSnapshot),
      );
      await avatarPage.route(browserSource, (route) =>
        route.fulfill({ contentType: "image/png", body: image }),
      );
      const authorization = avatarPage.waitForResponse(
        (response) =>
          response.url().includes("browser=true") &&
          response.request().method() === "POST",
      );
      await avatarPage.reload();
      assert.equal((await authorization).status(), 200);
      const browserAvatar = avatarPage
        .locator('.person-avatar[title="Synthetic reviewer"] img')
        .first();
      await browserAvatar.waitFor();
      await browserAvatar.evaluate(async (element) => {
        if (!(element instanceof HTMLImageElement))
          throw new Error(
            "The browser-authenticated portrait must be an image.",
          );
        await element.decode();
        if (element.naturalWidth !== 1 || element.naturalHeight !== 1)
          throw new Error("The browser-authenticated portrait did not decode.");
      });
      assert.equal(await browserAvatar.getAttribute("src"), browserSource);
      assert.deepEqual(avatarErrors, []);
      await avatarPage.close();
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
      `Synthetic compiled-provider preview: ${opened.url}\nRadar data and provider actions are simulated. Microsoft sign-in contacts Microsoft; do not approve any admin-consent request. No synthetic dashboard data is sent. Press Ctrl+C to stop.\n`,
    );
    await new Promise<void>((resolve) => {
      // The mock SDK has no host RPC connection to keep this preview alive.
      const keepAlive = setInterval(() => undefined, 60000);
      const stop = () => {
        clearInterval(keepAlive);
        resolve();
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
  }
} finally {
  if (githubPanel && canvas)
    await canvas.onClose({ instanceId: "github-test" });
  if (avatarPanel && canvas)
    await canvas.onClose({ instanceId: "avatar-test" });
  if (fresh && canvas) await canvas.onClose({ instanceId: "fresh-test" });
  if (opened && canvas) await canvas.onClose({ instanceId: "package-test" });
  hooks?.deregister();
  Reflect.deleteProperty(globalThis, "__radarPackageCanvas");
  Reflect.deleteProperty(globalThis, "__radarGithubMock");
  Reflect.deleteProperty(globalThis, "__radarAdoMock");
  Reflect.deleteProperty(globalThis, "__radarFeedbackMock");
  // Remove only the uniquely-created synthetic package and artifacts.
  assert.ok(basename(temporary).startsWith("radar-package-"));
  await rm(temporary, { recursive: true, force: true });
}
