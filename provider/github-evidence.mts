import type { Row } from "../ui/contracts";
import {
    parseGithubChecks,
    parseGithubReviews,
    parseGithubStatus,
    parseGithubThreads,
} from "../ui/github-pr-schema";
import { light } from "./evidence.mjs";
import type { GithubApi, GithubPullRequest } from "./github-pr.mjs";

function githubLink(
    value: string | null | undefined,
    prUrl: string,
    pattern: RegExp,
) {
    if (!value) return undefined;
    try {
        const url = new URL(value);
        const pr = new URL(prUrl);
        if (
            url.protocol !== "https:" ||
            url.origin !== pr.origin ||
            url.username ||
            url.password ||
            !pattern.test(url.pathname + url.search + url.hash)
        )
            return undefined;
        return url.href;
    } catch {
        return undefined;
    }
}

export async function readGithubEvidence(
    api: GithubApi,
    args: { owner: string; repo: string; pullNumber: number },
    pr: GithubPullRequest,
) {
    const url = pr.html_url;
    const images = [
        ...(pr.body || "").matchAll(
            /!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc\s*=/gi,
        ),
    ].length;
    const details: NonNullable<Row["evidence"]> = {
        screenshotCount: images,
        reviewRequestsKnown: pr.requested_reviewers !== undefined,
        autoCompleteBy:
            typeof pr.auto_merge?.enabled_by === "string"
                ? pr.auto_merge.enabled_by
                : pr.auto_merge?.enabled_by?.login,
        reviewers: [
            ...(pr.requested_reviewers || []).map((user) => ({
                name: typeof user === "string" ? user : user.login,
                avatarUrl:
                    typeof user === "string" ? undefined : user.avatar_url,
                color: "amber" as const,
                verdict: "Review requested",
            })),
            ...(pr.requested_teams || []).map((team) => ({
                name: team.name,
                isGroup: true,
                color: "amber" as const,
                verdict: "Team review requested",
            })),
        ],
    };
    const checks: Row["checks"] = {
        build: light(
            "gray",
            "Unknown",
            "Current-head checks are unavailable.",
            url + "/checks",
        ),
        reviewers: light("gray", "Unknown", "Reviews are unavailable.", url),
        comments: light(
            "gray",
            "Unknown",
            "Review threads are unavailable.",
            url,
        ),
        autocomplete: light(
            pr.draft || pr.auto_merge === undefined
                ? "gray"
                : pr.auto_merge
                  ? "green"
                  : "red",
            pr.draft
                ? "Not applicable"
                : pr.auto_merge === undefined
                  ? "Unknown"
                  : pr.auto_merge
                    ? "On"
                    : "Off",
            "GitHub auto-merge configuration, not a guarantee of merge eligibility.",
            url,
        ),
        requested: light(
            pr.draft || pr.requested_reviewers === undefined
                ? "gray"
                : pr.requested_reviewers.length || pr.requested_teams?.length
                  ? "green"
                  : "amber",
            pr.draft
                ? "Draft"
                : pr.requested_reviewers === undefined
                  ? "Unknown"
                  : pr.requested_reviewers.length || pr.requested_teams?.length
                    ? "Reviewers assigned"
                    : "No user requests",
            pr.requested_reviewers === undefined
                ? "GitHub did not return outstanding user-reviewer requests; refresh or check GitHub before requesting a Copilot review."
                : "Outstanding GitHub review requests; submitted reviews are shown separately. Minimized connector responses may omit team requests.",
            url,
        ),
        presence: light(
            "gray",
            "Unknown",
            "No repository-specific Proof of Presence policy has been evaluated.",
            url,
        ),
        screenshots: light(
            images ? "green" : "red",
            images ? "Present" : "Missing",
            "Image markup in the PR body; image content and revision freshness are not verified.",
            url,
        ),
        diff: light(
            "gray",
            "Unknown",
            "Screenshot comparison has not been verified for this revision.",
            url,
        ),
    };
    const errors: string[] = [];
    const read = async <T,>(
        method: string,
        parse: (value: unknown) => T,
    ): Promise<T | undefined> => {
        try {
            return parse(
                await api("pull_request_read", {
                    ...args,
                    method,
                    perPage: 100,
                }),
            );
        } catch (error) {
            if (error instanceof Error && "retryAt" in error) throw error;
            const message =
                error instanceof Error ? error.message : String(error);
            errors.push(`${method}: ${message}`);
            return undefined;
        }
    };
    const status = await read("get_status", parseGithubStatus);
    const runs = await read("get_check_runs", parseGithubChecks);
    if (status && runs) {
        const current =
            status.sha === pr.head.sha &&
            runs.check_runs.every(
                (run) => !run.head_sha || run.head_sha === pr.head.sha,
            );
        const failed =
            status.statuses.some((item) =>
                ["failure", "error"].includes(item.state),
            ) ||
            runs.check_runs.some((run) =>
                [
                    "failure",
                    "cancelled",
                    "timed_out",
                    "action_required",
                    "startup_failure",
                    "stale",
                ].includes(run.conclusion || ""),
            );
        const pending =
            status.statuses.some((item) => item.state === "pending") ||
            runs.check_runs.some((run) => run.status !== "completed");
        const complete =
            runs.total_count === runs.check_runs.length &&
            status.total_count === status.statuses.length;
        const known =
            status.statuses.every((item) =>
                ["success", "failure", "error", "pending"].includes(item.state),
            ) &&
            runs.check_runs.every(
                (run) =>
                    run.status !== "completed" ||
                    [
                        "success",
                        "neutral",
                        "skipped",
                        "failure",
                        "cancelled",
                        "timed_out",
                        "action_required",
                        "startup_failure",
                        "stale",
                    ].includes(run.conclusion || ""),
            );
        const count = status.statuses.length + runs.check_runs.length;
        let buildUrl = url + "/checks";
        if (current && complete) {
            const repoPath = new URL(url).pathname.replace(/\/pull\/\d+$/, "");
            const failedRuns = runs.check_runs.filter((run) =>
                [
                    "failure",
                    "cancelled",
                    "timed_out",
                    "action_required",
                    "startup_failure",
                    "stale",
                ].includes(run.conclusion || ""),
            );
            const failedStatuses = status.statuses.some((item) =>
                ["failure", "error"].includes(item.state),
            );
            const target =
                failedRuns.length === 1 && !failedStatuses
                    ? failedRuns[0]
                    : count === 1 && runs.check_runs.length === 1
                      ? runs.check_runs[0]
                      : undefined;
            if (target)
                buildUrl =
                    githubLink(
                        target.html_url,
                        url,
                        new RegExp(
                            `^${escapeRegExp(repoPath)}/(?:runs/${String(target.id)}|actions/runs/\\d+/job/${String(target.id)})$`,
                        ),
                    ) || buildUrl;
        }
        checks.build = light(
            !current
                ? "gray"
                : failed
                  ? "red"
                  : pending || !complete
                    ? "amber"
                    : count && known
                      ? "green"
                      : "gray",
            !current
                ? "Head changed"
                : failed
                  ? "Checks failing"
                  : pending
                    ? "Checks pending"
                    : !complete
                      ? "Partial checks"
                      : !known
                        ? "Unknown"
                        : count
                          ? `${String(count)} check${count === 1 ? "" : "s"} passed`
                          : "No checks",
            [
                ...status.statuses.map(
                    (item) => `${item.context}: ${item.state}`,
                ),
                ...runs.check_runs.map(
                    (run) => `${run.name}: ${run.conclusion || run.status}`,
                ),
                "Observed commit statuses and check runs only, not a branch-protection or merge-readiness verdict.",
            ].join("\n"),
            buildUrl,
        );
    }
    const reviews = await read("get_reviews", parseGithubReviews);
    const reviewers: NonNullable<Row["reviewers"]> = [];
    if (reviews) {
        const latest = new Map<string, (typeof reviews)[number]>();
        for (const review of reviews) {
            if (
                !review.user ||
                review.state === "COMMENTED" ||
                review.state === "PENDING"
            )
                continue;
            const key = review.user.login.toLowerCase();
            const previous = latest.get(key);
            if (
                !previous ||
                (review.submitted_at || "") >= (previous.submitted_at || "")
            )
                latest.set(key, review);
        }
        for (const review of latest.values()) {
            if (!review.user) continue;
            const current = review.commit_id === pr.head.sha;
            reviewers.push({
                name: review.user.login,
                avatarUrl: review.user.avatar_url,
                color:
                    review.state === "CHANGES_REQUESTED"
                        ? "red"
                        : review.state === "APPROVED" && current
                          ? "green"
                          : "gray",
                verdict:
                    review.state === "APPROVED" && !current
                        ? "Approved an older revision"
                        : review.state,
            });
        }
        const blocking = reviewers.filter(
            (reviewer) => reviewer.color === "red",
        ).length;
        const approved = reviewers.filter(
            (reviewer) => reviewer.color === "green",
        ).length;
        checks.reviewers = light(
            blocking ? "red" : "gray",
            `${String(approved)} approved · ${String(blocking)} changes requested${reviews.length === 100 ? " (partial)" : ""}`,
            "Latest submitted verdict per reviewer. Older-head approvals are not counted. Required approval policy is unavailable; approvals do not establish readiness.",
            url + "/files",
        );
    }
    const threads = await read("get_review_comments", parseGithubThreads);
    if (threads) {
        const active = threads.review_threads.filter(
            (thread) => !thread.is_resolved,
        );
        const count = active.reduce(
            (total, thread) => total + thread.total_count,
            0,
        );
        details.threads = {
            active: active.length,
            other: threads.review_threads.length - active.length,
        };
        checks.comments = light(
            active.length
                ? "red"
                : threads.pageInfo.hasNextPage
                  ? "gray"
                  : "green",
            `${String(count)} active comments${threads.pageInfo.hasNextPage ? " (partial)" : ""}`,
            `${String(active.length)} unresolved review threads. Resolved threads and general PR conversation comments are excluded.`,
            url + "/files",
        );
    }

    function escapeRegExp(value: string) {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    return { checks, reviewers, details, errors };
}
