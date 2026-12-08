import { expect, test } from "vitest";
import {
    createConnectorCall,
    createConnectorDiagnostics,
} from "./connector.mjs";
import { createRequestScheduler } from "./requests.mjs";

test("checks live tool availability without claiming to verify authentication", async () => {
    const servers: string[] = [];
    const inspect = createConnectorDiagnostics(
        (server) => {
            servers.push(server);
            return Promise.resolve({ tools: [{ name: "read_pr" }] });
        },
        { synthetic: { serverName: "synthetic", readTools: ["read_pr"] } },
    );
    expect(await inspect(["synthetic", "synthetic"])).toEqual([
        {
            provider: "synthetic",
            available: true,
            serverName: "synthetic",
            missingTools: [],
            authentication: "unverified",
            errors: [],
        },
    ]);
    expect(servers).toEqual(["synthetic"]);
});

test("distinguishes missing MCP tools from server failures and preserves the exact reason", async () => {
    const inspect = createConnectorDiagnostics(
        (server) =>
            server === "missing-tools"
                ? Promise.resolve({ tools: [] })
                : Promise.reject(new Error("Native sign-in required")),
        {
            first: { serverName: "missing-tools", readTools: ["read_pr"] },
            second: { serverName: "disconnected", readTools: ["read_pr"] },
        },
    );
    const result = await inspect(["first", "second"]);
    expect(result[0].errors).toEqual([
        expect.stringContaining("missing required read tools: read_pr"),
    ]);
    expect(result[1].errors).toEqual([
        expect.stringContaining(
            "disconnected MCP tool discovery failed: Native sign-in required",
        ),
    ]);
    expect(result[1].authentication).toBe("unverified");
    expect(result[1].available).toBe(false);
});

test("waits for a server that is still connecting at startup", async () => {
    let attempts = 0;
    const pauses: number[] = [];
    const inspect = createConnectorDiagnostics(
        () =>
            ++attempts < 3
                ? Promise.reject(
                      new Error('MCP server "synthetic" is not connected'),
                  )
                : Promise.resolve({ tools: [{ name: "read_pr" }] }),
        { synthetic: { serverName: "synthetic", readTools: ["read_pr"] } },
        (milliseconds) => {
            pauses.push(milliseconds);
            return Promise.resolve();
        },
    );
    expect(await inspect(["synthetic"])).toMatchObject([
        { available: true, errors: [] },
    ]);
    expect(pauses).toEqual([1000, 2000]);
});

test("reports a server that never connects once after bounded retries", async () => {
    let attempts = 0;
    const inspect = createConnectorDiagnostics(
        () => {
            attempts++;
            return Promise.reject(
                new Error('MCP server "synthetic" is not connected'),
            );
        },
        { synthetic: { serverName: "synthetic", readTools: ["read_pr"] } },
        () => Promise.resolve(),
    );
    const [diagnostic] = await inspect(["synthetic"]);
    expect(diagnostic.available).toBe(false);
    expect(diagnostic.errors).toEqual([
        expect.stringContaining("synthetic MCP tool discovery failed"),
    ]);
    expect(attempts).toBe(4);
});

test.each([
    ["Connection closed", false],
    ["Request timed out", false],
    ['MCP server "synthetic" requires authentication', true],
])(
    "preserves %s without misclassifying retryability",
    async (reason, paused) => {
        let attempts = 0;
        const inspect = createConnectorDiagnostics(
            () => {
                attempts++;
                return Promise.reject(new Error(reason));
            },
            { synthetic: { serverName: "synthetic", readTools: ["read_pr"] } },
            () => Promise.resolve(),
        );
        const [diagnostic] = await inspect(["synthetic"]);
        expect(diagnostic.errors[0]).toContain(reason);
        expect(diagnostic.errors[0].includes("Sign in action")).toBe(paused);
        expect(attempts).toBe(reason === "Connection closed" ? 4 : 1);
    },
);

test.each(["repo_pull_request", "repo_repository"])(
    "retries interrupted %s reads and preserves parsed connector results",
    async (tool) => {
        let attempts = 0;
        const messages: string[] = [];
        const pauses: number[] = [];
        const scheduler = createRequestScheduler(new Map(), { spacing: 0 });
        const call = createConnectorCall(
            () => {
                attempts++;
                return attempts === 1
                    ? Promise.reject(new Error("Connection closed"))
                    : Promise.resolve({ structuredContent: { id: 1 } });
            },
            scheduler,
            (message) => {
                messages.push(message);
            },
            (milliseconds) => {
                pauses.push(milliseconds);
                return Promise.resolve();
            },
        );
        expect(await call(tool, { action: "get" })).toEqual({
            id: 1,
        });
        expect(attempts).toBe(2);
        expect(messages).toEqual([
            `Retrying interrupted Azure DevOps read ${tool}: Connection closed`,
        ]);
        expect(pauses).toEqual([1000]);
    },
);

test("does not retry mutations and rejects malformed connector envelopes", async () => {
    let attempts = 0;
    const scheduler = createRequestScheduler(new Map(), { spacing: 0 });
    const call = createConnectorCall(
        () => {
            attempts++;
            return Promise.reject(new Error("Connection closed"));
        },
        scheduler,
        () => {},
    );
    await expect(
        call("repo_pull_request_write", { action: "update" }),
    ).rejects.toThrow("Connection closed");
    expect(attempts).toBe(1);
    const malformed = createConnectorCall(
        () => Promise.resolve({ content: [{ type: "text", text: 7 }] }),
        scheduler,
        () => {},
    );
    await expect(
        malformed("wit_work_item", { action: "get_batch" }),
    ).rejects.toThrow();
});

test("records Azure DevOps throttle signals thrown by the connector", async () => {
    const backoff = new Map<string, number>();
    const scheduler = createRequestScheduler(backoff, {
        now: () => 1000,
        spacing: 0,
    });
    const error = Object.assign(new Error("TF400733 throttled"), {
        headers: { "retry-after": "9" },
    });
    const call = createConnectorCall(
        () => Promise.reject(error),
        scheduler,
        () => {},
    );

    await expect(
        call("repo_pull_request", {
            orgName: "Example",
            action: "get",
        }),
    ).rejects.toThrow("TF400733");
    expect(backoff.get("example")).toBe(11000);
});

test("reads retry headers from thrown connector metadata", async () => {
    const backoff = new Map<string, number>();
    const scheduler = createRequestScheduler(backoff, {
        now: () => 1000,
        spacing: 0,
    });
    const error = Object.assign(new Error("Request throttled"), {
        _meta: { headers: { "retry-after": "11" } },
    });
    const call = createConnectorCall(
        () => Promise.reject(error),
        scheduler,
        () => {},
    );

    await expect(
        call("repo_pull_request", {
            orgName: "Example",
            action: "get",
        }),
    ).rejects.toThrow("Request throttled");
    expect(backoff.get("example")).toBe(13100);
});
