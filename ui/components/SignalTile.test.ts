import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { tooltip } from "../tooltip";
import { row, snapshot, chat } from "../test/fixtures";
import SignalTile from "./SignalTile.vue";
import { provided } from "../test/component-test-setup";
import { signalEvidence } from "../signal-evidence";

it("comment portraits stay in their signal rather than creating gaps in every tile", () => {
  const record = row({
    commentAuthors: [{ name: "Synthetic commenter", count: 2 }],
  });
  const state = snapshot({ rows: [record] });
  const props = {
    row: record,
    chat,
    state,
    cardId: "portrait-scope",
    label: "Build status",
  };
  const build = mount(SignalTile, {
    props: { ...props, signal: "build" },
    ...provided(state),
  });
  expect(build.find(".signal-breakdown__comment-face").exists()).toBe(false);
  const comments = mount(SignalTile, {
    props: { ...props, signal: "comments", label: "Active comments" },
    ...provided(state),
  });
  expect(comments.find(".signal-breakdown__comment-face").exists()).toBe(true);
});

it("GitHub submitted verdicts stay separate from outstanding review requests", () => {
  const github = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
    reviewers: [
      { name: "approved-reviewer", color: "green", verdict: "APPROVED" },
    ],
    evidence: {
      reviewers: [
        {
          name: "requested-reviewer",
          color: "amber",
          verdict: "Review requested",
        },
      ],
    },
    checks: {
      ...row().checks,
      reviewers: { color: "red", text: "1 approved · 1 changes requested" },
    },
  });
  const submitted = signalEvidence(github, "reviewers", "PR reviewers");
  expect(submitted.status).toBe("1 approved · 1 changes requested");
  expect(submitted.people.map((person) => person.name)).toEqual([
    "approved-reviewer",
  ]);
  expect(submitted.tip.entries?.[0]?.detail).toBe("APPROVED");
  expect(submitted.tip.fields.some(([label]) => label === "Required")).toBe(
    false,
  );
  expect(
    signalEvidence(github, "requested", "Review requested").people.map(
      (person) => person.name,
    ),
  ).toEqual(["requested-reviewer"]);
});

it("places review requests in the reviewer tile and keeps feedback actions on comments", () => {
  const github = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const githubState = snapshot({ rows: [github] });
  const reviewerTile = mount(SignalTile, {
    ...provided(githubState),
    props: {
      row: github,
      signal: "reviewers",
      label: "PR reviewers",
      chat,
      state: githubState,
      cardId: "card",
    },
  });
  expect(
    reviewerTile
      .get('[data-signal="reviewers"] button')
      .attributes("aria-label"),
  ).toBe("Ask agent to request human review for PR #1");
  expect(reviewerTile.find('[data-signal="reviewers"] button').exists()).toBe(
    true,
  );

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
  const data = snapshot({ rows: [review] });
  const { global } = provided(data);
  const tile = mount(SignalTile, {
    props: {
      row: review,
      signal: "comments",
      label: "Active comments",
      chat,
      state: data,
      cardId: "card",
    },
    global,
  });
  expect(tile.get("button").attributes("aria-label")).toBe(
    "Ask agent to address review feedback for PR #1",
  );
});
it("offers the GitHub Copilot review action only when the MCP capability is available", async () => {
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
  const data = snapshot({ rows: [github] });
  const { actions, global } = provided(data);
  const tile = mount(SignalTile, {
    props: {
      row: github,
      signal: "requested",
      label: "Review requests",
      chat,
      state: data,
      cardId: "github-card",
    },
    global,
  });
  const button = tile.get("button");
  expect(button.attributes("aria-label")).toBe(
    "Request GitHub Copilot review for PR #42",
  );
  expect(button.attributes("disabled")).toBeDefined();
  actions.githubReviewAvailable = true;
  await nextTick();
  expect(button.attributes("disabled")).toBeUndefined();
});
it("read-only signal evidence does not require the mutation provider", () => {
  const data = snapshot();
  const tile = mount(SignalTile, {
    props: {
      row: data.rows[0],
      signal: "comments",
      label: "Active comments",
      chat,
      state: data,
      cardId: "standalone-evidence",
    },
  });
  expect(tile.get("summary").text()).toContain("0 active comments");
  expect(tile.find("button").exists()).toBe(false);
});

