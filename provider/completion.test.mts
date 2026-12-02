import { expect, test, vi } from "vitest";
import {
    createCompletionController,
    createReadinessPolicyReader,
} from "./completion.mjs";
import { columns } from "./pr-status.mjs";

const head = "a".repeat(40);
const otherHead = "b".repeat(40);
const identity = {
    authenticatedUser: {
        id: "synthetic-identity",
        displayName: "Synthetic user",
    },
};
const row = {
    id: 17,
    title: "Synthetic PR",
    url: "https://example.test/pr/17",
    status: "Active",
    mergeStatus: "succeeded",
    head,
    scope: {
        organization: "synthetic",
        project: "project",
        repository: "repo",
    },
    checks: Object.fromEntries(
        columns.map(([key]) => [key, { color: "green", text: "Passed" }]),
    ),
};
const pr = {
    pullRequestId: 17,
    title: "Synthetic PR",
    status: "active",
    isDraft: false,
    mergeStatus: "succeeded",
    sourceRefName: "refs/heads/source",
    targetRefName: "refs/heads/target",
    lastMergeSourceCommit: { commitId: head },
    repository: {
        id: "11111111-1111-4111-8111-111111111111",
        project: { id: "22222222-2222-4222-8222-222222222222" },
    },
    completionOptions: { mergeStrategy: "squash" },
};
const token = (
    oid = "synthetic-oid",
    audience = "499b84ac-1321-427f-aa17-267ca6975798",
) =>
    `header.${Buffer.from(JSON.stringify({ aud: audience, oid, tid: "tenant", scp: "user_impersonation" })).toString("base64url")}.signature`;

function setup() {
    let currentRow = row;
    let remotePr = { ...pr };
    let currentIdentity = identity;
    let policies = [
        {
            status: "approved",
            configuration: { isEnabled: true, isBlocking: true },
        },
    ];
    let accessToken = token();
    let failWrite = false;
    let failPolicyRead = false;
    let failReadAfterWrite = false;
    let wrote = false;
    let holdWrite = false;
    let releaseWrite: (() => void) | undefined;
    let notifyWrite: (() => void) | undefined;
    const writeStarted = new Promise<void>((resolve) => {
        notifyWrite = resolve;
    });
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetcher = vi.fn((url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.includes("/_apis/connectionData"))
            return Promise.resolve(Response.json(currentIdentity));
        if (url.includes("/_apis/policy/evaluations") && failPolicyRead)
            return Promise.reject(new Error("network"));
        if (url.includes("/_apis/policy/evaluations"))
            return Promise.resolve(Response.json({ value: policies }));
        if (init?.method === "PATCH") {
            wrote = true;
            notifyWrite?.();
            if (failWrite) return Promise.reject(new Error("network"));
            remotePr = { ...remotePr, status: "completed" };
            if (holdWrite)
                return new Promise<Response>((resolve) => {
                    releaseWrite = () => {
                        resolve(Response.json(remotePr));
                    };
                });
            return Promise.resolve(Response.json(remotePr));
        }
        if (wrote && failReadAfterWrite)
            return Promise.reject(new Error("network"));
        return Promise.resolve(Response.json(remotePr));
    });
    const controller = createCompletionController(
        () => Promise.resolve({ rows: [currentRow] }),
        () => Promise.resolve({ accessToken }),
        new Map(),
        new Set(),
        fetcher,
    );
    return {
        controller,
        calls,
        setRow: (value: typeof row) => {
            currentRow = value;
        },
        setPr: (value: typeof remotePr) => {
            remotePr = value;
        },
        setIdentity: (value: typeof identity) => {
            currentIdentity = value;
        },
        setPolicies: (value: typeof policies) => {
            policies = value;
        },
        setToken: (value: string) => {
            accessToken = value;
        },
        failWrite: () => {
            failWrite = true;
        },
        failPolicyRead: () => {
            failPolicyRead = true;
        },
        failReadAfterWrite: () => {
            failReadAfterWrite = true;
        },
        holdWrite: () => {
            holdWrite = true;
        },
        writeStarted,
        releaseWrite: () => releaseWrite?.(),
    };
}
const prepare = (controller: ReturnType<typeof createCompletionController>) =>
    controller.prepare("dashboard", { url: row.url, expectedHead: head });

test("readiness policy evidence requires passing policies on the same PR revision", async () => {
    const merge = "c".repeat(40);
    let remote = { ...pr, lastMergeCommit: { commitId: merge } };
    let status = "approved";
    const fetcher = vi.fn((url: string) =>
        Promise.resolve(
            url.includes("/_apis/policy/evaluations")
                ? Response.json({
                      value: [
                          {
                              status,
                              configuration: {
                                  isEnabled: true,
                                  isBlocking: true,
                              },
                          },
                      ],
                  })
                : Response.json(remote),
        ),
    );
    const read = createReadinessPolicyReader(
        () => Promise.resolve({ accessToken: "synthetic" }),
        fetcher,
    );
    const input = { id: row.id, scope: row.scope, head, merge };
    await expect(read(input)).resolves.toBe(true);
    status = "rejected";
    await expect(read(input)).rejects.toThrow("policy");
    status = "approved";
    remote = { ...remote, lastMergeCommit: { commitId: otherHead } };
    await expect(read(input)).rejects.toThrow("revision");
});

