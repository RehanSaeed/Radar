import { afterEach, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { row, snapshot, chat, other } from "../test/fixtures";
import ReviewRequestButton from "./ReviewRequestButton.vue";
import { fixOwner } from "../presentation";
import { provided } from "../test/component-test-setup";

afterEach(() => vi.unstubAllGlobals());

it("asks the verified owning chat to request review after explicit confirmation", async () => {
  const record = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const data = snapshot({ rows: [record] });
  const { actions, global } = provided(data);
  const button = mount(ReviewRequestButton, {
    props: { row: record, chat: other, state: data, cardId: "card" },
    global,
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify({ status: "submitted" })));
  vi.stubGlobal("fetch", fetcher);

  await button.get("button").trigger("click");
  expect(actions.dialog?.description).toContain("verified ownership or team");
  expect(actions.dialog?.description).toContain("may notify the person");
  expect(actions.dialog?.prompt).toContain("Do not guess");
  expect(actions.dialog?.prompt).toContain("available, authorized sources");
  expect(actions.dialog?.prompt).not.toContain("WorkIQ");
  expect(actions.dialog?.prompt).toContain("GitHub tools");
  expect(fetcher).not.toHaveBeenCalled();

  await actions.confirm();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe("/request-review");
  expect(fetcher.mock.calls[0][1]?.body).toMatch(
    /"chatUrl":"ghapp:\/\/session\/owner"/,
  );
  expect(actions.dialog?.result).toContain("does not confirm");
  expect(fixOwner(data, record, other)).toBe(chat);
});

it("keeps the action visible but disabled when chat messaging or fresh evidence is unavailable", async () => {
  const record = row();
  const data = snapshot({ rows: [record] });
  const { actions, global } = provided(data);
  const button = mount(ReviewRequestButton, {
    props: { row: record, chat, state: data, cardId: "card" },
    global,
  });
  actions.messaging = false;
  await button.vm.$nextTick();
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain(
    "does not expose chat messaging",
  );
  actions.messaging = true;
  await button.setProps({
    row: {
      ...record,
      checks: {
        ...record.checks,
        reviewers: { ...record.checks.reviewers, stale: true },
      },
    },
  });
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain("update reviewer evidence");
  await button.setProps({ row: { ...record, status: "Completed" } });
  expect(button.find("button").exists()).toBe(false);
});
