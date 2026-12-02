import { randomUUID } from "node:crypto";
import { z } from "zod";
import { visibleColumns } from "./pr-status.mjs";

const sha = z.string().regex(/^[a-f\d]{40}$/i);
const scopeSchema = z.object({
    provider: z.string().optional(),
    organization: z.string().regex(/^[a-z\d][a-z\d-]*$/i),
    project: z.string().min(1),
    repository: z.string().min(1),
});
const rowSchema = z.object({
    id: z.number().int().positive(),
    url: z.string(),
    title: z.string(),
    status: z.string(),
    mergeStatus: z.string().optional(),
    head: sha,
    stale: z.boolean().optional(),
    scope: scopeSchema,
    checks: z.record(
        z.string(),
        z.object({
            color: z.enum(["green", "amber", "red", "gray"]),
            text: z.string(),
            stale: z.boolean().optional(),
        }),
    ),
});
const snapshotSchema = z.object({ rows: z.array(z.unknown()) });
const prepareSchema = z.object({ url: z.string(), expectedHead: sha });
const confirmSchema = z.object({ requestId: z.uuid() });
const claimsSchema = z.object({
    aud: z.literal("499b84ac-1321-427f-aa17-267ca6975798"),
    oid: z.string().min(1),
    tid: z.string().min(1),
    scp: z.string(),
});
const identitySchema = z.object({
    authenticatedUser: z.object({
        id: z.string().min(1),
        providerDisplayName: z.string().optional(),
        displayName: z.string().optional(),
    }),
});
const prSchema = z.object({
    pullRequestId: z.number(),
    title: z.string(),
    status: z.string(),
    isDraft: z.boolean(),
    mergeStatus: z.string(),
    sourceRefName: z.string().min(1),
    targetRefName: z.string().min(1),
    lastMergeSourceCommit: z.object({ commitId: sha }),
    lastMergeCommit: z.object({ commitId: sha }).nullish(),
    repository: z.object({
        id: z.uuid(),
        project: z.object({ id: z.uuid() }),
    }),
    completionOptions: z
        .object({ mergeStrategy: z.string().nullish() })
        .nullish(),
});
const policySchema = z.object({
    value: z.array(
        z.object({
            status: z.string(),
            configuration: z.object({
                isBlocking: z.boolean(),
                isEnabled: z.boolean(),
            }),
        }),
    ),
});
type Row = z.infer<typeof rowSchema>;
type Pr = z.infer<typeof prSchema>;
type Identity = { id: string; display: string; oid: string; tenant: string };
type Plan = {
    dashboardId: string;
    row: Row;
    pr: Pr;
    identity: Identity;
    expires: number;
};
type AccessToken = { accessToken: string };
type AcquireToken = () => Promise<AccessToken>;
type Load = (id: string) => Promise<unknown>;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

function claims(token: string) {
    try {
        const parts = token.split(".");
        if (parts.length !== 3) throw new Error();
        const parsed = claimsSchema.parse(
            JSON.parse(
                Buffer.from(parts[1], "base64url").toString("utf8"),
            ) as unknown,
        );
        if (!parsed.scp.split(" ").includes("user_impersonation"))
            throw new Error();
        return { oid: parsed.oid, tenant: parsed.tid };
    } catch {
        throw new Error(
            "The Azure CLI sign-in did not provide an expected Azure DevOps identity.",
        );
    }
}

function baseUrl(row: Row) {
    return `https://dev.azure.com/${encodeURIComponent(row.scope.organization)}`;
}

function prPath(row: Row) {
    return `/${encodeURIComponent(row.scope.project)}/_apis/git/repositories/${encodeURIComponent(row.scope.repository)}/pullRequests/${String(row.id)}?api-version=7.1`;
}

async function json(
    fetcher: Fetch,
    token: string,
    url: string,
    init: RequestInit = {},
): Promise<unknown> {
    const response = await fetcher(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            ...(init.body ? { "content-type": "application/json" } : {}),
        },
    });
    if (!response.ok)
        throw new Error(
            `Azure DevOps returned HTTP ${String(response.status)}.`,
        );
    return (await response.json()) as unknown;
}

function eligible(row: Row, expectedHead: string) {
    if (
        row.scope.provider === "github" ||
        row.stale ||
        row.status.toLowerCase() !== "active" ||
        row.mergeStatus?.toLowerCase() !== "succeeded" ||
        row.head.toLowerCase() !== expectedHead.toLowerCase()
    )
        throw new Error(
            "The displayed PR is not current and eligible. Refresh and review it.",
        );
    const checks = visibleColumns(row.checks);
    if (
        !checks.length ||
        checks.some(([key]) => {
            const check = row.checks[key];
            return (
                !Object.hasOwn(row.checks, key) ||
                check.stale ||
                check.color !== "green"
            );
        })
    )
        throw new Error("All displayed PR checks must be green and current.");
}

