import { flushPromises, mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import ReviewRequestButton from "./ReviewRequestButton.vue";
import { row } from "../test/fixtures";
import "../test/component-test-setup";

it("requires a verified selection and explicit confirmation before requesting review", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ login: "person", id: 2 })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ verified: true, login: "person" })),
    );
  vi.stubGlobal("fetch", fetcher);
  const wrapper = mount(ReviewRequestButton, {
    props: {
      row: row({
        scope: {
          provider: "github",
          organization: "example",
          project: "repo",
          repository: "repo",
          account: "actor",
        },
      }),
    },
    attachTo: document.body,
  });
  await wrapper.get("button").trigger("click");
  await wrapper.get("input").setValue("person");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(wrapper.text()).toContain("will notify");
  expect(wrapper.text()).toContain("@person");
  await wrapper
    .findAll("button")
    .find((button) => button.text() === "Request review")
    ?.trigger("click");
  await flushPromises();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(wrapper.text()).toContain("does not mean the review is complete");
  wrapper.unmount();
  vi.unstubAllGlobals();
});

it("closes the confirmation without sending if the selected PR changes", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response(JSON.stringify({ login: "person", id: 2 })),
    );
  vi.stubGlobal("fetch", fetcher);
  const github = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
      account: "actor",
    },
  });
  const wrapper = mount(ReviewRequestButton, {
    props: { row: github },
    attachTo: document.body,
  });
  await wrapper.get("button").trigger("click");
  await wrapper.get("input").setValue("person");
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  await wrapper.setProps({ row: { ...github, head: "new-revision" } });
  expect(wrapper.get("dialog").element.open).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  wrapper.unmount();
});
