import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import MicrosoftSignIn from "./MicrosoftSignIn.vue";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("keeps activation disabled and explains that MCP has its own connection", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      state: "disabled",
      message: "Publisher approval is required.",
    }),
  );
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(MicrosoftSignIn);
  await flushPromises();
  expect(wrapper.get("button").attributes("disabled")).toBeDefined();
  expect(wrapper.text()).toContain("Publisher approval");
  expect(wrapper.text()).toContain(
    "does not reconnect a disconnected MCP server",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  wrapper.unmount();
});

test("requires explicit activation and offers only a validated Microsoft link", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ state: "signedOut", message: "Sign in." }),
    )
    .mockResolvedValueOnce(
      Response.json({
        authorizationUrl:
          "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=synthetic",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ state: "pending", message: "Finish in your browser." }),
    )
    .mockResolvedValueOnce(
      Response.json({ state: "signedOut", message: "Sign in." }),
    );
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(MicrosoftSignIn);
  await flushPromises();
  expect(
    fetcher.mock.calls.every(([, options]) => options?.method === "GET"),
  ).toBe(true);
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(fetcher.mock.calls[1][0]).toBe("/identity/begin");
  expect(fetcher.mock.calls[1][1]?.method).toBe("POST");
  expect(wrapper.get("a").attributes("rel")).toBe("noopener noreferrer");
  expect(wrapper.get("a").attributes("href")).toMatch(
    /^https:\/\/login.microsoftonline.com\//,
  );
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(fetcher.mock.calls[3][0]).toBe("/identity/cancel");
  expect(wrapper.find("a").exists()).toBe(false);
  wrapper.unmount();
});

test("rejects untrusted sign-in destinations and surfaces failure", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ state: "signedOut", message: "Sign in." }),
    )
    .mockResolvedValueOnce(
      Response.json({ authorizationUrl: "https://attacker.invalid/" }),
    );
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(MicrosoftSignIn);
  await flushPromises();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.find("a").exists()).toBe(false);
  expect(wrapper.get('[role="alert"]').text()).toContain("invalid data");
  wrapper.unmount();
});
