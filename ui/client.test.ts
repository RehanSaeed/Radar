import { afterEach, expect, it, vi } from "vitest";
import { createAvatarLoader, decodeAvatar, request } from "./client";
import { receiptSchema, snapshotSchema, activitySchema } from "./schemas";
import { row, snapshot } from "./test/fixtures";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.head.innerHTML = "";
});
const avatarRequests = (
  handler: (path: string, method?: string) => unknown,
) => {
  const calls: {
    /** Local authenticated provider route for the guarded mutation. */
    path: string;
    method: string;
  }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options: RequestInit) => {
      calls.push({ path, method: options.method || "GET" });
      const data = await handler(path, options.method);
      return new Response(JSON.stringify(data));
    }),
  );
  return calls;
};
it("receives provider timeout diagnostics before the browser abandons a slow activity read", async () => {
  vi.useFakeTimers();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockImplementation((milliseconds) => {
      const controller = new AbortController();
      setTimeout(
        () =>
          controller.abort(
            new DOMException("signal timed out", "TimeoutError"),
          ),
        milliseconds,
      );
      return controller.signal;
    });
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (_path: string, options: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          options.signal?.addEventListener("abort", () =>
            reject(options.signal?.reason),
          );
          setTimeout(
            () =>
              resolve(
                new Response(
                  JSON.stringify({
                    error:
                      "Copilot host get_sessions_status timed out after 30 seconds.",
                  }),
                  { status: 500 },
                ),
              ),
            30000,
          );
        }),
    ),
  );
  try {
    const pending = expect(
      request("/activity", activitySchema),
    ).rejects.toThrow("Copilot host get_sessions_status timed out");
    await vi.advanceTimersByTimeAsync(30000);
    await pending;
  } finally {
    timeout.mockRestore();
    vi.clearAllTimers();
  }
});
it("identifies local activity timeouts without implying an MCP connection failure", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValue(new DOMException("signal timed out", "TimeoutError")),
  );
  await expect(request("/activity", activitySchema)).rejects.toThrow(
    "local dashboard activity request timed out",
  );
});
it("avatar loading prefers persistent bytes and coalesces repeated renders", async () => {
  const calls = avatarRequests((path) => ({
    image: path.includes("cacheOnly=true")
      ? null
      : "data:image/png;base64,test",
  }));
  const load = createAvatarLoader(request, (value) => Promise.resolve(value));
  expect(await load("https://dev.azure.com/example/avatar")).toBe(
    "data:image/png;base64,test",
  );
  await load("https://dev.azure.com/example/avatar");
  expect(calls).toHaveLength(2);
  expect(calls[0].path).toContain("cacheOnly=true");
  expect(calls[1].method).toBe("GET");
});
it("persistent cache hits decode without making a remote fetch", async () => {
  const calls = avatarRequests(() => ({
    image: "data:image/png;base64,cached",
  }));
  expect(
    await createAvatarLoader(request, (value) => Promise.resolve(value))(
      "source",
    ),
  ).toContain("cached");
  expect(calls).toHaveLength(1);
});
it("failed server and browser avatar loads are retryable, not negative-cached", async () => {
  let unavailable = true;
  avatarRequests((path) => {
    if (path.includes("cacheOnly=true")) return { image: null };
    if (path.includes("browser=true")) return { permitted: true };
    if (unavailable) throw Error("Sign-in required");
    return { image: "data:image/png;base64,test" };
  });
  const load = createAvatarLoader(request, (value) => {
    if (value.startsWith("https:"))
      return Promise.reject(Error("Browser image unavailable"));
    return Promise.resolve(value);
  });
  await expect(load("https://dev.azure.com/example/avatar")).rejects.toThrow(
    "Browser image unavailable",
  );
  unavailable = false;
  expect(await load("https://dev.azure.com/example/avatar")).toContain(
    "base64,test",
  );
});
it("browser authentication is optional and cannot bypass a server cooldown", async () => {
  let error = "Azure CLI sign-in is unavailable";
  const calls = avatarRequests((path) => {
    if (path.includes("cacheOnly=true")) return { image: null };
    if (path.includes("browser=true")) return { permitted: true };
    throw Error(error);
  });
  const load = createAvatarLoader(request, (value) => Promise.resolve(value));
  expect(await load("https://dev.azure.com/example/avatar")).toMatch(/^https:/);
  expect(calls.at(-1)?.method).toBe("POST");
  error = "Azure DevOps requested a cooldown. Retry after 300 seconds.";
  await expect(
    load("https://dev.azure.com/example/avatar?next"),
  ).rejects.toThrow("cooldown");
  expect(calls.at(-1)?.path).not.toContain("browser=true");
});
it("undecodable cached photos are invalidated before retrying and fetched failures are surfaced", async () => {
  const calls = avatarRequests((_, method) =>
    method === "DELETE" ? { invalidated: true } : { image: "bad-image" },
  );
  const load = createAvatarLoader(request, () =>
    Promise.reject(Error("decode failed")),
  );
  await expect(load("source")).rejects.toThrow("removed from the cache");
  expect(calls.map((call) => call.method)).toEqual([
    "GET",
    "DELETE",
    "GET",
    "DELETE",
  ]);
});
it("browser photo loads time out rather than leaving promises pending forever", async () => {
  vi.useFakeTimers();
  const image = document.createElement("img");
  image.decode = () => new Promise<void>(() => undefined);
  vi.stubGlobal(
    "Image",
    vi.fn(function () {
      return image;
    }),
  );
  const pending = expect(
    decodeAvatar("https://dev.azure.com/example/avatar"),
  ).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(8000);
  await pending;
  expect(image.getAttribute("src")).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});
it("requests use the injected per-instance token and preserve provider validation errors", async () => {
  document.head.innerHTML =
    '<meta name="dashboard-token" content="synthetic-token">';
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify({ error: "The PR revision changed." }), {
      status: 500,
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  await expect(
    request("/request-fix", receiptSchema, "POST", { expectedHead: "old" }),
  ).rejects.toThrow("PR revision changed");
  expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({
    "X-Dashboard-Token": "synthetic-token",
    "Content-Type": "application/json",
  });
});
it("rejects malformed successful responses without replacing the dashboard with unchecked JSON", async () => {
  const data = snapshot();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ...data,
          rows: [{ ...data.rows[0], checks: {} }],
        }),
      ),
    ),
  );
  await expect(request("/state", snapshotSchema)).rejects.toThrow(
    "invalid data for /state",
  );
});
it("preserves the selected GitHub account in validated dashboard scope", () => {
  const github = row({
    scope: {
      provider: "github",
      account: "selected",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const parsed = snapshotSchema.parse(snapshot({ rows: [github] }));
  expect(parsed.rows[0].scope?.account).toBe("selected");
});
it("accepts live-activity identities without requiring discovery-only names and URLs", async () => {
  const data = {
    observedAt: new Date().toISOString(),
    sessions: [
      { id: "owner", activity: "busy", needsInput: false, busySeconds: 12 },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  await expect(request("/activity", activitySchema)).resolves.toEqual(data);
});
it("accepts native ungrouped snapshots with a null coordination-group link", async () => {
  const original = snapshot();
  const data = {
    ...original,
    groups: [
      {
        id: "ungrouped",
        name: "Ungrouped chats",
        url: null,
        kind: "No exposed project association",
        chats: original.groups?.flatMap((group) => group.chats),
      },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  await expect(request("/state", snapshotSchema)).resolves.toEqual(data);
});
