import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import ProjectActivity from "./ProjectActivity.vue";
import "../test/component-test-setup";
const history = (days: { date: string; count: number }[]) => ({
  scopeKey: "synthetic",
  identityKey: "synthetic",
  observedAt: "2026-12-08T12:00:00Z",
  start: days[0].date,
  end: days.at(-1)?.date || days[0].date,
  partial: false,
  errors: [],
  days: days.map((day) => ({ ...day, events: [] })),
});

it("activity panels own their day selection without leaking it to another instance or losing it on refresh", async () => {
  const original = [{ date: "2026-01-02", count: 0 }];
  const days = ref(original);
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(ProjectActivity, {
            now: Date.now(),
            days: days.value,
            adoActivity: history(days.value),
          }),
          h(ProjectActivity, {
            now: Date.now(),
            days: original,
            adoActivity: history(original),
          }),
        ]),
    ),
  );
  const [first, second] = host.findAllComponents(ProjectActivity);
  await first.findAll('input[type="checkbox"]')[1].setValue(false);
  await first.get(".activity-calendar button").trigger("click");
  expect(first.get(".project-activity__details").text()).toContain(
    "2026-01-02 · 0 contributions",
  );
  expect(second.get(".project-activity__details").text()).toBe("");
  days.value = [{ date: "2026-01-02", count: 3 }];
  await flushPromises();
  expect(first.get(".project-activity__details").text()).toContain(
    "3 contributions",
  );
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
});

it("combines both sources initially and supports each source and neither without treating missing history as zero", async () => {
  const frame = mount(ProjectActivity, {
    props: {
      now: Date.now(),
      days: [
        { date: "2025-12-07", count: 2 },
        { date: "2025-12-08", count: 0 },
      ],
      adoActivity: history([
        { date: "2025-12-07", count: 2 },
        { date: "2025-12-08", count: 0 },
      ]),
      githubActivity: {
        scope: "account",
        sources: [
          {
            login: "synthetic",
            url: "https://github.com/synthetic",
            days: [{ date: "2025-12-07", count: 3 }],
          },
        ],
      },
    },
  });
  const [ado, github] = frame.findAll('input[type="checkbox"]');
  expect(frame.text()).toContain(
    "Your Azure DevOps PRs and comments on PRs you created or review",
  );
  expect(frame.text()).toContain("GitHub PRs opened by your account");
  expect(frame.text()).not.toContain("requested builds");
  const labels = () =>
    frame
      .findAll(".activity-calendar button")
      .map((day) => day.attributes("aria-label"));
  expect(labels()).toEqual([
    "2025-12-07: 5 contributions (UTC)",
    "2025-12-08: not returned (UTC)",
  ]);
  await github.setValue(false);
  expect(labels()[0]).toContain("2 contributions");
  expect(labels()[1]).toContain("0 contributions");
  await ado.setValue(false);
  expect(frame.find("button").exists()).toBe(false);
  expect(frame.text()).toContain("Select a source");
  await github.setValue(true);
  expect(labels()[0]).toContain("3 contributions");
  expect(labels()[1]).toContain("not returned");
  await frame.setProps({ githubError: "GitHub unavailable" });
  expect(frame.text()).toContain("GitHub unavailable");
  await github.setValue(false);
  expect(frame.text()).not.toContain("GitHub unavailable");
});

it("ages contribution sources independently without using dashboard refresh time", async () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const frame = mount(ProjectActivity, {
    props: {
      now,
      days: [{ date: "2026-12-09", count: 0 }],
      adoActivity: {
        ...history([{ date: "2026-12-09", count: 0 }]),
        observedAt: "2026-12-09T10:00:00Z",
        stale: true,
      },
      githubActivity: {
        observedAt: "2026-12-09T11:55:00Z",
        sources: [],
      },
    },
  });
  const [ado, github] = frame.findAll(".freshness-label");
  expect(ado.text()).toBe("Cached · Updated 2 hours ago");
  expect(github.text()).toBe("Updated 5 mins ago");
  await frame.setProps({ now: now + 3_300_000 });
  expect(github.text()).toBe("Stale · Updated 1 hour ago");
});
