import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

type Session = {
  rpc: {
    extensions: { list: () => Promise<unknown> };
    canvas: {
      list: () => Promise<unknown>;
      open: (input: {
        canvasId: string;
        instanceId: string;
        input: { dashboardId: string };
      }) => Promise<unknown>;
      close: (input: { instanceId: string }) => Promise<unknown>;
      action: {
        invoke: (input: {
          instanceId: string;
          actionName: string;
        }) => Promise<unknown>;
      };
    };
  };
  disconnect: () => Promise<unknown>;
};
type Client = {
  start: () => Promise<unknown>;
  stop: () => Promise<unknown>;
  createSession: (input: {
    workingDirectory: string;
    configDirectory: string;
    enableConfigDiscovery: boolean;
    extensions: { enabled: boolean };
    canvases: { requestRenderer: boolean };
    tools: { availableTools: string[] };
  }) => Promise<Session>;
  rpc: { extensions: { discover: () => Promise<unknown> } };
};
type RuntimeOptions = {
  path: string;
  args: string[];
  baseDirectory: string;
  workingDirectory: string;
  env: NodeJS.ProcessEnv;
};
const sdkSchema = z.object({
  CopilotClient: z.custom<
    new (input: {
      mode: string;
      runtime: unknown;
      github: { useLoggedInUser: boolean };
    }) => Client
  >((value) => typeof value === "function"),
  RuntimeConnection: z.object({
    forSpawnedStdio: z.custom<(input: RuntimeOptions) => unknown>(
      (value) => typeof value === "function",
    ),
  }),
});