function currentPr(pr: Pr, row: Row) {
    if (
        pr.pullRequestId !== row.id ||
        pr.status.toLowerCase() !== "active" ||
        pr.isDraft ||
        pr.mergeStatus.toLowerCase() !== "succeeded" ||
        pr.lastMergeSourceCommit.commitId.toLowerCase() !==
            row.head.toLowerCase()
    )
        throw new Error(
            "The PR changed or is not ready. Refresh and review it in Azure DevOps.",
        );
}

function mergeStrategy(pr: Pr) {
    const strategy = pr.completionOptions?.mergeStrategy || "noFastForward";
    if (
        !["noFastForward", "squash", "rebase", "rebaseMerge"].includes(strategy)
    )
        throw new Error("The PR merge strategy is unsupported.");
    return strategy;
}

async function readIdentity(
    fetcher: Fetch,
    token: string,
    row: Row,
): Promise<Identity> {
    const subject = claims(token);
    const result = identitySchema.parse(
        await json(
            fetcher,
            token,
            `${baseUrl(row)}/_apis/connectionData?connectOptions=0&lastChangeId=-1&lastChangeId64=-1`,
        ),
    ).authenticatedUser;
    const display = result.providerDisplayName || result.displayName;
    if (!display)
        throw new Error("Azure DevOps did not identify the signed-in account.");
    return { id: result.id, display, ...subject };
}

async function readPr(fetcher: Fetch, token: string, row: Row) {
    return prSchema.parse(
        await json(fetcher, token, baseUrl(row) + prPath(row)),
    );
}

async function checkPolicies(fetcher: Fetch, token: string, row: Row, pr: Pr) {
    const artifact = encodeURIComponent(
        `vstfs:///CodeReview/CodeReviewId/${pr.repository.project.id}/${String(row.id)}`,
    );
    for (let skip = 0; skip < 1000; skip += 100) {
        const url = `${baseUrl(row)}/${encodeURIComponent(row.scope.project)}/_apis/policy/evaluations?artifactId=${artifact}&$top=100&$skip=${String(skip)}&api-version=7.1-preview.1`;
        const page = policySchema.parse(await json(fetcher, token, url)).value;
        if (
            page.some(
                (policy) =>
                    policy.configuration.isEnabled &&
                    policy.configuration.isBlocking &&
                    policy.status.toLowerCase() !== "approved",
            )
        )
            throw new Error("A required Azure DevOps policy has not passed.");
        if (page.length < 100) return;
    }
    throw new Error("Azure DevOps returned too many policies to verify.");
}

export function createReadinessPolicyReader(
    acquire: AcquireToken,
    fetcher: Fetch = fetch,
) {
    return async (input: {
        id: number;
        scope: z.infer<typeof scopeSchema>;
        head: string;
        merge: string;
    }) => {
        const row = rowSchema.parse({
            ...input,
            title: "",
            url: "",
            status: "active",
            mergeStatus: "succeeded",
            checks: {},
        });
        const merge = sha.parse(input.merge).toLowerCase();
        const { accessToken } = await acquire();
        const verify = (pr: Pr) => {
            currentPr(pr, row);
            if (pr.lastMergeCommit?.commitId.toLowerCase() !== merge)
                throw new Error(
                    "The PR merge revision changed during policy verification.",
                );
        };
        const before = await readPr(fetcher, accessToken, row);
        verify(before);
        await checkPolicies(fetcher, accessToken, row, before);
        const after = await readPr(fetcher, accessToken, row);
        verify(after);
        if (
            after.repository.id !== before.repository.id ||
            after.repository.project.id !== before.repository.project.id ||
            after.targetRefName !== before.targetRefName
        )
            throw new Error(
                "The PR target changed during policy verification.",
            );
        return true;
    };
}

