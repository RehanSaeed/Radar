import { expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "./test/fixtures";
import ChatCard from "./components/ChatCard.vue";
import GroupSelector from "./components/GroupSelector.vue";
import App from "./App.vue";
import { tooltip } from "./tooltip";
import "./test/component-test-setup";

const mockResponse = (path: string, data: unknown) =>
  new Response(
    JSON.stringify(
      path === "/expansion"
        ? { chats: [], projects: [] }
        : path === "/identity"
          ? { state: "disabled", message: "Synthetic registration pending." }
          : data,
    ),
  );

it("keeps a focused freshness tooltip open when focus scrolls its label into view, but dismisses hover-only tooltips", async () => {
  const data = snapshot();
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const target = document.createElement("div");
  document.body.append(target);
  const app = mount(App, { attachTo: target });
  try {
    await flushPromises();
    const label = app.get<HTMLButtonElement>(".freshness-label");
    label.element.focus();
    expect(tooltip.value?.anchor).toBe(label.element);
    window.dispatchEvent(new Event("scroll"));
    expect(tooltip.value?.anchor).toBe(label.element);
    await label.trigger("keydown", { key: "Escape" });
    expect(tooltip.value).toBeUndefined();
    label.element.blur();
    await label.trigger("mouseenter");
    window.dispatchEvent(new Event("scroll"));
    expect(tooltip.value).toBeUndefined();
  } finally {
    app.unmount();
    target.remove();
  }
});

it("keeps Contributions active at the page end when the preceding section intersects", async () => {
  const data = snapshot();
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  let intersect: IntersectionObserverCallback | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
    2000,
  );
  vi.stubGlobal("innerHeight", 900);
  vi.stubGlobal("scrollY", 1100);
  const app = mount(App);
  try {
    await flushPromises();
    window.dispatchEvent(new Event("scroll"));
    await flushPromises();
    expect(app.get('nav a[aria-current="location"]').text()).toBe(
      "Contributions",
    );
    intersect?.(
      [
        {
          isIntersecting: true,
          target: app.get("#work").element,
        } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );
    await flushPromises();
    expect(app.get('nav a[aria-current="location"]').text()).toBe(
      "Contributions",
    );
  } finally {
    app.unmount();
    vi.restoreAllMocks();
  }
});

it("puts the active sprint countdown and over-capacity summary before the work inventory", async () => {
  const today = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const data = snapshot({
    sprints: [
      {
        key: "current",
        team: "Synthetic team",
        name: "Sprint 14",
        finish: "2099-01-02",
        workingDates: ["2000-01-01", today, "2099-01-02"],
        capacity: {
          person: { name: "Synthetic contributor", avatarUrl: "" },
          assigned: 36.5,
          total: 20,
        },
      },
      {
        key: "expired",
        team: "Synthetic team",
        name: "Expired sprint",
        finish: "2000-01-01",
        workingDates: ["2000-01-01"],
      },
    ],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const app = mount(App);
  try {
    await flushPromises();
    const work = app.get("#work").text();
    expect(work).toMatch(/Sprint 14.*2\/3\s+working days remaining/);
    expect(work).toMatch(/36[.,]5 of 20 h.*Over capacity/);
    expect(work).not.toContain("Expired sprint");
    expect(work.indexOf("Over capacity")).toBeLessThan(
      work.indexOf("Synthetic work"),
    );
  } finally {
    app.unmount();
  }
});

it("removes a newly completed PR from active tabs without deleting its recorded history", async () => {
  const active = row();
  const unread = row({
    id: 2,
    url: "https://example.test/pr/2",
    title: "Unable to read PR",
    status: "Unavailable",
    stale: true,
    observedAt: undefined,
  });
  let data = snapshot({ rows: [active, unread] });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const app = mount(App);
  try {
    await flushPromises();
    expect(app.findAll('[role="tab"]')).toHaveLength(2);
    await app.findAll('[role="tab"]')[1].trigger("click");
    expect(app.get(".pull-request-panel").text()).toContain("Not yet observed");
    data = snapshot({
      rows: [
        active,
        {
          ...unread,
          title: "Finished work",
          status: "Completed",
          stale: false,
          observedAt: new Date().toISOString(),
        },
      ],
    });
    await app.get('nav button:not([role="switch"])').trigger("click");
    await flushPromises();
    expect(app.findAll('[role="tab"]')).toHaveLength(0);
    expect(app.get(".pull-request-panel").text()).toContain(active.title);
    expect(app.get(".chat-card").text()).not.toContain("Finished work");
    expect(data.rows).toHaveLength(2);
    data = snapshot({
      rows: data.rows.map((record) => ({ ...record, status: "Completed" })),
    });
    await app.get('nav button:not([role="switch"])').trigger("click");
    await flushPromises();
    expect(app.find(".pull-request-panel").exists()).toBe(false);
    expect(app.get(".chat-card").text()).toContain(
      "No active linked pull request.",
    );
  } finally {
    app.unmount();
  }
});

it("removes the requested overview without hiding discovery gaps or unlinked chats", async () => {
  const data = snapshot({
    rows: [],
    workItems: [],
    errors: ["Discovery gap: no verified PR association."],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const app = mount(App);
  await flushPromises();
  expect(app.find("#pr-setup").exists()).toBe(false);
  expect(app.find(".radar__overview").exists()).toBe(false);
  expect(app.findComponent({ name: "PortfolioChart" }).exists()).toBe(false);
  expect(app.text()).not.toMatch(/Set up pull requests|Every selected PR/);
  expect(app.get('[role="alert"]').text()).toContain("Discovery gap:");
  expect(app.get("h1").text()).toBe("Radar");
  expect(app.get("h1").classes()).toContain("u-visually-hidden");
  expect(app.findAll("h1")).toHaveLength(1);
  expect(app.get(".chat-card").text()).toContain("PR checks unavailable.");
  expect(app.find(".readiness-ring").exists()).toBe(false);
  expect(app.find('a[href="#pr-setup"]').exists()).toBe(false);
  app.unmount();
});

it("keeps refresh controls in navigation and group scope with Projects & Sessions", async () => {
  const data = snapshot();
  const fetcher = vi.fn((path: string) => {
    const response =
      path === "/activity"
        ? { observedAt: new Date().toISOString(), sessions: [] }
        : data;
    return Promise.resolve(mockResponse(path, response));
  });
  vi.stubGlobal("fetch", fetcher);
  const app = mount(App);
  await flushPromises();
  const nav = app.get("nav");
  expect(nav.get('a[href="#chats"] img').attributes("alt")).toBe("");
  expect(nav.get('a[aria-current="location"]').text()).toBe(
    "Projects & Sessions",
  );
  expect(
    app.findAll("main > section").map((section) => section.attributes("id")),
  ).toEqual(["chats", "work", "overview"]);
  expect(nav.findAll("ul a").map((link) => link.attributes("href"))).toEqual([
    "#chats",
    "#work",
    "#overview",
  ]);
  expect(app.get("#overview").attributes("aria-label")).toBe("Contributions");
  expect(app.get("#overview h2").text()).toBe("Contributions");
  const projectsLink = nav.get('ul a[href="#chats"]');
  expect(projectsLink.text()).toBe("Projects & Sessions");
  await projectsLink.trigger("click");
  expect(projectsLink.attributes("aria-current")).toBe("location");
  const contributionsLink = nav.get('ul a[href="#overview"]');
  await contributionsLink.trigger("click");
  expect(contributionsLink.attributes("aria-current")).toBe("location");
  expect(nav.get('a[href="#work"]').text()).toBe("Work Items");
  expect(app.get("#chats h2").text()).toBe("Projects & Sessions");
  expect(app.get("#chats fieldset").text()).toContain("All groups");
  expect(app.get("#chats legend").classes()).toContain("u-visually-hidden");
  expect(app.get("#overview legend").text()).toBe("Contribution sources");
  expect(app.findAll('#overview input[type="checkbox"]')).toHaveLength(2);
  expect(app.get("#work h2").text()).toBe("Work Items (1)");
  expect(app.text()).not.toMatch(
    /Work, in perspective|field guide|One workstream|The conversations|The commitments|Behind every change|Follow-up tasks remain|No synthetic scores/,
  );
  const toggle = nav.get('[role="switch"]');
  expect(toggle.attributes("aria-checked")).toBe("false");
  await toggle.trigger("click");
  await flushPromises();
  expect(toggle.attributes("aria-checked")).toBe("true");
  expect(fetcher).toHaveBeenCalledWith(
    "/preferences",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ autoRefreshEnabled: true }),
    }),
  );
  await nav.get('button:not([role="switch"])').trigger("click");
  await flushPromises();
  expect(fetcher).toHaveBeenCalledWith(
    "/refresh?manual=true",
    expect.objectContaining({ method: "POST" }),
  );
});

it("refresh status stays in help while actionable activity and preference failures stay visible", async () => {
  const data = snapshot();
  const fetcher = vi.fn((path: string) => {
    if (path === "/preferences" || path === "/activity")
      return Promise.reject(Error("Permission denied"));
    return Promise.resolve(mockResponse(path, data));
  });
  vi.stubGlobal("fetch", fetcher);
  const app = mount(App);
  await flushPromises();
  expect(app.text()).not.toContain("Last refresh:");
  expect(app.text()).not.toContain("Automatic chat-activity refresh is off.");
  await app.get('[role="switch"]').trigger("click");
  await flushPromises();
  expect(app.get('[role="switch"]').attributes("aria-checked")).toBe("false");
  expect(app.get('[role="alert"]').text()).toContain(
    "Could not save refresh preference:",
  );
  await app.get('nav button:not([role="switch"])').trigger("click");
  await flushPromises();
  const errors = app.get('[role="alert"]').text();
  expect(errors).toContain("Live chat activity unavailable:");
  expect(errors).toContain("Permission denied");
});

it("recovers card activity after a local transport failure without blaming a provider or inferring idle", async () => {
  const data = snapshot();
  let disconnected = false;
  const fetcher = vi.fn((path: string) => {
    if (disconnected && path !== "/state")
      return Promise.reject(new TypeError("Failed to fetch"));
    const response =
      path === "/activity"
        ? {
            observedAt: new Date().toISOString(),
            scope: "coordinated_sessions",
            sessions: [{ id: chat.id, activity: "busy" }],
          }
        : path === "/github-activity"
          ? { sources: [] }
          : data;
    return Promise.resolve(mockResponse(path, response));
  });
  vi.stubGlobal("fetch", fetcher);
  const app = mount(App);
  try {
    const refresh = app.get('nav button:not([role="switch"])');
    await flushPromises();
    await refresh.trigger("click");
    await flushPromises();
    expect(app.get(".chat-card__subtitle").text()).toBe("Working");
    disconnected = true;
    await refresh.trigger("click");
    await flushPromises();
    expect(app.get(".chat-card__subtitle").text()).toBe("Activity unavailable");
    const errors = app.get('[role="alert"]').text();
    expect(errors).toContain("Refresh failed:");
    expect(errors).toContain("Live chat activity unavailable:");
    expect(errors).toContain(
      "does not establish a GitHub or Azure DevOps failure",
    );
    disconnected = false;
    await refresh.trigger("click");
    await flushPromises();
    expect(app.get(".chat-card__subtitle").text()).toBe("Working");
    expect(
      app.findAll(".chat-card__subtitle").map((subtitle) => subtitle.text()),
    ).toContain("Not in live status");
    expect(app.text()).not.toContain("local dashboard connection");
  } finally {
    app.unmount();
  }
});

it("project coordinators remain headings while project-owned PRs scope work items", async () => {
  const project = {
    id: "project",
    name: "Synthetic project",
    url: "ghapp://session/project",
  };
  const data = snapshot({
    rows: [row({ sessions: [project] })],
    groups: [{ ...project, kind: "Coordinator", chats: [project, chat] }],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const app = mount(App);
  await flushPromises();
  expect(
    app
      .findAll("h3")
      .filter((heading) => heading.text() === project.name + " (1)"),
  ).toHaveLength(1);
  const projectLink = app.get("h3 .conversation-list__group-link");
  expect(projectLink.text()).toBe(project.name);
  expect(projectLink.attributes("href")).toBe(project.url);
  expect(app.findAll(".chat-card__title")).toHaveLength(1);
  expect(app.get(".chat-card__title").text()).toContain(chat.name);
  expect(app.get(".chat-card__title").text()).not.toContain(project.name);
  expect(app.get(".conversation-list__group-count").text()).toBe("(1)");
  expect(app.get("#work").text()).toContain("Synthetic work");
  await app.get('input[type="checkbox"]').setValue(false);
  expect(app.findAll(".conversation-list__group-count")).toHaveLength(0);
  await app.getComponent(GroupSelector).get("button").trigger("click");
  expect(app.get(".conversation-list__group-count").text()).toBe("(1)");
});

it("native ungrouped snapshots render their chats without inventing a coordinator link", async () => {
  const data = snapshot({
    groups: [
      {
        id: "ungrouped",
        name: "Ungrouped chats",
        url: null,
        kind: "No exposed project association",
        chats: [chat],
      },
    ],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string) => Promise.resolve(mockResponse(path, data))),
  );
  const app = mount(App);
  await flushPromises();
  const heading = app
    .findAll("h3")
    .find((element) => element.text() === "Ungrouped chats (1)");
  expect(heading).toBeDefined();
  expect(heading?.find("a").exists()).toBe(false);
  expect(app.findAllComponents(ChatCard)).toHaveLength(1);
  expect(app.get('[role="alert"]').text()).toBe("");
});
