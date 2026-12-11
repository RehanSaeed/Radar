import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { useDashboard } from "./dashboard";
import { avatarFailures, avatarRetry } from "./client";
import { snapshot } from "./test/fixtures";
import type { Snapshot } from "./contracts";
import { createConnectorDiagnostics } from "../provider/connector.mjs";
enableAutoUnmount(afterEach);
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});
afterEach(() => {
  avatarFailures.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const setup = (data: Snapshot, fail?: (path: string) => string | undefined) => {
  const fetcher = vi.fn((path: string) => {
    const error = fail?.(path);
    if (error)
      return Promise.resolve(
        new Response(JSON.stringify({ error }), { status: 500 }),
      );
    const response =
      path === "/activity"
        ? { observedAt: new Date().toISOString(), sessions: [] }
        : path === "/github-activity"
          ? { observedAt: new Date().toISOString(), sources: [] }
          : data;
    return Promise.resolve(new Response(JSON.stringify(response)));
  });
  vi.stubGlobal("fetch", fetcher);
  let dashboard!: ReturnType<typeof useDashboard>;
  const wrapper = mount(
    defineComponent({
      setup() {
        dashboard = useDashboard();
        return () => null;
      },
    }),
  );
  return {
    dashboard,
    fetcher,
    wrapper,
    paths: () => fetcher.mock.calls.map(([path]) => path),
  };
};
it("keeps incoming observations behind the shared clock between interval ticks", async () => {
  const { dashboard } = setup(snapshot({ autoRefreshEnabled: true }), () => {
    vi.setSystemTime(Date.now() + 100);
    return undefined;
  });
  await flushPromises();
  const observed = Date.parse(dashboard.activity.value?.observedAt || "");
  expect(Number.isFinite(observed)).toBe(true);
  expect(dashboard.clock.value).toBeGreaterThanOrEqual(observed);
  expect(dashboard.clock.value).toBe(Date.now());
});

it("rotates automatically at one PR per minute, uses two-second activity checks, and cleans timers on unmount", async () => {
  const { dashboard, paths, wrapper } = setup(
    snapshot({ autoRefreshEnabled: true }),
  );
  await flushPromises();
  expect(paths()).not.toContain("/refresh");
  await vi.advanceTimersByTimeAsync(2000);
  expect(paths().filter((path) => path === "/activity")).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(58000);
  expect(paths().filter((path) => path === "/refresh")).toHaveLength(1);
  expect(dashboard.timestamp.value).toContain("one PR per minute");
  wrapper.unmount();
  const count = paths().length;
  await vi.advanceTimersByTimeAsync(120000);
  expect(paths()).toHaveLength(count);
  expect(vi.getTimerCount()).toBe(0);
});
it("manual refresh retries failed avatars even when PR refresh is in cooldown", async () => {
  const { dashboard } = setup(snapshot({ nextRefreshAt: Date.now() + 300000 }));
  await flushPromises();
  avatarFailures.set(
    "https://dev.azure.com/example/avatar",
    "Temporary failure",
  );
  const previous = avatarRetry.value;
  dashboard.refreshNow();
  expect(avatarRetry.value).toBe(previous + 1);
});
it("manual refresh cannot bypass the persisted organization cooldown", async () => {
  const { dashboard, paths } = setup(
    snapshot({ nextRefreshAt: Date.now() + 300000 }),
  );
  await flushPromises();
  dashboard.refreshNow();
  await flushPromises();
  expect(paths()).not.toContain("/refresh?manual=true");
  expect(dashboard.timestamp.value).toContain("Automatic refresh off");
  expect(paths()).toContain("/activity");
});
it("confirmation dialogs pause refresh so a pending action cannot silently change scope", async () => {
  const { dashboard, paths } = setup(snapshot());
  await flushPromises();
  dashboard.mutationOpen.value = true;
  dashboard.refreshNow();
  await flushPromises();
  expect(paths()).not.toContain("/refresh?manual=true");
  dashboard.mutationOpen.value = false;
  dashboard.refreshNow();
  await flushPromises();
  expect(paths()).toContain("/refresh?manual=true");
});
it("permission failures stop automatic PR and activity retries until a manual retry", async () => {
  let denied = true;
  const { dashboard, paths } = setup(
    snapshot({ autoRefreshEnabled: true }),
    (path) =>
      denied && (path === "/activity" || path.startsWith("/refresh"))
        ? "Permission denied"
        : undefined,
  );
  await flushPromises();
  await vi.advanceTimersByTimeAsync(60000);
  expect(dashboard.errors.value.join(" ")).toContain("Permission denied");
  const count = paths().length;
  await vi.advanceTimersByTimeAsync(300000);
  expect(paths()).toHaveLength(count);
  denied = false;
  dashboard.refreshNow();
  await flushPromises();
  expect(paths()).toContain("/refresh?manual=true");
  expect(dashboard.errors.value).toEqual([]);
});
it.each([
  ["Connection closed", false],
  ['MCP server "synthetic" requires authentication', true],
])(
  "pauses MCP discovery retries only for an actual access failure: %s",
  async (reason, paused) => {
    const inspect = createConnectorDiagnostics(
      () => Promise.reject(new Error(reason)),
      { synthetic: { serverName: "synthetic", readTools: ["read_pr"] } },
      () => Promise.resolve(),
    );
    const [diagnostic] = await inspect(["synthetic"]);
    const { dashboard, paths } = setup(
      snapshot({ autoRefreshEnabled: true, errors: diagnostic.errors }),
    );
    await flushPromises();
    await vi.advanceTimersByTimeAsync(60000);
    expect(paths().filter((path) => path === "/refresh")).toHaveLength(1);
    expect(dashboard.timestamp.value.includes("Polling paused")).toBe(paused);
    await vi.advanceTimersByTimeAsync(120000);
    expect(paths().filter((path) => path === "/refresh")).toHaveLength(
      paused ? 1 : 2,
    );
  },
);
it("hidden pages stop reads and discard stale activity, and resume when visible", async () => {
  const { dashboard, paths } = setup(snapshot({ autoRefreshEnabled: true }));
  await flushPromises();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  const count = paths().length;
  expect(dashboard.activity.value).toBeUndefined();
  await vi.advanceTimersByTimeAsync(120000);
  expect(paths()).toHaveLength(count);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  await flushPromises();
  expect(paths()).toContain("/refresh");
});
it("failed refresh preferences roll back locally and display the provider error", async () => {
  const { dashboard } = setup(snapshot(), (path) =>
    path === "/preferences" ? "Could not persist preference" : undefined,
  );
  await flushPromises();
  await dashboard.toggleRefresh();
  expect(dashboard.autoRefreshEnabled.value).toBe(false);
  expect(dashboard.errors.value.join(" ")).toContain(
    "Could not persist preference",
  );
});
it("initial connection failures can be retried instead of stranding the loading page", async () => {
  let failed = true;
  const { dashboard } = setup(snapshot(), (path) =>
    failed && path === "/state" ? "Temporarily unavailable" : undefined,
  );
  await flushPromises();
  expect(dashboard.state.value).toBeUndefined();
  failed = false;
  dashboard.refreshNow();
  await flushPromises();
  expect(dashboard.state.value?.groups?.[0].name).toBe("Synthetic project");
});