it("links the existing GitHub build indicator to the recorded check", async () => {
  const record = row({
    url: "https://github.com/example/repo/pull/12",
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
    checks: {
      ...row().checks,
      build: {
        color: "red",
        text: "Checks failing",
        url: "https://github.com/example/repo/actions/runs/99/job/26",
      },
    },
  });
  const data = snapshot({ rows: [record] });
  const tile = mount(SignalTile, {
    ...provided(data),
    props: {
      row: record,
      signal: "build",
      label: "Build status",
      chat,
      state: data,
      cardId: "github-build",
    },
  });
  const link = tile.get(
    'a[aria-label="Open evidence source for Build status"]',
  );
  expect(link.attributes("href")).toBe(
    "https://github.com/example/repo/actions/runs/99/job/26",
  );
  expect(tile.find("details").exists()).toBe(true);
  await tile.setProps({ row: { ...record, stale: true } });
  expect(link.attributes("href")).toBe(
    "https://github.com/example/repo/pull/12/checks",
  );
});

it("keeps the existing Azure DevOps build source link", () => {
  const record = row({
    scope: {
      provider: "ado",
      organization: "example",
      project: "project",
      repository: "repo",
    },
  });
  const data = snapshot({ rows: [record] });
  const tile = mount(SignalTile, {
    ...provided(data),
    props: {
      row: record,
      signal: "build",
      label: "Build status",
      chat,
      state: data,
      cardId: "ado-build",
    },
  });
  expect(
    tile
      .get('a[aria-label="Open evidence source for Build status"]')
      .attributes("href"),
  ).toBe(
    "https://dev.azure.com/example/project/_apis/build/builds?branchName=refs%2Fpull%2F1%2Fmerge&queryOrder=queueTimeDescending&api-version=7.1",
  );
});

it.each(["build", "reviewers", "comments"] as const)(
  "extracted %s evidence keeps source details, counts and live help",
  async (signal) => {
    const person = {
      name: "Synthetic reviewer",
      color: "green" as const,
      required: true,
      verdict: "Approved",
      count: 2,
    };
    const current = row({
      reviewers: [person],
      commentAuthors: [person],
      evidence: {
        reviewers: [person],
        threads: { active: 2, other: 3 },
        builds: [
          {
            id: 8,
            name: "Synthetic pipeline",
            status: "Failed",
            color: "red",
            url: "https://example.test/build/8",
          },
        ],
      },
    });
    const data = snapshot({ rows: [current] });
    const tile = mount(SignalTile, {
      ...provided(data),
      props: {
        row: current,
        signal,
        label: signal,
        chat,
        state: data,
        cardId: "evidence-refactor",
      },
    });
    await tile.get("summary").trigger("focusin");
    expect(tooltip.value?.content.source).toBe("PR #1");
    const entry = tooltip.value?.content.entries?.[0];
    if (signal === "build") {
      expect(entry?.url).toBe("https://example.test/build/8");
      expect(tile.get(".build-evidence__link").text()).toContain(
        "Synthetic pipeline · Failed #8",
      );
      expect(tile.get('[role="img"]').attributes("aria-label")).toBe(
        "1 unsuccessful",
      );
    } else {
      expect(entry?.person?.name).toBe(person.name);
      expect(tile.get('[tabindex="0"]').attributes("aria-label")).toContain(
        person.name,
      );
      if (signal === "comments") {
        expect(tile.get("summary").text()).toContain("2 active comments");
        expect(tile.get("summary").text()).toContain("3 other threads");
      } else {
        expect(tooltip.value?.content.fields).toContainEqual(["Required", 1]);
        expect(tile.get('[role="img"]').attributes("aria-label")).toBe(
          "1 approved",
        );
      }
    }
    await tile.setProps({
      row: {
        ...current,
        checks: {
          ...current.checks,
          [signal]: {
            color: "gray",
            text: "Unknown",
            detail: "Read failed; showing last-known evidence.",
          },
        },
      },
    });
    expect(tile.get("summary").text()).toContain("Unknown");
    expect(tooltip.value?.content.note).toContain("Read failed");
  },
);
