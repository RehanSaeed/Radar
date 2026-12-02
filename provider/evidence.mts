import * as z from "zod/mini";
import {
    columns,
    reviewApprovalColor,
    reviewApprovalText,
} from "./pr-status.mjs";

const text = z.nullish(z.string());
const flag = z.nullish(z.boolean());
const identifier = z.nullish(z.union([z.number(), z.string()]));
const identitySchema = z.looseObject({
    id: text,
    uniqueName: text,
    displayName: text,
    imageUrl: text,
    _links: z.nullish(
        z.looseObject({
            avatar: z.nullish(z.looseObject({ href: text })),
        }),
    ),
    isContainer: flag,
    isRequired: flag,
    vote: z.nullish(z.number()),
});
const prSchema = z.looseObject({
    pullRequestId: identifier,
    createdBy: z.nullish(identitySchema),
    reviewers: z.nullish(z.array(identitySchema)),
    creationDate: text,
    description: text,
    isDraft: flag,
    autoCompleteSetBy: z.nullish(identitySchema),
    lastMergeCommit: z.nullish(z.looseObject({ commitId: text })),
});
const commentSchema = z.looseObject({
    id: identifier,
    author: z.nullish(identitySchema),
    content: text,
    commentType: text,
    isDeleted: flag,
    publishedDate: text,
    firstPublishedDate: text,
});
const threadSchema = z.looseObject({
    id: identifier,
    isDeleted: flag,
    status: text,
    comments: z.nullish(z.array(commentSchema)),
});
const avatarThreadsSchema = z.array(
    z.object({
        id: identifier,
        comments: z.nullish(
            z.array(
                z.object({
                    id: identifier,
                    author: z.nullish(identitySchema),
                }),
            ),
        ),
    }),
);
const buildSchema = z.looseObject({
    id: identifier,
    definitionId: identifier,
    definitionName: text,
    sourceVersion: text,
    status: text,
    result: text,
    queueTime: text,
});
const buildPageSchema = z.nullish(
    z.looseObject({
        items: z.array(buildSchema),
        continuationToken: text,
    }),
);
const scopeSchema = z.looseObject({
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const optionsSchema = z.looseObject({ ui: z.optional(z.boolean()) });
type Build = z.infer<typeof buildSchema>;
const identityAvatar = (
    identity: z.infer<typeof identitySchema> | null | undefined,
) => identity?.imageUrl || identity?._links?.avatar?.href || null;
type Color = "gray" | "green" | "amber" | "red";
type Check = {
    color: Color;
    text: string;
    detail: string;
    url?: string;
    requiredRemaining?: number | null;
    blockingCount?: number;
};

const buildDate = (date: string | null | undefined) =>
    new Date(date === null ? 0 : (date ?? Number.NaN));

export function light(
    color: Color,
    text: string,
    detail = text,
    url?: string,
): Check {
    return { color, text, detail, ...(url ? { url } : {}) };
}

export type CommentAvatarReference = {
    /** Thread containing the representative comment for an author. */
    threadId: string;
    /** Comment identifier within that thread. */
    commentId: string;
};

function collectCommentAuthors(
    prInput: unknown,
    threadInput: unknown,
    avatarInput: unknown = [],
) {
    if (!threadInput) return null;
    const pr = z.parse(prSchema, prInput);
    const threads = z.parse(z.array(threadSchema), threadInput);
    const avatars = new Map<string, z.infer<typeof identitySchema>>();
    for (const thread of z.parse(avatarThreadsSchema, avatarInput))
        for (const comment of thread.comments || [])
            if (thread.id != null && comment.id != null && comment.author)
                avatars.set(
                    JSON.stringify([String(thread.id), String(comment.id)]),
                    comment.author,
                );
    const identities = [...(pr.reviewers || []), pr.createdBy].filter(
        (identity) => identity != null,
    );
    const authors = new Map<
        string,
        {
            name: string;
            count: number;
            avatarUrl: string | null;
            reference: CommentAvatarReference | null;
        }
    >();
    for (const thread of threads) {
        if (thread.isDeleted || thread.status !== "Active") continue;
        for (const comment of thread.comments || []) {
            if (
                comment.isDeleted ||
                comment.commentType === "System" ||
                !comment.content?.trim()
            )
                continue;
            const author = comment.author || {};
            const name = author.displayName || "Unknown author";
            const key = author.id || author.uniqueName?.toLowerCase() || name;
            const identity = identities.find(
                (item) =>
                    (author.id && item.id === author.id) ||
                    (author.uniqueName &&
                        item.uniqueName?.toLowerCase() ===
                            author.uniqueName.toLowerCase()) ||
                    item.displayName === name,
            );
            const avatar =
                identityAvatar(author) ||
                identityAvatar(identity) ||
                identityAvatar(
                    avatars.get(
                        JSON.stringify([String(thread.id), String(comment.id)]),
                    ),
                );
            if (!authors.has(key)) {
                authors.set(key, {
                    name,
                    count: 0,
                    avatarUrl: avatar,
                    reference: null,
                });
            }
            const entry = authors.get(key);
            if (!entry) throw new Error("Unable to record comment author.");
            entry.avatarUrl ||= avatar;
            if (!entry.reference && thread.id != null && comment.id != null)
                entry.reference = {
                    threadId: String(thread.id),
                    commentId: String(comment.id),
                };
            entry.count++;
        }
    }
    return [...authors.values()].sort(
        (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
}

export function commentAuthors(
    prInput: unknown,
    threadInput: unknown,
    avatarInput: unknown = [],
) {
    return (
        collectCommentAuthors(prInput, threadInput, avatarInput)?.map(
            ({ name, count, avatarUrl }) => ({ name, count, avatarUrl }),
        ) || null
    );
}

export function missingCommentAvatarReferences(
    prInput: unknown,
    threadInput: unknown,
) {
    return (collectCommentAuthors(prInput, threadInput) || []).flatMap(
        ({ avatarUrl, reference }) =>
            !avatarUrl && reference ? [reference] : [],
    );
}

export function commentAvatarThread(
    reference: CommentAvatarReference,
    input: unknown,
) {
    const comment = z.parse(commentSchema, input);
    if (comment.id == null || String(comment.id) !== reference.commentId)
        throw new Error(
            "Comment photo metadata returned an unexpected comment.",
        );
    return {
        id: reference.threadId,
        comments: [{ id: comment.id, author: comment.author }],
    };
}

export function reviewParticipants(prInput: unknown) {
    const pr = z.parse(prSchema, prInput);
    return (pr.reviewers || [])
        .filter(
            (item) =>
                item.id !== pr.createdBy?.id &&
                item.vote !== 0 &&
                typeof item.vote === "number" &&
                Number.isFinite(item.vote),
        )
        .map((item) => ({
            name: item.displayName || "Unnamed reviewer",
            avatarUrl: identityAvatar(item),
            isGroup: !!item.isContainer,
            color:
                (item.vote ?? 0) >= 5
                    ? "green"
                    : (item.vote ?? 0) < 0
                      ? "red"
                      : "amber",
            verdict:
                item.vote === 10
                    ? "Approved"
                    : item.vote === 5
                      ? "Approved with suggestions"
                      : item.vote === -10
                        ? "Rejected"
                        : item.vote === -5
                          ? "Waiting for author"
                          : `Vote ${String(item.vote)}`,
        }));
}

export function classify(
    prInput: unknown,
    threadInput: unknown,
    buildInput: unknown,
    optionsInput: unknown,
    url: string,
) {
    const pr = z.parse(prSchema, prInput);
    const threads = z.parse(z.nullish(z.array(threadSchema)), threadInput);
    const buildPage = z.parse(buildPageSchema, buildInput);
    const options = z.parse(optionsSchema, optionsInput);
    const unknown = (message: string) =>
        light("gray", "Unknown", message, url + "?_a=policies");
    const checks: Record<string, Check> = Object.fromEntries(
        columns.map(([key]) => [key, unknown("This check has not been read.")]),
    );
    const merge = pr.lastMergeCommit?.commitId;
    if (buildPage) {
        const latest = new Map<number | string | null | undefined, Build>();
        for (const build of buildPage.items) {
            if (!merge || build.sourceVersion !== merge) continue;
            const previous = latest.get(build.definitionId);
            if (
                !previous ||
                buildDate(build.queueTime) > buildDate(previous.queueTime)
            )
                latest.set(build.definitionId, build);
        }
        const builds = [...latest.values()];
        const failed = builds.filter(
            (item) =>
                item.result === "Failed" ||
                item.result === "PartiallySucceeded",
        );
        const stopped = builds.filter((item) => item.result === "Canceled");
        const running = builds.filter((item) => item.status !== "Completed");
        const detail = builds
            .map(
                (item) =>
                    `${String(item.definitionName)}: ${String(item.result || item.status)} (#${String(item.id)})`,
            )
            .join("\n");
        if (failed.length || stopped.length)
            checks.build = light(
                "red",
                [
                    failed.length ? `${String(failed.length)} failed` : "",
                    stopped.length ? `${String(stopped.length)} stopped` : "",
                ]
                    .filter(Boolean)
                    .join(" · "),
                detail,
                url + "?_a=policies",
            );
        else if (running.length)
            checks.build = light(
                "amber",
                `${String(running.length)} running / queued`,
                detail,
                url + "?_a=policies",
            );
        else if (builds.some((item) => item.result !== "Succeeded"))
            checks.build = light(
                "gray",
                "Unknown",
                "A current-merge build has no confirmed successful result.",
                url + "?_a=policies",
            );
        else if (builds.length)
            checks.build = light(
                buildPage.continuationToken ? "amber" : "green",
                `${String(builds.length)} passed${buildPage.continuationToken ? " (partial)" : ""}`,
                detail +
                    "\nBuild runs only; this is not an all-policies verdict.",
                url + "?_a=policies",
            );
        else
            checks.build = light(
                "gray",
                "No current-merge builds",
                "No runs matched the PR's current merge SHA. Older passing runs do not establish current-head success.",
                url + "?_a=policies",
            );
    }
    const reviewers =
        pr.reviewers?.filter((item) => item.id !== pr.createdBy?.id) || [];
    const blocking = reviewers.filter((item) => (item.vote ?? 0) < 0);
    const approvals = reviewers.filter((item) => (item.vote ?? 0) >= 5);
    const required = reviewers.filter((item) => item.isRequired);
    const remaining = required.length
        ? required.filter((item) => !((item.vote ?? 0) >= 5)).length
        : null;
    const reviewDetail = `${String(approvals.length)} approved, ${String(blocking.length)} changes requested, ${String(reviewers.filter((item) => item.vote === 0).length)} pending. Counts cover explicitly required reviewers; the minimum-approval policy and latest-iteration validity are not exposed.`;
    checks.reviewers = {
        ...light(
            reviewApprovalColor(remaining, blocking.length > 0),
            reviewApprovalText(
                reviewers.map((item) => ({
                    required: item.isRequired ?? undefined,
                    vote: item.vote,
                })),
            ),
            reviewDetail,
            url,
        ),
        requiredRemaining: remaining,
        blockingCount: blocking.length,
    };
    if (threads) {
        const active = threads.filter(
            (item) =>
                !item.isDeleted &&
                (item.status === "Active" || item.status === "Pending"),
        );
        const comments = active
            .flatMap((item) => item.comments || [])
            .filter(
                (item) =>
                    !item.isDeleted &&
                    item.commentType !== "System" &&
                    item.content?.trim(),
            );
        const unknown = threads.some(
            (item) =>
                !item.isDeleted &&
                ![
                    "Active",
                    "Pending",
                    "Fixed",
                    "Closed",
                    "WontFix",
                    "ByDesign",
                ].includes(item.status || ""),
        );
        checks.comments = light(
            active.length ? "red" : unknown ? "gray" : "green",
            unknown && !active.length
                ? "Unknown"
                : `${String(comments.length)} active comment${comments.length === 1 ? "" : "s"}`,
            `${String(active.length)} active or pending threads. Non-deleted comments in those threads, excluding system comments. Replies are included; this is not a count of distinct findings.`,
            url + "?_a=overview",
        );
    }
    checks.presence = unknown(
        "The repository's Proof of Presence policy is not exposed by the available read connector. No policy verdict has been inferred.",
    );
    checks.diff =
        options.ui === false
            ? light(
                  "gray",
                  "Not applicable",
                  "This workstream is configured as non-UI.",
              )
            : unknown(
                  "Screenshot comparison and its approval have not been verified for this PR revision.",
              );
    checks.autocomplete = pr.isDraft
        ? light(
              "gray",
              "Not applicable",
              "Auto-complete is not actionable while this PR is a draft.",
              url,
          )
        : light(
              pr.autoCompleteSetBy ? "green" : "red",
              pr.autoCompleteSetBy ? "On" : "Off",
              "Observed autoCompleteSetBy on the PR. Enabling auto-complete permits Azure DevOps to merge when its requirements are met; changing it requires confirmation.",
              url,
          );
    const screenshots = /!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc\s*=/i.test(
        pr.description || "",
    );
    checks.screenshots =
        options.ui === false
            ? light(
                  "gray",
                  "Not applicable",
                  "This workstream is configured as non-UI.",
              )
            : light(
                  screenshots ? "green" : "red",
                  screenshots ? "Present" : "Missing",
                  "Image markup in the PR description. Image content, availability and revision freshness are not verified.",
                  url,
              );
    checks.requested = light(
        pr.isDraft ? "gray" : reviewers.length ? "green" : "amber",
        pr.isDraft
            ? "Draft"
            : reviewers.length
              ? "Reviewers assigned"
              : "Not requested",
        "Review request means a non-draft PR with assigned reviewers; it does not imply a reviewer has begun work.",
        url,
    );
    return checks;
}

export function evidenceDetails(
    prInput: unknown,
    threadInput: unknown,
    buildInput: unknown,
    scopeInput: unknown,
    url: string,
) {
    const pr = z.parse(prSchema, prInput);
    const threads = z.parse(z.nullable(z.array(threadSchema)), threadInput);
    const buildPage = z.parse(buildPageSchema, buildInput);
    const scope = z.parse(scopeSchema, scopeInput);
    const builds = (buildPage?.items || []).filter(
        (item) =>
            item.sourceVersion === pr.lastMergeCommit?.commitId &&
            pr.lastMergeCommit?.commitId,
    );
    const latest = new Map<number | string | null | undefined, Build>();
    for (const build of builds) {
        const previous = latest.get(build.definitionId);
        if (
            !previous ||
            buildDate(build.queueTime) > buildDate(previous.queueTime)
        )
            latest.set(build.definitionId, build);
    }
    const events: { id: string; date: string; kind: string; source: string }[] =
        [];
    const prefix = `${scope.organization.toLowerCase()}/${scope.project.toLowerCase()}/${scope.repository.toLowerCase()}`;
    function event(
        id: string,
        date: string | null | undefined,
        kind: string,
        source: string,
    ) {
        if (typeof date === "string" && Number.isFinite(Date.parse(date)))
            events.push({
                id: prefix + "/" + id,
                date: new Date(date).toISOString().slice(0, 10),
                kind,
                source,
            });
    }
    event("pr/" + String(pr.pullRequestId), pr.creationDate, "PR opened", url);
    for (const thread of threads || []) {
        if (thread.isDeleted) continue;
        for (const comment of thread.comments || []) {
            if (
                comment.isDeleted ||
                comment.commentType === "System" ||
                !comment.content?.trim()
            )
                continue;
            event(
                `pr/${String(pr.pullRequestId)}/thread/${String(thread.id)}/comment/${String(comment.id)}`,
                comment.publishedDate || comment.firstPublishedDate,
                "Comment",
                url,
            );
        }
    }
    for (const build of buildPage?.items || [])
        event(
            "build/" + String(build.id),
            build.queueTime,
            "Build queued",
            `https://dev.azure.com/${encodeURIComponent(scope.organization)}/${encodeURIComponent(scope.project)}/_build/results?buildId=${String(build.id)}`,
        );
    return {
        events,
        activityPartial:
            threads === null || !buildPage || !!buildPage.continuationToken,
        builds: [...latest.values()].map((item) => ({
            id: item.id,
            name: item.definitionName || "Pipeline",
            status: item.result || item.status,
            color:
                item.result === "Failed" ||
                item.result === "Canceled" ||
                item.result === "PartiallySucceeded"
                    ? "red"
                    : item.status !== "Completed"
                      ? "amber"
                      : item.result === "Succeeded"
                        ? "green"
                        : "gray",
            url: `https://dev.azure.com/${encodeURIComponent(scope.organization)}/${encodeURIComponent(scope.project)}/_build/results?buildId=${String(item.id)}`,
        })),
        reviewers: (pr.reviewers || [])
            .filter((item) => item.id !== pr.createdBy?.id)
            .map((item) => ({
                name: item.displayName || "Unnamed reviewer",
                avatarUrl: identityAvatar(item),
                isGroup: !!item.isContainer,
                required: !!item.isRequired,
                vote:
                    typeof item.vote === "number" && Number.isFinite(item.vote)
                        ? item.vote
                        : null,
                color:
                    (item.vote ?? 0) >= 5
                        ? "green"
                        : (item.vote ?? 0) < 0
                          ? "red"
                          : typeof item.vote === "number" &&
                              Number.isFinite(item.vote)
                            ? "amber"
                            : "gray",
                verdict:
                    item.vote === 10
                        ? "Approved"
                        : item.vote === 5
                          ? "Approved with suggestions"
                          : item.vote === -10
                            ? "Rejected"
                            : item.vote === -5
                              ? "Waiting for author"
                              : item.vote === 0
                                ? "Pending"
                                : "Unknown vote",
            })),
        threads:
            threads === null
                ? null
                : {
                      active: threads.filter(
                          (item) => !item.isDeleted && item.status === "Active",
                      ).length,
                      other: threads.filter(
                          (item) => !item.isDeleted && item.status !== "Active",
                      ).length,
                  },
        screenshotCount:
            (pr.description || "").match(
                /!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc\s*=/gi,
            )?.length || 0,
        mergeRevision: pr.lastMergeCommit?.commitId || null,
        autoCompleteBy: pr.autoCompleteSetBy?.displayName || null,
    };
}
