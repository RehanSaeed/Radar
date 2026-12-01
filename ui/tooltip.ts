import { nextTick, shallowRef, type Directive } from "vue";
import type { Tooltip } from "./contracts";
export const tooltip = shallowRef<{
  /** Element that opened the evidence popover. */
  anchor: Element;
  /** Structured evidence associated with the focused or hovered control. */
  content: Tooltip;
}>();
let timer: ReturnType<typeof setTimeout>;
export const hideTooltip = () => {
  clearTimeout(timer);
  tooltip.value?.anchor.removeAttribute("aria-describedby");
  tooltip.value = undefined;
};
export const holdTooltip = () => {
  clearTimeout(timer);
};
export const delayHideTooltip = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const panel = document.getElementById("workTooltip");
    if (
      panel?.matches(":hover") ||
      panel?.contains(document.activeElement) ||
      tooltip.value?.anchor === document.activeElement
    ) {
      delayHideTooltip();
      return;
    }
    hideTooltip();
  }, 200);
};
export const showTooltip = (anchor: Element, content: Tooltip) => {
  hideTooltip();
  tooltip.value = { anchor, content };
  anchor.setAttribute("aria-describedby", "workTooltip");
  void nextTick(() => {
    const tip = document.getElementById("workTooltip");
    if (!tip || tooltip.value?.anchor !== anchor) return;
    // Popover supplies an implicit anchor; unsupported anchor positioning uses
    // the stylesheet's viewport-safe fallback rather than injecting inline CSS.
    if (typeof tip.showPopover === "function")
      tip.showPopover({ source: anchor });
  });
};
const contents = new WeakMap<Element, Tooltip | undefined>();
const cleanups = new WeakMap<Element, () => void>();
export const vTooltip: Directive<Element, Tooltip | undefined> = {
  mounted(el, binding) {
    contents.set(el, binding.value);
    const show = () => {
      const content = contents.get(el);
      if (content) showTooltip(el, content);
    };
    const escape = (event: Event) => {
      if ((event as KeyboardEvent).key === "Escape") hideTooltip();
    };
    const handlers = {
      mouseenter: show,
      mouseleave: delayHideTooltip,
      focusin: show,
      focusout: delayHideTooltip,
      keydown: escape,
    };
    for (const [name, handler] of Object.entries(handlers))
      el.addEventListener(name, handler);
    cleanups.set(el, () => {
      for (const [name, handler] of Object.entries(handlers))
        el.removeEventListener(name, handler);
    });
  },
  updated(el, binding) {
    contents.set(el, binding.value);
    if (tooltip.value?.anchor === el) {
      if (binding.value) tooltip.value = { anchor: el, content: binding.value };
      else hideTooltip();
    }
  },
  unmounted(el) {
    cleanups.get(el)?.();
    if (tooltip.value?.anchor === el) hideTooltip();
    contents.delete(el);
    cleanups.delete(el);
  },
};
