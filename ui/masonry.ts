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
      ) ||
      !CSS.supports(
        "grid-column",
        "calc(mod(sibling-index(), round(down, 1px / 1px)) + 1)",
      )
    )
      return;

    let frame: number | undefined;
    const observed = new Set<Element>();
    const layout = () => {
      if (!list.getBoundingClientRect().width) return;
      const gap = Number.parseFloat(getComputedStyle(list).columnGap);
      const nextRows = new Map<string, number>();
      const positions = [...list.children].map((item) => {
        const style = getComputedStyle(item);
        const span = Math.ceil(Number.parseFloat(style.blockSize) + gap);
        const row = nextRows.get(style.gridColumnStart) ?? 1;
        nextRows.set(style.gridColumnStart, row + span);
        return { row: String(row), span: String(span) };
      });
      for (const [index, item] of [...list.children].entries()) {
        const position = positions[index];
        if (item.getAttribute("data-masonry-span") !== position.span)
          item.setAttribute("data-masonry-span", position.span);
        if (item.getAttribute("data-masonry-row") !== position.row)
          item.setAttribute("data-masonry-row", position.row);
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
