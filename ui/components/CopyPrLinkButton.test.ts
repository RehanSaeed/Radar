import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import CopyPrLinkButton from "./CopyPrLinkButton.vue";

const clipboard = (writeText = vi.fn().mockResolvedValue(undefined)) => {
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  return writeText;
};

it("copies the exact URL only after activation and waits for clipboard completion", async () => {
  let finish: (() => void) | undefined;
  const writeText = clipboard(
    vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  );
  const url =
    "https://example.test/project/_git/repo/pullrequest/42?view=files";
  const wrapper = mount(CopyPrLinkButton, { props: { url } });
  const button = wrapper.get<HTMLButtonElement>("button");
  expect(writeText).not.toHaveBeenCalled();
  await button.trigger("click");
  expect(writeText).toHaveBeenCalledExactlyOnceWith(url);
  expect(button.element.disabled).toBe(true);
  expect(wrapper.get('[role="status"]').text()).toBe("Copying PR link...");
  await button.trigger("click");
  expect(writeText).toHaveBeenCalledTimes(1);
  finish?.();
  await flushPromises();
  expect(wrapper.get('[role="status"]').text()).toBe("PR link copied.");
  expect(button.element.disabled).toBe(false);
});

it("reports permission rejection without claiming success and allows retry", async () => {
  const writeText = clipboard(
    vi
      .fn()
      .mockRejectedValue(
        new DOMException("Permission denied", "NotAllowedError"),
      ),
  );
  const wrapper = mount(CopyPrLinkButton, {
    props: { url: "https://example.test/pr/42" },
  });
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.get('[role="status"]').text()).toContain(
    "Could not copy PR link:",
  );
  expect(wrapper.text()).toContain("Permission denied");
  expect(wrapper.text()).toContain("copy the PR link manually");
  expect(wrapper.text()).not.toContain("PR link copied.");
  writeText.mockResolvedValue(undefined);
  await wrapper.get("button").trigger("click");
  await flushPromises();
  expect(wrapper.get('[role="status"]').text()).toBe("PR link copied.");
});

it.each([
  { url: "", secure: true, available: true, reason: "No PR URL" },
  {
    url: "https://example.test/pr/42",
    secure: false,
    available: true,
    reason: "Clipboard access is unavailable",
  },
  {
    url: "https://example.test/pr/42",
    secure: true,
    available: false,
    reason: "Clipboard access is unavailable",
  },
])(
  "explains unavailable clipboard action: $reason ($secure, $available)",
  async ({ url, secure, available, reason }) => {
    const writeText = clipboard();
    vi.stubGlobal("isSecureContext", secure);
    if (!available) vi.stubGlobal("navigator", {});
    const wrapper = mount(CopyPrLinkButton, { props: { url } });
    expect(wrapper.get<HTMLButtonElement>("button").element.disabled).toBe(
      true,
    );
    expect(wrapper.get("button").attributes("title")).toContain(reason);
    expect(wrapper.get('[tabindex="0"]').attributes("aria-label")).toContain(
      reason,
    );
    await wrapper.get("button").trigger("click");
    expect(writeText).not.toHaveBeenCalled();
  },
);
