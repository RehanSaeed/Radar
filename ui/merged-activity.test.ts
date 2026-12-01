import { afterEach, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import MergedPrActivity from "./components/MergedPrActivity.vue";
import ActivityCalendar from "./components/ActivityCalendar.vue";

enableAutoUnmount(afterEach);
afterEach(() => vi.unstubAllGlobals());
const response = () => ({
  repository: "https://github.com/example/repo",
  audience: "mine",
  months: 3,
  start: "2026-08-30",
  end: "2026-11-30",
  observedAt: "2026-11-30T12:00:00Z",
  partial: false,
  prs: [
    {
      id: 1,
      title: "Synthetic change",
      url: "https://github.com/example/repo/pull/1",
      mergedAt: "2026-11-29T23:00:00Z",
    },
  ],
});

it("defaults to Mine and three months, loads only on submit, and hides results when filters change", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json(response()));
  vi.stubGlobal("fetch", fetcher);
  const panel = mount(MergedPrActivity, {
    props: { repositories: ["https://github.com/example/repo"] },
  });
  expect(panel.findAll("select")[0].element).toHaveProperty("value", "mine");
  expect(panel.findAll("select")[1].element).toHaveProperty("value", "3");
  expect(fetcher).not.toHaveBeenCalled();
  await panel.get(".merged-activity__filters").trigger("submit");
  await flushPromises();
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    "/pr-activity",
    expect.objectContaining({
      body: JSON.stringify({
        repository: "https://github.com/example/repo",
        audience: "mine",
        months: 3,
      }),
    }),
  );
  expect(panel.get(".merged-activity__summary").text()).toBe("1 merged PR");
  const day = panel.get('button[aria-label="2026-11-29: 1 merged PRs (UTC)"]');
  await day.trigger("click");
  expect(panel.text()).toContain("Merged on 2026-11-29");
  await panel.findAll("select")[0].setValue("all");
  expect(panel.find(".merged-activity__summary").exists()).toBe(false);
  await panel.findAll("select")[1].setValue("12");
  await panel.get(".merged-activity__filters").trigger("submit");
  await flushPromises();
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    "/pr-activity",
    expect.objectContaining({
      body: JSON.stringify({
        repository: "https://github.com/example/repo",
        audience: "all",
        months: 12,
      }),
    }),
  );
});

it("does not display stale in-flight results under a different repository", async () => {
  let finish: ((response: Response) => void) | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const panel = mount(MergedPrActivity, {
    props: { repositories: ["example/repo", "example/other"] },
  });
  await panel.get(".merged-activity__filters").trigger("submit");
  await panel.get('input[value="https://github.com/example/other"]').setValue();
  finish?.(Response.json(response()));
  await flushPromises();
  expect(panel.find(".merged-activity__summary").exists()).toBe(false);
  expect(panel.findComponent(ActivityCalendar).exists()).toBe(false);
});

it("surfaces authentication and invalid response failures without zero-count success", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: "Sign in required" }, { status: 500 }),
    )
    .mockResolvedValueOnce(Response.json({ prs: [] }));
  vi.stubGlobal("fetch", fetcher);
  const panel = mount(MergedPrActivity, {
    props: { repositories: ["example/repo"] },
  });
  await panel.get(".merged-activity__filters").trigger("submit");
  await flushPromises();
  expect(panel.get('[role="alert"]').text()).toContain("Sign in required");
  await panel.get(".merged-activity__filters").trigger("submit");
  await flushPromises();
  expect(panel.get('[role="alert"]').text()).toContain("invalid data");
  expect(panel.text()).not.toContain("0 merged PRs");
});

it("loads only the repository selected from the mixed-provider list", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json(response()));
  vi.stubGlobal("fetch", fetcher);
  const ado = "https://dev.azure.com/org/project/_git/repo";
  const panel = mount(MergedPrActivity, {
    props: { repositories: [ado, "https://github.com/example/repo"] },
  });
  expect(fetcher).not.toHaveBeenCalled();
  await panel.get('input[value="https://github.com/example/repo"]').setValue();
  await panel.get(".merged-activity__filters").trigger("submit");
  await flushPromises();
  expect(fetcher).toHaveBeenCalledWith(
    "/pr-activity",
    expect.objectContaining({
      body: JSON.stringify({
        repository: "https://github.com/example/repo",
        audience: "mine",
        months: 3,
      }),
    }),
  );
  await panel.get(`input[value="${ado}"]`).setValue();
  expect(panel.findComponent(ActivityCalendar).exists()).toBe(false);
});

it("aligns a midweek start to its real UTC weekday and labels the first calendar week", () => {
  const calendar = mount(ActivityCalendar, {
    props: {
      days: [{ date: "2026-11-30", count: 1 }],
      prefix: "test",
      unit: "merged PRs",
    },
  });
  expect(calendar.findAll(".activity-calendar__blank")).toHaveLength(1);
  expect(calendar.get(".activity-calendar__calendar-months").text()).toBe(
    "Nov",
  );
  expect(calendar.findAll(".activity-calendar__grid button")).toHaveLength(1);
});

it.each([
  { start: "2026-08-30", next: "2026-09-01" },
  { start: "2025-11-30", next: "2025-12-01" },
])(
  "leaves room for the next month when a calendar starts on $start",
  ({ start, next }) => {
    const days = Array.from({ length: 60 }, (_, index) => {
      const date = new Date(start + "T00:00:00Z");
      date.setUTCDate(date.getUTCDate() + index);
      return { date: date.toISOString().slice(0, 10), count: 0 };
    });
    const calendar = mount(ActivityCalendar, {
      props: { days, prefix: "spacing", unit: "merged PRs" },
    });
    const labels = calendar
      .findAll(".activity-calendar__calendar-months span")
      .map((label) => label.text())
      .filter(Boolean);
    const first = new Intl.DateTimeFormat(undefined, {
      month: "short",
      timeZone: "UTC",
    }).format(new Date(next + "T00:00:00Z"));
    expect(labels[0]).toBe(first);
  },
);
