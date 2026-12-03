/** Marks an element whose content runs past its visible part so that edge fades. */
import "./scroll-fade.css";

export function clippedEdges(el: HTMLElement, opts?: { top?: boolean }) {
  return {
    below: el.scrollHeight - el.scrollTop - el.clientHeight > 1,
    above: opts?.top === true && el.scrollTop > 1,
  };
}

/** Marks `el` while more of its content sits below its visible part, and with `top` also while some sits above; each such edge then fades. */
export function markClipped(el: HTMLElement, opts?: { top?: boolean }): void {
  const { below, above } = clippedEdges(el, opts);
  el.classList.add("yui-scroll-fade");
  el.classList.toggle("is-clipped", below);
  if (opts?.top) el.classList.toggle("is-clipped-above", above);
}
