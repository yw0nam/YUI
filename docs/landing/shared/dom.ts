export const $ = <T extends HTMLElement | SVGElement = HTMLElement>(id: string) =>
  document.getElementById(id) as unknown as T;
export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const show = (el: Element, on: boolean) => el.classList.toggle("on", on);
export const moveTo = (el: HTMLElement | SVGElement, x: number, y: number) => {
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
};
/** Tells a screen reader what changed. */
export const announce = (text: string) => {
  $("live").textContent = text;
};
