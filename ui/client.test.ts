import { afterEach, expect, it, vi } from "vitest";
import { createAvatarLoader, decodeAvatar, request } from "./client";
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.head.innerHTML = "";
});
function avatarRequests(handler: (path: string, method?: string) => unknown) {
  const calls: { path: string; method: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options: RequestInit) => {
      calls.push({ path, method: options.method || "GET" });
      const data = await handler(path, options.method);
      return new Response(JSON.stringify(data));
    }),
  );
  return calls;
}
it("avatar loading prefers persistent bytes and coalesces repeated renders", async () => {
  const calls = avatarRequests((path) => ({
    image: path.includes("cacheOnly=true")
      ? null
      : "data:image/png;base64,test",
  }));
  const load = createAvatarLoader(request, async (value) => value);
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
    await createAvatarLoader(request, async (value) => value)("source"),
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
  const load = createAvatarLoader(request, async (value) => {
    if (value.startsWith("https:")) throw Error("Browser image unavailable");
    return value;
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
  const load = createAvatarLoader(request, async (value) => value);
  expect(await load("https://dev.azure.com/example/avatar")).toMatch(/^https:/);
  expect(calls.at(-1)?.method).toBe("POST");
  error = "Azure DevOps requested a cooldown. Retry after 300 seconds.";
  await expect(
    load("https://dev.azure.com/example/avatar?next"),
  ).rejects.toThrow("cooldown");
  expect(calls.at(-1)?.path).not.toContain("browser=true");
});
it("undecodable cached photos are invalidated before retrying and fetched failures are surfaced", async () => {
  const calls = avatarRequests(() => ({ image: "bad-image" }));
  const load = createAvatarLoader(request, async () => {
    throw Error("decode failed");
  });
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
  const image = { src: "", decode: () => new Promise(() => {}) };
  vi.stubGlobal(
    "Image",
    class {
      constructor() {
        return image;
      }
    },
  );
  const pending = expect(
    decodeAvatar("https://dev.azure.com/example/avatar"),
  ).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(8000);
  await pending;
  expect(image.src).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});
it("requests use the injected per-instance token and preserve provider validation errors", async () => {
  document.head.innerHTML =
    '<meta name="dashboard-token" content="synthetic-token">';
  const fetcher = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ error: "The PR revision changed." }), {
      status: 500,
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  await expect(
    request("/request-fix", "POST", { expectedHead: "old" }),
  ).rejects.toThrow("PR revision changed");
  expect(fetcher.mock.calls[0][1].headers).toMatchObject({
    "X-Dashboard-Token": "synthetic-token",
    "Content-Type": "application/json",
  });
});