export function createCompletionController(
    load: Load,
    acquire: AcquireToken,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
    fetcher: Fetch = fetch,
) {
    const plans = new Map<string, Plan>();
    const mutatingPrs = new Set<string>();
    async function selected(dashboardId: string, url: string, head: string) {
        if (pending.has(dashboardId)) await pending.get(dashboardId);
        const snapshot = snapshotSchema.parse(await load(dashboardId));
        const row = snapshot.rows
            .map((item) => rowSchema.safeParse(item))
            .find((item) => item.success && item.data.url === url)?.data;
        if (!row)
            throw new Error(
                "This PR is not available for completion in the configured dashboard.",
            );
        eligible(row, head);
        return row;
    }
    async function prepare(dashboardId: string, input: unknown) {
        for (const [id, plan] of plans) {
            if (plan.expires < Date.now()) plans.delete(id);
        }
        const request = prepareSchema.parse(input);
        const row = await selected(
            dashboardId,
            request.url,
            request.expectedHead,
        );
        const { accessToken } = await acquire();
        const identity = await readIdentity(fetcher, accessToken, row);
        const pr = await readPr(fetcher, accessToken, row);
        currentPr(pr, row);
        await checkPolicies(fetcher, accessToken, row, pr);
        const strategy = mergeStrategy(pr);
        const requestId = randomUUID();
        plans.set(requestId, {
            dashboardId,
            row,
            pr,
            identity,
            expires: Date.now() + 120000,
        });
        return {
            requestId,
            identity: `${identity.display} (${identity.id})`,
            organization: row.scope.organization,
            project: row.scope.project,
            repository: row.scope.repository,
            title: pr.title,
            id: row.id,
            source: pr.sourceRefName,
            target: pr.targetRefName,
            head: row.head,
            strategy,
        };
    }
    async function complete(dashboardId: string, input: unknown) {
        const { requestId } = confirmSchema.parse(input);
        const plan = plans.get(requestId);
        plans.delete(requestId);
        if (
            !plan ||
            plan.dashboardId !== dashboardId ||
            plan.expires < Date.now()
        )
            throw new Error("The confirmation expired. Review the PR again.");
        if (mutatingDashboards.has(dashboardId))
            throw new Error("Another PR update is in progress.");
        const prKey = [
            plan.row.scope.organization.toLowerCase(),
            plan.pr.repository.project.id.toLowerCase(),
            plan.pr.repository.id.toLowerCase(),
            String(plan.row.id),
        ].join("|");
        if (mutatingPrs.has(prKey))
            throw new Error(
                "A completion request for this PR is already in progress.",
            );
        mutatingDashboards.add(dashboardId);
        mutatingPrs.add(prKey);
        try {
            const row = await selected(
                dashboardId,
                plan.row.url,
                plan.row.head,
            );
            if (
                row.id !== plan.row.id ||
                row.scope.organization !== plan.row.scope.organization ||
                row.scope.project !== plan.row.scope.project ||
                row.scope.repository !== plan.row.scope.repository
            )
                throw new Error("The PR target changed. Review it again.");
            const { accessToken } = await acquire();
            const identity = await readIdentity(fetcher, accessToken, row);
            if (
                identity.id !== plan.identity.id ||
                identity.oid !== plan.identity.oid ||
                identity.tenant !== plan.identity.tenant
            )
                throw new Error(
                    "The Azure CLI account changed. Review the PR again.",
                );
            const pr = await readPr(fetcher, accessToken, row);
            currentPr(pr, row);
            if (
                pr.repository.id !== plan.pr.repository.id ||
                pr.repository.project.id !== plan.pr.repository.project.id ||
                pr.title !== plan.pr.title ||
                pr.sourceRefName !== plan.pr.sourceRefName ||
                pr.targetRefName !== plan.pr.targetRefName
            )
                throw new Error("The PR target changed. Review it again.");
            await checkPolicies(fetcher, accessToken, row, pr);
            const strategy = mergeStrategy(pr);
            if (strategy !== mergeStrategy(plan.pr))
                throw new Error(
                    "The PR merge strategy changed. Review it again.",
                );
            const body = JSON.stringify({
                status: "completed",
                lastMergeSourceCommit: { commitId: plan.row.head },
                completionOptions: {
                    bypassPolicy: false,
                    deleteSourceBranch: false,
                    transitionWorkItems: false,
                    mergeStrategy: strategy,
                },
            });
            let writeError = false;
            try {
                await json(fetcher, accessToken, baseUrl(row) + prPath(row), {
                    method: "PATCH",
                    body,
                });
            } catch {
                writeError = true;
            }
            try {
                const result = await readPr(fetcher, accessToken, row);
                if (
                    result.status.toLowerCase() === "completed" &&
                    result.lastMergeSourceCommit.commitId.toLowerCase() ===
                        plan.row.head.toLowerCase()
                )
                    return { status: "completed" as const };
            } catch {
                // A failed read cannot establish whether the completion succeeded.
            }
            throw new Error(
                writeError
                    ? "The completion request was not confirmed. Check Azure DevOps before trying again."
                    : "Completion was sent but is not yet confirmed. Check Azure DevOps before trying again.",
            );
        } finally {
            mutatingDashboards.delete(dashboardId);
            mutatingPrs.delete(prKey);
        }
    }
    return { prepare, complete };
}
