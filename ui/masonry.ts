import type { ObjectDirective } from "vue";

const layouts = new WeakMap<
  HTMLElement,
  {
    refresh: () => void;
    dispose: () => void;
  }
>();

export const vMasonry: ObjectDirective<HTMLElement> = {
  mounted: (list) => {
    if (
      typeof ResizeObserver === "undefined" ||
      !CSS.supports(
        "grid-row-end",
        "span attr(data-masonry-span type(<integer>), 1)",
      )
    )
      return;

    let frame: number | undefined;
    const observed = new Set<Element>();
    const layout = () => {
      const gap = Number.parseFloat(getComputedStyle(list).columnGap);
      const spans = [...list.children].map((item) =>
        String(
          Math.ceil(Number.parseFloat(getComputedStyle(item).blockSize) + gap),
        ),
      );
      for (const [index, item] of [...list.children].entries()) {
        if (item.getAttribute("data-masonry-span") !== spans[index])
          item.setAttribute("data-masonry-span", spans[index]);
      }
      list.setAttribute("data-masonry-ready", "");
    };
    const observer = new ResizeObserver(() => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        layout();
      });
    });
    const refresh = () => {
      const current = new Set<Element>([list, ...list.children]);
      for (const element of observed) {
        if (!current.has(element)) {
          observer.unobserve(element);
          observed.delete(element);
        }
      }
      for (const element of current) {
        if (!observed.has(element)) {
          observer.observe(element);
          observed.add(element);
        }
      }
      layout();
    };
    layouts.set(list, {
      refresh,
      dispose: () => {
        observer.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
      },
    });
    refresh();
  },
  updated: (list) => layouts.get(list)?.refresh(),
  beforeUnmount: (list) => {
    layouts.get(list)?.dispose();
    layouts.delete(list);
  },
};
