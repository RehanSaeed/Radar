import { afterEach, expect, it, vi } from "vitest";
import { ref } from "vue";
import { createActions } from "./actions";
import { chat, row, snapshot } from "./test/fixtures";
import type { Row, Snapshot } from "./contracts";
afterEach(() => vi.unstubAllGlobals());
const setup = () => {
  const state = ref<Snapshot | undefined>(snapshot());
  const mutation = ref(false);
  const actions = createActions(state, mutation);
  const button = document.createElement("button");
  button.id = "synthetic-action";
  return { actions, state, mutation, button };
};
const requestBody = (call?: Parameters<typeof fetch>): unknown => {
  const body = call?.[1]?.body;
  if (typeof body !== "string") throw Error("Expected a JSON request body.");
  const data: unknown = JSON.parse(body);
  return data;
};
it("does not submit any estimate request until explicit confirmation and sends the reviewed scope once", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(JSON.stringify({ status: "submitted", count: 1 })),
    );
  vi.stubGlobal("fetch", fetcher);
  const { actions, state, mutation, button } = setup();
  const items = state.value?.workItems || [];
  actions.estimates(chat, items, button);
  expect(fetcher).not.toHaveBeenCalled();
  expect(mutation.value).toBe(true);
  await actions.confirm();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(1);
  const body = requestBody(fetcher.mock.calls[0]);
  expect(body).toMatchObject({
    chatUrl: chat.url,
    expectedItems: [items[0].url],
  });
  expect(actions.dialog?.result).toContain("does not confirm estimate updates");
  actions.close();
  expect(mutation.value).toBe(false);
});
it("rejects changed estimate/fix scope before opening a dialog", () => {
  const { actions, button } = setup();
  actions.estimates(chat, [{ id: 99 }], button);
  expect(actions.dialog).toBeNull();
  expect(actions.error).toContain("linked work items changed");
  actions.fix(row({ sessions: [] }), chat, button, "build");
  // The actual snapshot, not an arbitrary supplied row, validates the head.
  actions.close();
  actions.fix(row({ head: "obsolete" }), chat, button, "build");
  expect(actions.dialog).toBeNull();
  expect(actions.error).toContain("revision changed");
});
it("failed fix submissions are explicit and cannot be automatically retried", async () => {
  const fetcher = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ error: "The PR revision changed." }), {
      status: 500,
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  actions.fix(row(), chat, button, "build");
  await actions.confirm();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(actions.dialog?.result).toContain("No automatic retry");
  expect(actions.dialog?.finished).toBe(true);
});
it("unconfirmed delivery status is not reported as a successful fix", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ status: "unconfirmed" })),
      ),
  );
  const { actions, button } = setup();
  actions.fix(row(), chat, button, "build");
  await actions.confirm();
  expect(actions.dialog?.result).toContain("did not confirm");
});
it("review feedback requires confirmation and reports submission rather than completion", async () => {
  const review = row({
    scope: {
      provider: "azure-devops",
      organization: "example",
      project: "project",
      repository: "repo",
    },
    checks: {
      ...row().checks,
      comments: { color: "red", text: "2 active comments" },
    },
    evidence: { threads: { active: 1, other: 0 } },
    commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ status: "submitted" })));
  vi.stubGlobal("fetch", fetcher);
  const { actions, state, button } = setup();
  state.value = snapshot({ rows: [review] });
  actions.messaging = false;
  actions.fix(review, chat, button, "review");
  expect(actions.dialog).toBeNull();
  expect(actions.error).toContain("does not expose chat messaging");
  actions.messaging = true;
  actions.fix(review, chat, button, "review");
  expect(actions.dialog?.description).toContain("may include replies");
  expect(actions.dialog?.description).toContain("1 active review thread");
  expect(actions.dialog?.prompt).toContain("active review threads");
  actions.close();
  expect(fetcher).not.toHaveBeenCalled();
  actions.fix(review, chat, button, "review");
  await actions.confirm();
  expect(requestBody(fetcher.mock.calls[0])).toMatchObject({
    kind: "review",
    chatUrl: chat.url,
    prUrl: review.url,
    expectedHead: "revision",
  });
  expect(actions.dialog?.result).toContain("Request submitted");
  expect(actions.dialog?.result).toContain("agent will report");
  expect(actions.dialog?.result).toContain(
    "does not mean feedback was addressed or threads were resolved",
  );
});
it("human review requests explain verified evidence and notifications before sending a linked-agent message", async () => {
  const review = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ status: "submitted" })));
  vi.stubGlobal("fetch", fetcher);
  const { actions, state, button } = setup();
  state.value = snapshot({ rows: [review] });
  actions.requestHumanReview(review, chat, button);
  expect(actions.dialog?.description).toContain("verified ownership or team");
  expect(actions.dialog?.description).toContain("may notify the person");
  expect(actions.dialog?.prompt).toContain("Do not guess");
  expect(actions.dialog?.prompt).toContain(
    "provider account and request permissions",
  );
  expect(fetcher).not.toHaveBeenCalled();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/request-review");
  expect(requestBody(fetcher.mock.calls[0])).toMatchObject({
    chatUrl: chat.url,
    prUrl: review.url,
    expectedHead: review.head,
  });
  expect(actions.dialog?.result).toContain("does not confirm");
  expect(actions.dialog?.result).not.toContain("request was requested");
});
it("requests a GitHub Copilot review only after confirmation and consumes the attempt", async () => {
  const github = row({
    id: 42,
    title: "Synthetic GitHub PR",
    url: "https://github.com/example/repo/pull/42",
    head: "a".repeat(40),
    scope: {
      provider: "github",
      account: "selected",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
    checks: {
      ...row().checks,
      requested: { color: "amber", text: "No user requests" },
    },
    evidence: { reviewers: [], reviewRequestsKnown: true },
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ status: "submitted" })));
  vi.stubGlobal("fetch", fetcher);
  const { actions, state, button } = setup();
  actions.githubReviewAvailable = true;
  state.value = snapshot({ rows: [github] });
  actions.requestGithubReview(github, button);
  expect(actions.dialog?.description).toContain("selected GitHub account");
  expect(fetcher).not.toHaveBeenCalled();
  actions.close();
  expect(fetcher).not.toHaveBeenCalled();

  actions.requestGithubReview(github, button);
  await actions.confirm();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/github-review");
  expect(requestBody(fetcher.mock.calls[0])).toMatchObject({
    prUrl: github.url,
    expectedHead: github.head,
  });
  expect(actions.dialog?.result).toContain(
    "does not confirm that a review is complete",
  );
  expect(actions.githubReviewAttempted(github)).toBe(true);
});
it("keeps the GitHub review action blocked when its MCP capability is unavailable", () => {
  const github = row({
    url: "https://github.com/example/repo/pull/42",
    scope: {
      provider: "github",
      account: "selected",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const { actions, state, button } = setup();
  state.value = snapshot({ rows: [github] });
  actions.requestGithubReview(github, button);
  expect(actions.dialog).toBeNull();
  expect(actions.error).toContain("does not expose Copilot review requests");
});
it("summary requests preview exact report-only text and distinguish acceptance from completion", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ status: "submitted" })));
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  actions.summary(chat, button);
  expect(fetcher).not.toHaveBeenCalled();
  expect(actions.dialog?.prompt).toContain("report-only");
  expect(actions.dialog?.prompt).toContain(
    "Do not modify code, files, branches",
  );
  expect(actions.dialog?.description).toContain(
    "will not ask the agent to make changes",
  );
  await actions.confirm();
  expect(requestBody(fetcher.mock.calls[0])).toMatchObject({
    chatUrl: chat.url,
    expectedPrompt: actions.dialog?.prompt,
  });
  expect(fetcher.mock.calls[0][0]).toBe("/request-summary");
  expect(actions.dialog?.result).toContain("host accepted");
  expect(actions.dialog?.result).toContain("does not mean the agent completed");
});
it("auto-complete explicitly warns about merging and reads the confirmed state after the guarded POST", async () => {
  const data = snapshot();
  data.rows[0].checks.autocomplete.text = "On";
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ enabled: true, verified: true })),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify(data)));
  vi.stubGlobal("fetch", fetcher);
  const { actions, state, button } = setup();
  actions.autocomplete(row(), button);
  expect(actions.dialog?.description).toContain(
    "may merge this PR automatically",
  );
  expect(fetcher).not.toHaveBeenCalled();
  await actions.confirm();
  expect(fetcher.mock.calls[0][0]).toBe("/autocomplete");
  const body = requestBody(fetcher.mock.calls[0]);
  expect(body).toEqual({
    url: row().url,
    expectedHead: "revision",
    enabled: true,
    expectedEnabled: false,
  });
  expect(fetcher.mock.calls[1][0]).toBe("/state");
  expect(state.value?.rows[0].checks.autocomplete.text).toBe("On");
});
it("prepares completion and requires explicit confirmation before sending the reviewed request", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        requestId: "11111111-1111-4111-8111-111111111111",
        identity: "Synthetic user",
        organization: "synthetic",
        project: "project",
        repository: "repo",
        strategy: "squash",
        title: "Synthetic PR",
        id: 1,
        source: "refs/heads/source",
        target: "refs/heads/target",
        head: "revision",
      }),
    )
    .mockResolvedValueOnce(Response.json({ status: "completed" }));
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  const eligible = row({
    mergeStatus: "succeeded",
    scope: {
      provider: "azure-devops",
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
    checks: Object.fromEntries(
      Object.entries(row().checks).map(([key, check]) => [
        key,
        check.text === "Not applicable"
          ? check
          : { ...check, color: "green" as const, stale: false },
      ]),
    ) as Row["checks"],
  });
  await actions.complete(eligible, button);
  expect(actions.dialog?.description).toContain("Synthetic user");
  expect(actions.dialog?.description).toContain(
    "not been independently verified",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  await actions.confirm();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(requestBody(fetcher.mock.calls[1])).toEqual({
    requestId: "11111111-1111-4111-8111-111111111111",
  });
  expect(actions.dialog?.result).toContain("reports this PR completed");
  expect(actions.dialog?.finished).toBe(true);
});
it("does not prepare completion when PR checks are not green and current", async () => {
  const { actions, button } = setup();
  await actions.complete(row(), button);
  expect(actions.dialog).toBeNull();
  expect(actions.error).toContain("must be green and current");
});
it("requires confirmation and discloses notification and revision risks before publishing", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ verified: true })))
    .mockResolvedValueOnce(new Response(JSON.stringify(snapshot())));
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  actions.publish(
    row({
      status: "Draft",
      scope: {
        organization: "synthetic",
        project: "project",
        repository: "repo",
      },
    }),
    button,
  );
  expect(actions.dialog?.confirmLabel).toBe("Publish");
  expect(actions.dialog?.description).toContain("Reviewers may be notified");
  expect(actions.dialog?.description).toContain(
    "between the check and the write",
  );
  expect(fetcher).not.toHaveBeenCalled();
  await actions.confirm();
  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[0][0]).toBe("/publish");
  expect(actions.dialog?.result).toContain(
    "Azure DevOps confirmed the PR is published",
  );
});

