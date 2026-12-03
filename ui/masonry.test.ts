import { afterEach, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref, withDirectives } from "vue";
import { vMasonry } from "./masonry";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const setup = (unsupportedProperty?: string) => {
  let resize = () => {};
  let animate: FrameRequestCallback | undefined;
  const observe = vi.fn();
  const unobserve = vi.fn();
  const disconnect = vi.fn();
  const cancel = vi.fn();
  vi.stubGlobal("CSS", {
    supports: (property: string) => property !== unsupportedProperty,
  });
  vi.stubGlobal(
    "ResizeObserver",
    class implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resize = () => {
          callback([], this);
        };
      }
      observe = observe;
      unobserve = unobserve;
      disconnect = disconnect;
    },
  );
  const request = vi.fn((callback: FrameRequestCallback) => {
    animate = callback;
    return 7;
  });
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const heights = new Map<string, number>([
    ["first", 130.25],
    ["second", 220.5],
  ]);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(0, 0, 1000, 100),
  );
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = document.createElement("div").style;
    style.columnGap = "20px";
    style.gridColumnStart = element.textContent === "second" ? "2" : "1";
    style.blockSize = `${String(heights.get(element.textContent || "") ?? 0)}px`;
    return style;
  });
  const names = ref(["first", "second"]);
  const host = mount(
    defineComponent(
      () => () =>
        withDirectives(
          h(
            "ul",
            names.value.map((name) => h("li", { key: name }, name)),
          ),
          [[vMasonry]],
        ),
    ),
  );
  return {
    host,
    names,
    heights,
    observe,
    unobserve,
    disconnect,
    cancel,
    request,
    resize,
    animate: () => {
      animate?.(0);
    },
  };
};

it("batches natural-height changes without moving cards or using inline styles", () => {
  const { host, heights, resize, animate, request } = setup();
  const items = host.findAll("li").map((item) => item.element);
  expect(host.attributes("data-masonry-ready")).toBe("");
  expect(items.map((item) => item.getAttribute("data-masonry-span"))).toEqual([
    "151",
    "241",
  ]);
  heights.set("first", 60.5);
  resize();
  resize();
  expect(request).toHaveBeenCalledTimes(1);
  animate();
  expect(items[0].getAttribute("data-masonry-span")).toBe("81");
  expect(host.findAll("li").map((item) => item.element)).toEqual(items);
  expect(host.find("[style]").exists()).toBe(false);
  host.unmount();
});

it("unobserves filtered cards and disconnects pending work when unmounted", async () => {
  const { host, names, observe, unobserve, disconnect, cancel, resize } =
    setup();
  const removed = host.get("li").element;
  expect(observe).toHaveBeenCalledTimes(3);
  names.value = ["second"];
  await nextTick();
  expect(unobserve).toHaveBeenCalledWith(removed);
  resize();
  host.unmount();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledWith(7);
});

it("stacks the next row in its CSS-assigned column rather than the shortest column", async () => {
  const { host, names } = setup();
  names.value.push("third");
  await nextTick();
  expect(
    host.findAll("li").map((item) => item.attributes("data-masonry-row")),
  ).toEqual(["1", "1", "152"]);
  host.unmount();
});

it.each(["grid-row-end", "grid-column"])(
  "leaves an ordinary grid intact when %s enhancement is unsupported",
  (property) => {
    const { host, observe } = setup(property);
    expect(host.attributes("data-masonry-ready")).toBeUndefined();
    expect(host.get("li").attributes("data-masonry-span")).toBeUndefined();
    expect(observe).not.toHaveBeenCalled();
    host.unmount();
  },
);