// Only audited local source, with no inherited Copilot session or account profile.
const temporary = await mkdtemp(join(tmpdir(), "radar-marketplace-"));
try {
  const home = join(temporary, "home");
  const repository = join(temporary, "repository");
  await mkdir(home);
  await cp(
    join(
      process.env.RADAR_PACKAGE_ROOT ??
        fileURLToPath(new URL("../dist/radar/", import.meta.url)),
      ".github",
    ),
    join(repository, ".github"),
    {
      recursive: true,
    },
  );
  const manifest = z
    .object({ version: z.string() })
    .parse(
      JSON.parse(
        await readFile(join(repository, ".github", "plugin.json"), "utf8"),
      ),
    );
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      [
        "PATH",
        "SYSTEMROOT",
        "WINDIR",
        "COMSPEC",
        "PATHEXT",
        "TEMP",
        "TMP",
        "PROCESSOR_ARCHITECTURE",
      ].includes(key.toUpperCase()),
    ),
  );
  Object.assign(env, {
    COPILOT_HOME: home,
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(home, "roaming"),
    LOCALAPPDATA: join(home, "local"),
    GH_CONFIG_DIR: join(home, "github"),
    AZURE_CONFIG_DIR: join(home, "azure"),
    COPILOT_AUTO_UPDATE: "false",
    COPILOT_CACHE_HOME: join(home, "cache"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(home, "gitconfig"),
    CI: "true",
  });
  const cli = process.env.COPILOT_TEST_CLI || "copilot";
  const command = cli.endsWith(".js") ? process.execPath : cli;
  const prefix = cli.endsWith(".js") ? [cli] : [];
  const run = (...args: string[]) => {
    const result = spawnSync(command, [...prefix, ...args], {
      cwd: home,
      env,
      encoding: "utf8",
      input: "",
      timeout: 60_000,
      windowsHide: true,
    });
    if (result.error) throw result.error;
    assert.equal(
      result.status,
      0,
      `${args.join(" ")}\n${result.stdout}\n${result.stderr}`,
    );
    return result.stdout;
  };
  process.stdout.write(run("--version"));
  const marketplaces = z.array(z.object({ name: z.string() }));
  assert.deepEqual(
    marketplaces
      .parse(JSON.parse(run("plugin", "marketplace", "list", "--json")))
      .map(({ name }) => name),
    ["awesome-copilot"],
    "The empty profile must not inherit user marketplaces",
  );
  const plugins = z.array(
    z.object({ name: z.string(), version: z.string(), enabled: z.boolean() }),
  );
  const before = plugins.parse(JSON.parse(run("plugin", "list", "--json")));
  assert.ok(before.every(({ name }) => name !== "radar"));
  run("plugin", "marketplace", "add", repository);
  const catalog = z
    .array(
      z.object({
        name: z.string(),
        marketplace: z.string(),
      }),
    )
    .parse(
      JSON.parse(
        run("plugin", "marketplace", "browse", "radar-marketplace", "--json"),
      ),
    );
  assert.deepEqual(catalog, [
    { name: "radar", marketplace: "radar-marketplace" },
  ]);
  run("plugin", "install", "radar@radar-marketplace");
  const installed = plugins.parse(JSON.parse(run("plugin", "list", "--json")));
  assert.deepEqual(
    installed.filter(({ name }) => name === "radar"),
    [{ name: "radar", version: manifest.version, enabled: true }],
  );
  assert.deepEqual(
    installed
      .filter(({ name }) => name !== "radar")
      .sort((left, right) => left.name.localeCompare(right.name)),
    [...before].sort((left, right) => left.name.localeCompare(right.name)),
  );
  if (process.env.COPILOT_TEST_SDK) {
    const { CopilotClient, RuntimeConnection } = sdkSchema.parse(
      (await import(
        pathToFileURL(process.env.COPILOT_TEST_SDK).href
      )) as unknown,
    );
    const client = new CopilotClient({
      mode: "coding-agent",
      runtime: RuntimeConnection.forSpawnedStdio({
        path: command,
        args: prefix,
        baseDirectory: home,
        workingDirectory: home,
        env,
      }),
      github: { useLoggedInUser: false },
    });
    try {
      await client.start();
      const session = await client.createSession({
        workingDirectory: home,
        configDirectory: home,
        enableConfigDiscovery: true,
        extensions: { enabled: true },
        canvases: { requestRenderer: true },
        tools: { availableTools: [] },
      });
      const discovery = z
        .object({
          extensions: z.array(
            z.object({
              name: z.string(),
              path: z.string(),
              plugin: z.object({ name: z.string() }).optional(),
            }),
          ),
        })
        .parse(await client.rpc.extensions.discover());
      const radar = discovery.extensions.filter(
        ({ plugin }) => plugin?.name === "radar",
      );
      assert.equal(
        radar.length,
        1,
        "The runtime discovers exactly one provider",
      );
      assert.equal(
        radar[0].path,
        join(repository, ".github", "extensions", "radar", "extension.mjs"),
        "Extension paths name a directory containing provider subdirectories",
      );
      const canvases = z.object({
        canvases: z.array(
          z.object({
            canvasId: z.string(),
            extensionId: z.string(),
            displayName: z.string(),
          }),
        ),
      });
      let declared;
      const deadline = Date.now() + 20_000;
      do {
        declared = canvases
          .parse(await session.rpc.canvas.list())
          .canvases.find(({ canvasId }) => canvasId === "radar");
        if (declared) break;
        const status = z
          .object({
            extensions: z.array(z.object({ status: z.string() })),
          })
          .parse(await session.rpc.extensions.list());
        assert.ok(
          status.extensions.every(({ status }) => status !== "failed"),
          "The isolated provider must not fail during startup",
        );
        await setTimeout(100);
      } while (Date.now() < deadline);
      assert.ok(
        declared,
        "The provider registers its canvas within 20 seconds",
      );
      assert.equal(declared.extensionId, "plugin:radar:radar");
      assert.equal(declared.displayName, "Radar");
      const opened = z
        .object({
          url: z.string().regex(/^http:\/\/127\.0\.0\.1:\d+\/$/),
        })
        .parse(
          await session.rpc.canvas.open({
            canvasId: "radar",
            instanceId: "isolated-marketplace",
            input: { dashboardId: "default" },
          }),
        );
      try {
        const response = await fetch(opened.url);
        assert.equal(response.status, 200);
        const html = await response.text();
        assert.match(html, /dashboard-token/);
        const assets = [
          ...html.matchAll(
            /(?:src|href)="(\/assets\/[A-Za-z0-9_-]+\.(?:js|css))"/g,
          ),
        ].map((match) => match[1]);
        assert.ok(assets.some((asset) => asset.endsWith(".js")));
        assert.ok(assets.some((asset) => asset.endsWith(".css")));
        for (const asset of assets) {
          const assetResponse = await fetch(new URL(asset, opened.url));
          assert.equal(assetResponse.status, 200);
          assert.equal(
            assetResponse.headers.get("content-type"),
            asset.endsWith(".js")
              ? "text/javascript; charset=utf-8"
              : "text/css; charset=utf-8",
          );
        }
        const snapshot = z
          .object({
            result: z.object({
              config: z.null(),
              rows: z.array(z.unknown()).length(0),
              workItems: z.array(z.unknown()).length(0),
            }),
          })
          .parse(
            await session.rpc.canvas.action.invoke({
              instanceId: "isolated-marketplace",
              actionName: "get_snapshot",
            }),
          );
        assert.equal(snapshot.result.config, null);
      } finally {
        await session.rpc.canvas.close({ instanceId: "isolated-marketplace" });
      }
      await session.disconnect();
      process.stdout.write(
        "Real runtime discovery, host-supplied SDK registration, canvas open and neutral snapshot action verified.\n",
      );
    } finally {
      await client.stop();
    }
  } else {
    process.stdout.write(
      "Real SDK lifecycle check not run: set COPILOT_TEST_SDK to the matching runtime's copilot-sdk/index.js.\n",
    );
  }
  process.stdout.write(
    "Isolated local catalog discovery and plugin installation verified; no user profile or live canvas was changed.\n",
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
