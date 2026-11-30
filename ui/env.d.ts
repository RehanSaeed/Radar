declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent;
  export default component;
}
interface HTMLElement {
  /** Show a native popover, optionally providing its implicit CSS anchor. */
  showPopover(options?: {
    /** Element that opened the evidence popover. */
    source?: Element;
  }): void;
}
