/** Marks an element whose content runs past its visible part so that edge fades. */
import "./scroll-fade.css";

/** Marks `el` while more of its content sits below its visible part, and with `top` also while some sits above; each such edge then fades. */
export function markClipped(el: HTMLElement, opts?: { top?: boolean }): void {
  el.classList.add("yui-scroll-fade");
  el.classList.toggle("is-clipped", el.scrollHeight - el.scrollTop - el.clientHeight > 1);
  if (opts?.top) el.classList.toggle("is-clipped-above", el.scrollTop > 1);
}