test("requires explicit confirmation and sends one non-bypassing completion bound to the reviewed head", async () => {
    const context = setup();
    const plan = await prepare(context.controller);
    expect(plan.identity).toContain("Synthetic user");
    expect(context.calls.some((call) => call.init?.method === "PATCH")).toBe(
        false,
    );
    expect(
        await context.controller.complete("dashboard", {
            requestId: plan.requestId,
        }),
    ).toEqual({ status: "completed" });
    const writes = context.calls.filter(
        (call) => call.init?.method === "PATCH",
    );
    expect(writes).toHaveLength(1);
    const body = writes[0].init?.body;
    expect(typeof body).toBe("string");
    if (typeof body !== "string") throw new Error("Expected a JSON body.");
    expect(JSON.parse(body) as unknown).toEqual({
        status: "completed",
        lastMergeSourceCommit: { commitId: head },
        completionOptions: {
            bypassPolicy: false,
            deleteSourceBranch: false,
            transitionWorkItems: false,
            mergeStrategy: "squash",
        },
    });
    await expect(
        context.controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("expired");
});

test("fails closed when the reviewed head, account, policies or token changes", async () => {
    const changedHead = setup();
    const headPlan = await prepare(changedHead.controller);
    changedHead.setPr({
        ...pr,
        lastMergeSourceCommit: { commitId: otherHead },
    });
    await expect(
        changedHead.controller.complete("dashboard", {
            requestId: headPlan.requestId,
        }),
    ).rejects.toThrow("changed");

    const changedAccount = setup();
    const accountPlan = await prepare(changedAccount.controller);
    changedAccount.setToken(token("different-oid"));
    await expect(
        changedAccount.controller.complete("dashboard", {
            requestId: accountPlan.requestId,
        }),
    ).rejects.toThrow("account changed");

    const blocked = setup();
    blocked.setPolicies([
        {
            status: "rejected",
            configuration: { isEnabled: true, isBlocking: true },
        },
    ]);
    await expect(prepare(blocked.controller)).rejects.toThrow("policy");

    const wrongAudience = setup();
    wrongAudience.setToken(token("synthetic", "other-audience"));
    await expect(prepare(wrongAudience.controller)).rejects.toThrow(
        "expected Azure DevOps identity",
    );
    for (const context of [changedHead, changedAccount, blocked, wrongAudience])
        expect(
            context.calls.some((call) => call.init?.method === "PATCH"),
        ).toBe(false);
});

test("does not retry or report success for an unconfirmed mutation", async () => {
    const context = setup();
    const plan = await prepare(context.controller);
    context.failWrite();
    await expect(
        context.controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("not confirmed");
    expect(
        context.calls.filter((call) => call.init?.method === "PATCH"),
    ).toHaveLength(1);
    await expect(
        context.controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("expired");
});

test("rejects draft and inactive PRs and unsupported or changed merge strategies", async () => {
    for (const change of [
        { isDraft: true },
        { status: "abandoned" },
        { completionOptions: { mergeStrategy: "unsupported" } },
    ]) {
        const context = setup();
        context.setPr({ ...pr, ...change });
        await expect(prepare(context.controller)).rejects.toThrow();
        expect(
            context.calls.some((call) => call.init?.method === "PATCH"),
        ).toBe(false);
    }
    const context = setup();
    const plan = await prepare(context.controller);
    context.setPr({ ...pr, completionOptions: { mergeStrategy: "rebase" } });
    await expect(
        context.controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("merge strategy changed");
    expect(context.calls.some((call) => call.init?.method === "PATCH")).toBe(
        false,
    );
});

test("rejects a changed target or stale dashboard observations", async () => {
    for (const change of [
        { scope: { ...row.scope, repository: "another" } },
        { stale: true },
    ]) {
        const context = setup();
        const plan = await prepare(context.controller);
        context.setRow({ ...row, ...change });
        await expect(
            context.controller.complete("dashboard", {
                requestId: plan.requestId,
            }),
        ).rejects.toThrow();
        expect(
            context.calls.some((call) => call.init?.method === "PATCH"),
        ).toBe(false);
    }
});

test("reports uncertainty when read-back fails after a write", async () => {
    const context = setup();
    const plan = await prepare(context.controller);
    context.failReadAfterWrite();
    await expect(
        context.controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("not yet confirmed");
    expect(
        context.calls.filter((call) => call.init?.method === "PATCH"),
    ).toHaveLength(1);
});

test("refuses to write when identity changes or policy verification fails", async () => {
    const changedIdentity = setup();
    const identityPlan = await prepare(changedIdentity.controller);
    changedIdentity.setIdentity({
        authenticatedUser: {
            id: "another-identity",
            displayName: "Synthetic user",
        },
    });

    await expect(
        changedIdentity.controller.complete("dashboard", {
            requestId: identityPlan.requestId,
        }),
    ).rejects.toThrow("account changed");

    const unavailablePolicy = setup();
    const policyPlan = await prepare(unavailablePolicy.controller);
    unavailablePolicy.failPolicyRead();
    await expect(
        unavailablePolicy.controller.complete("dashboard", {
            requestId: policyPlan.requestId,
        }),
    ).rejects.toThrow();
    for (const context of [changedIdentity, unavailablePolicy])
        expect(
            context.calls.some((call) => call.init?.method === "PATCH"),
        ).toBe(false);
});

test("does not submit concurrent completions for the same PR across dashboards", async () => {
    const context = setup();
    const first = await prepare(context.controller);
    const second = await context.controller.prepare("other-dashboard", {
        url: row.url,
        expectedHead: head,
    });
    context.holdWrite();
    const inFlight = context.controller.complete("dashboard", {
        requestId: first.requestId,
    });
    await context.writeStarted;
    await expect(
        context.controller.complete("other-dashboard", {
            requestId: second.requestId,
        }),
    ).rejects.toThrow("already in progress");
    context.releaseWrite();
    await expect(inFlight).resolves.toEqual({ status: "completed" });
    expect(
        context.calls.filter((call) => call.init?.method === "PATCH"),
    ).toHaveLength(1);
});
