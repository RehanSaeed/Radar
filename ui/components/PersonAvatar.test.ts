import { expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import PersonAvatar from "./PersonAvatar.vue";
import { avatarFailures, retryFailedAvatars } from "../client";
import "../test/component-test-setup";

it("avatar warnings clear after failed sources subsequently load", async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(Error("Temporary failure"))
    .mockResolvedValue(
      new Response(JSON.stringify({ image: "data:image/png;base64,test" })),
    );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic reviewer",
        avatarUrl: "https://avatars.githubusercontent.com/example/avatar",
      },
    },
  });
  await flushPromises();
  expect(avatarFailures.size).toBe(1);
  retryFailedAvatars();
  await flushPromises();
  expect(avatarFailures.size).toBe(0);
  expect(avatar.get("img").attributes("alt")).toBe("");
});

it("clears a broken rendered avatar from both caches and recovers on refresh", async () => {
  const source =
    "https://avatars.githubusercontent.com/example/broken-render-avatar";
  const fetcher = vi.fn((_path: string, options: RequestInit) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          options.method === "DELETE"
            ? { invalidated: true }
            : { image: "data:image/png;base64,test" },
        ),
      ),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: { person: { name: "Synthetic reviewer", avatarUrl: source } },
  });
  await flushPromises();
  await avatar.get("img").trigger("error");
  await flushPromises();
  expect(avatar.find("img").exists()).toBe(false);
  expect(avatarFailures.get(source)).toBe(
    "Avatar image could not be displayed.",
  );
  expect(fetcher.mock.calls.at(-1)?.[1].method).toBe("DELETE");
  const count = fetcher.mock.calls.length;
  retryFailedAvatars();
  await flushPromises();
  expect(fetcher.mock.calls.length).toBeGreaterThan(count);
  expect(avatar.find("img").exists()).toBe(true);
  expect(avatarFailures.has(source)).toBe(false);
});

it("keeps successfully loaded portraits when another avatar needs a retry", async () => {
  const fetcher = vi.fn(() =>
    Promise.resolve(
      new Response(JSON.stringify({ image: "data:image/png;base64,test" })),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic reviewer",
        avatarUrl:
          "https://avatars.githubusercontent.com/example/healthy-avatar",
      },
    },
  });
  await flushPromises();
  const image = avatar.get("img").element;
  const count = fetcher.mock.calls.length;
  avatarFailures.set(
    "https://avatars.githubusercontent.com/example/other",
    "Unavailable",
  );
  retryFailedAvatars();
  await flushPromises();
  expect(fetcher.mock.calls).toHaveLength(count);
  expect(avatar.get("img").element).toBe(image);
});

it("tries the MCP avatar, then Gravatar, then shows deterministic initials", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const primary = "https://dev.azure.com/example/fallback-order-avatar";
  const gravatar = "https://www.gravatar.com/avatar/fallback-order?d=404&s=80";
  const avatar = mount(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic Fallback Reviewer",
        avatarUrl: primary,
        avatarFallbackUrl: gravatar,
      },
    },
  });
  await flushPromises();
  expect(avatar.get("img").attributes("src")).toBe(primary);
  await avatar.get("img").trigger("error");
  await flushPromises();
  expect(avatar.get("img").attributes("src")).toBe(gravatar);
  await avatar.get("img").trigger("error");
  await flushPromises();
  expect(avatar.find("img").exists()).toBe(false);
  expect(avatar.get(".person-avatar__initials").text()).toBe("SR");
  expect(avatar.classes().some((name) => /--tone-\d$/.test(name))).toBe(true);
  expect(avatar.attributes("title")).toBe("Synthetic Fallback Reviewer");
  expect(fetcher).not.toHaveBeenCalled();
});
