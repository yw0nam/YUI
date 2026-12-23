/** Reads a tab as the user finds it: what each row shows, one line per row. */

const ROWS = ".yui-row, .yui-disclosure-row, .yui-caution-row";

/** In view: nothing hides it, and no closed row or fold holds it. */
export const inView = (el: Element): boolean =>
  !el.closest("[hidden]") && !el.parentElement?.closest("details:not([open])");

const textOf = (el: Element | null | undefined): string =>
  (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** A control's value: a switch's state, the picked option, a field's text or its placeholder, a button's label. */
function shownValue(control: Element): string {
  if (control.matches("[role=switch]")) {
    return control.getAttribute("aria-checked") === "true" ? "on" : "off";
  }
  if (control instanceof HTMLInputElement) return control.value || control.placeholder;
  return textOf(control);
}

/** One row as `name | value | control`; a row that opens in place gives its closed line. */
function lineOf(row: Element): string {
  const named = row.matches(".yui-row")
    ? textOf(row.querySelector(".yui-row__label"))
    : textOf(row.querySelector("summary"));
  const controls = row.matches(".yui-row")
    ? row.querySelectorAll(
        ".yui-row__sub, .yui-chat-fields__value, .yui-chat-status__text, [role=switch], [role=radio][aria-checked=true], input:not([type=radio]):not([aria-hidden=true]), button:not([role]), [role=combobox]:not(input)",
      )
    : row.querySelectorAll(".yui-disclosure-row__switch [role=switch]");
  return [named, ...[...controls].filter(inView).map(shownValue)].filter(Boolean).join(" | ");
}

/** The rows in view under `root`, top to bottom. */
export const rowsInView = (root: Element): string[] =>
  [...root.querySelectorAll(ROWS)].filter(inView).map(lineOf);

/** The sentences in view under `root`: sub-lines, notes, footnotes and hints. */
export const sentencesInView = (root: Element): string[] =>
  [...root.querySelectorAll("p, .yui-row__sub, .yui-field-hint")]
    .filter((el) => inView(el) && !el.matches(".yui-chat-status") && textOf(el) !== "")
    .map(textOf);

/** The closed or open row whose line starts with `name`; its `<details>`. */
export function rowNamed(root: Element, name: string): HTMLDetailsElement | undefined {
  return [...root.querySelectorAll("summary")].find((s) => textOf(s).startsWith(name))
    ?.parentElement as HTMLDetailsElement | undefined;
}

/** Labels, headings and buttons in view whose text is cut, and boxes that run past `root`, by their text. */
export function cutInView(root: HTMLElement): string[] {
  const edge = root.getBoundingClientRect();
  return [
    ...root.querySelectorAll<HTMLElement>(
      "h1, h2, h3, summary, .yui-row__label, .yui-caution-row__title, .yui-row__sub, .yui-chat-fields__value, .yui-chat-status__text, .yui-btn, .yui-seg__btn, .yui-select, .yui-input-wrap, .yui-check__err",
    ),
  ]
    .filter((el) => inView(el) && el.getClientRects().length > 0)
    .filter((el) => {
      const box = el.getBoundingClientRect();
      return (
        el.scrollWidth > el.clientWidth + 1 ||
        box.left < edge.left - 0.5 ||
        box.right > edge.right + 0.5
      );
    })
    .map((el) => `${el.className}: ${textOf(el)}`);
}