it("prepares and confirms a GitHub merge using GitHub routes and wording", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        requestId: "11111111-1111-4111-8111-111111111111",
        identity: "selected",
        organization: "synthetic",
        project: "repo",
        repository: "repo",
        title: "Synthetic merge",
        id: 1,
        source: "feature",
        target: "main",
        head: "a".repeat(40),
        strategy: "merge",
      }),
    )
    .mockResolvedValueOnce(Response.json({ status: "completed" }))
    .mockResolvedValueOnce(Response.json(snapshot()));
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  await actions.complete(
    row({
      mergeStatus: "Succeeded",
      checks: {
        ...row().checks,
        build: { color: "green", text: "Checks passed" },
        reviewers: { color: "gray", text: "0 changes requested" },
      },
      scope: {
        provider: "github",
        account: "selected",
        organization: "synthetic",
        project: "repo",
        repository: "repo",
      },
    }),
    button,
  );
  expect(fetcher.mock.calls[0][0]).toBe("/github-merge/prepare");
  expect(actions.dialog?.confirmLabel).toBe("Merge pull request");
  expect(actions.dialog?.description).toContain("expected head SHA");
  expect(actions.dialog?.description).not.toContain("Azure");
  if (!actions.dialog) throw new Error("Missing GitHub merge confirmation");
  actions.dialog.mergeMethod = "squash";
  await actions.confirm();
  await actions.confirm();
  expect(fetcher.mock.calls[1][0]).toBe("/github-merge/complete");
  expect(requestBody(fetcher.mock.calls[1])).toEqual({
    requestId: "11111111-1111-4111-8111-111111111111",
    mergeMethod: "squash",
  });
  expect(actions.dialog.result).toContain("GitHub confirmed");
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("confirms GitHub Ready for review without Azure DevOps terminology", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ verified: true }))
    .mockResolvedValueOnce(Response.json(snapshot()));
  vi.stubGlobal("fetch", fetcher);
  const { actions, button } = setup();
  actions.publish(
    row({
      status: "Draft",
      scope: {
        provider: "github",
        account: "selected",
        organization: "synthetic",
        project: "repo",
        repository: "repo",
      },
    }),
    button,
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(actions.dialog?.title).toBe("Mark ready for review?");
  expect(actions.dialog?.description).not.toContain("Azure");
  await actions.confirm();
  expect(actions.dialog?.result).toContain(
    "GitHub confirmed the pull request is ready for review",
  );
});
