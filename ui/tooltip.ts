import { nextTick, shallowRef, type Directive } from "vue";
import type { Tooltip } from "./contracts";

export const tooltip = shallowRef<{ anchor: Element; content: Tooltip }>();
let timer: ReturnType<typeof setTimeout>;
export function hideTooltip() {
  clearTimeout(timer);
  tooltip.value?.anchor.removeAttribute("aria-describedby");
  tooltip.value = undefined;
}
export function holdTooltip() {
  clearTimeout(timer);
}
export function delayHideTooltip() {
  timer = setTimeout(hideTooltip, 200);
}
export function showTooltip(anchor: Element, content: Tooltip) {
  hideTooltip();
  tooltip.value = { anchor, content };
  anchor.setAttribute("aria-describedby", "workTooltip");
  void nextTick(() => {
    const tip = document.getElementById("workTooltip");
    if (!tip || tooltip.value?.anchor !== anchor) return;
    const rect = anchor.getBoundingClientRect();
    tip.style.left =
      Math.max(
        12,
        Math.min(rect.left, window.innerWidth - tip.offsetWidth - 12),
      ) + "px";
    tip.style.top =
      (rect.bottom + 10 + tip.offsetHeight < window.innerHeight
        ? rect.bottom + 10
        : Math.max(12, rect.top - tip.offsetHeight - 10)) + "px";
  });
}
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
  },
  unmounted(el) {
    cleanups.get(el)?.();
    if (tooltip.value?.anchor === el) hideTooltip();
    contents.delete(el);
    cleanups.delete(el);
  },
};
