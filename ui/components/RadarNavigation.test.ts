import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import RadarNavigation from "./RadarNavigation.vue";
import "../test/component-test-setup";

it("marks the current section and emits navigation and refresh requests", async () => {
  const navigation = mount(RadarNavigation, {
    props: {
      currentSection: "overview",
      loaded: true,
      enabled: false,
      refreshing: false,
      saving: false,
      timestamp: "Last refresh: now",
      activityFreshness: "Activity observed now",
    },
  });
  const chats = navigation.get('ul a[href="#chats"]');
  expect(navigation.get("nav").attributes("aria-label")).toBe(
    "Page navigation",
  );
  expect(
    navigation.get('ul a[href="#overview"]').attributes("aria-current"),
  ).toBe("location");
  await chats.trigger("click");
  expect(navigation.emitted("update:currentSection")).toContainEqual(["chats"]);
  await navigation.get('button:not([role="switch"])').trigger("click");
  expect(navigation.emitted("refresh")).toHaveLength(1);
});
