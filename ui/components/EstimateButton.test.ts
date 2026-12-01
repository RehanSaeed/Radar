import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { tooltip } from "../tooltip";
import { snapshot, chat } from "../test/fixtures";
import EstimateButton from "./EstimateButton.vue";
import { provided } from "../test/component-test-setup";

it("estimate controls explain the exact chat/work-item scope and prepare a confirmation", async () => {
  const data = snapshot();
  const { actions, global } = provided(data);
  const button = mount(EstimateButton, {
    props: { chat, items: data.workItems, cardId: "chat-card" },
    global,
  });
  await button.trigger("focusin");
  expect(tooltip.value?.content.fields).toContainEqual([
    "Completed work",
    "Preserved",
    "green",
  ]);
  expect(tooltip.value?.content.note).toMatch(
    /Submission does not mean estimates have been updated/,
  );
  await button.get("button").trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    chatUrl: chat.url,
    expectedItems: [data.workItems[0].url],
  });
  expect(actions.dialog?.prompt).toContain("Preserve recorded Completed Work");
});

it.each(["messaging", "busy", "unresolved"] as const)(
  "unavailable estimate actions explain their %s restriction",
  async (flag) => {
    const data = snapshot(),
      { actions, global } = provided(data);
    if (flag === "messaging") actions.messaging = false;
    if (flag === "busy") actions.busy = true;
    const button = mount(EstimateButton, {
      props: {
        chat: flag === "unresolved" ? { ...chat, id: undefined } : chat,
        items: data.workItems,
        cardId: "chat-card",
      },
      global,
    });
    expect(button.get("button").attributes("disabled")).toBeDefined();
    await button.trigger("focusin");
    expect(tooltip.value?.content.fields[0][2]).toBe("amber");
  },
);
