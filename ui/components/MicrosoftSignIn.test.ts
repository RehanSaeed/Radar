import { mount, flushPromises } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import MicrosoftSignIn from "./MicrosoftSignIn.vue";
import { hideTooltip, tooltip } from "../tooltip";

afterEach(() => {
  hideTooltip();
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
  const button = wrapper.get("button");
  expect(button.attributes("aria-disabled")).toBe("true");
  expect(wrapper.text()).toContain("Publisher approval");
  await button.trigger("focusin");
  expect(JSON.stringify(tooltip.value?.content)).toContain(
    "does not reconnect a disconnected MCP server",
  );
  await button.trigger("click");
  await flushPromises();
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
        opened: true,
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
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  await wrapper.get("a").trigger("focusin");
  expect(tooltip.value?.content.title).toBe(
    "Didn't open? Continue to Microsoft",
  );
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(fetcher.mock.calls[3][0]).toBe("/identity/cancel");
  expect(wrapper.find("a").exists()).toBe(false);
  wrapper.unmount();
});

test("keeps the fallback link and explains when the browser cannot open", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ state: "signedOut", message: "Sign in." }),
    )
    .mockResolvedValueOnce(
      Response.json({
        authorizationUrl:
          "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize?state=synthetic",
        opened: false,
        openError: "Radar could not open your default browser.",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ state: "pending", message: "Finish in your browser." }),
    );
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(MicrosoftSignIn);
  await flushPromises();
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.get("a").text()).toContain("Continue to Microsoft");
  expect(wrapper.get('[role="alert"]').text()).toBe(
    "Radar could not open your default browser.",
  );
  wrapper.unmount();
});

test("rejects untrusted sign-in destinations and surfaces failure", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ state: "signedOut", message: "Sign in." }),
    )
    .mockResolvedValueOnce(
      Response.json({
        authorizationUrl: "https://attacker.invalid/",
        opened: true,
      }),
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

test("shows the signed-in avatar with a hover-revealed sign out", async () => {
  let signedIn = true;
  const fetcher = vi.fn<typeof fetch>((input) => {
    const url = typeof input === "string" ? input : "";
    if (url === "/identity/sign-out") signedIn = false;
    if (url.startsWith("/avatar")) return Promise.resolve(new Response(null));
    return Promise.resolve(
      Response.json(
        signedIn
          ? {
              state: "signedIn",
              message: "Signed in.",
              account: {
                name: "Synthetic User",
                username: "user@example.invalid",
                avatarUrl: "https://app.vssps.visualstudio.com/avatar",
              },
            }
          : { state: "signedOut", message: "Sign in." },
      ),
    );
  });
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(MicrosoftSignIn, { attachTo: document.body });
  await flushPromises();
  const avatar = wrapper.get(".microsoft-sign-in__avatar");
  expect(avatar.attributes("aria-label")).toBe(
    "Microsoft account: Synthetic User",
  );
  await avatar.trigger("focusin");
  expect(tooltip.value?.content.fields[0][1]).toBe("user@example.invalid");
  await avatar.trigger("click");
  const signOut = wrapper.get(".microsoft-sign-in__sign-out");
  expect(document.activeElement).toBe(signOut.element);
  await signOut.trigger("click");
  await flushPromises();
  expect(fetcher.mock.calls.some(([url]) => url === "/identity/sign-out")).toBe(
    true,
  );
  expect(wrapper.find(".microsoft-sign-in__avatar").exists()).toBe(false);
  wrapper.unmount();
});
