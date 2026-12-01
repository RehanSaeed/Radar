import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, beforeEach, vi } from "vitest";
import { ref } from "vue";
import { actionsKey, createActions } from "../actions";
import { avatarFailures } from "../client";
import type { Snapshot } from "../contracts";
import { hideTooltip } from "../tooltip";
import { snapshot } from "./fixtures";

enableAutoUnmount(afterEach);

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    }),
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    }),
  });
});

afterEach(() => {
  hideTooltip();
  avatarFailures.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

export const provided = (data = snapshot()) => {
  const actions = createActions(ref<Snapshot | undefined>(data), ref(false));
  actions.messaging = true;
  return { actions, global: { provide: { [actionsKey as symbol]: actions } } };
};
