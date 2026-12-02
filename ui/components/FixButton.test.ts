import { expect, it, describe } from "vitest";
import { mount } from "@vue/test-utils";
import { tooltip } from "../tooltip";
import { row, snapshot, chat, other } from "../test/fixtures";
import FixButton from "./FixButton.vue";
import { fixOwner } from "../presentation";
import { provided } from "../test/component-test-setup";

it("review feedback control is contextual and explains unavailable messaging and stale evidence", async () => {
  const review = row({
    scope: {
      provider: "azure-devops",
      organization: "example",
      project: "project",
      repository: "repo",
    },
    checks: {
      ...row().checks,
      comments: { color: "red", text: "2 active comments" },
    },
    evidence: { threads: { active: 1, other: 0 } },
    commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
  });
  const data = snapshot({ rows: [review] });
  const { actions, global } = provided(data);
  const button = mount(FixButton, {
    props: { row: review, chat, state: data, cardId: "card", kind: "review" },
    global,
  });
  expect(button.get("button").attributes("aria-label")).toBe(
    "Ask agent to address review feedback for PR #1",
  );
  actions.messaging = false;
  await button.vm.$nextTick();
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain(
    "does not expose chat messaging",
  );
  actions.messaging = true;
  await button.setProps({ row: { ...review, stale: true } });
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain(
    "update the review feedback",
  );
  await button.setProps({
    row: { ...review, evidence: { threads: { active: 0, other: 0 } } },
  });
  expect(button.find("button").exists()).toBe(false);
});

it("fix controls target the active PR's direct owner, not another chat on a shared card", async () => {
  const data = snapshot({ rows: [row({ mergeStatus: "conflicts" })] });
  const { actions, global } = provided(data);
  const button = mount(FixButton, {
    props: {
      row: data.rows[0],
      chat: other,
      state: data,
      cardId: "chat-card",
      kind: "conflicts",
    },
    global,
  });
  await button.get("button").trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    chatUrl: chat.url,
    expectedHead: "revision",
  });
  expect(
    fixOwner(data, { ...data.rows[0], sessions: [] }, other),
  ).toBeUndefined();
});

describe.each(["build", "conflicts"] as const)("%s fix controls", (kind) => {
  it("use compact styling, keyboard-accessible rich tooltips and disable unverified owners", async () => {
    const data = snapshot({ rows: [row({ mergeStatus: "conflicts" })] });
    const { global } = provided(data);
    const button = mount(FixButton, {
      props: {
        row: data.rows[0],
        chat: other,
        state: data,
        cardId: "chat-card",
        kind,
      },
      global,
    });
    expect(button.classes()).toContain("fix-button");
    expect(button.findAll("svg")).toHaveLength(1);
    await button.trigger("focusin");
    expect(tooltip.value?.content.fields[0][2]).toBe("red");
    expect(tooltip.value?.content.fields[2][1]).toBe(chat.name);
    expect(tooltip.value?.content.note).toMatch(/does not merge/);
    await button.setProps({ row: { ...data.rows[0], sessions: [] } });
    expect(button.get("button").attributes("disabled")).toBeDefined();
    expect(button.attributes("tabindex")).toBe("0");
    await button.setProps({ row: { ...data.rows[0], status: "Completed" } });
    expect(button.find("button").exists()).toBe(false);
  });
});
