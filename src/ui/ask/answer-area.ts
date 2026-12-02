/** An Ask card's answer area: the prompt, toggling numbered choices, a growing field, and a send button named after what it sends. */

import "./answer-area.css";
import type { Ask, AskAnswer } from "../../contract";
import { t } from "../i18n";
import { CHECK_SVG } from "../threads/glyphs";
import { entryMarkdown } from "../threads/window/entry-markdown";

export interface Draft {
  picks: string[];
  text: string;
}

/** The field grows with its text up to this height, then scrolls. */
const FIELD_MAX_PX = 200;
/** The keyCode a keydown carries while an IME composes, where `isComposing` is not set. */
export const IME_KEYCODE = 229;

export interface AnswerArea {
  el: HTMLElement;
  /** Toggles the choice at `index`, as its number key does. */
  pick(index: number): void;
  /** Sends what is picked and typed, as Send does; nothing while there is nothing to send. */
  send(): void;
}

// Each area's ids stay its own, so two areas in one page never share them.
let areas = 0;

export function createAnswerArea(deps: {
  ask: Ask;
  draft: Draft;
  /** The last send's error, shown until the next send. */
  error: string | null;
  /** A send of this ask is in flight; send stays disabled until it settles. */
  sending: boolean;
  onDraft(draft: Draft): void;
  onSend(answer: AskAnswer): void;
  /** Where the prompt renders as the area's heading; it may sit outside the area. */
  prompt: HTMLElement;
}): AnswerArea {
  const { ask } = deps;
  const draft: Draft = { ...deps.draft, picks: [...deps.draft.picks] };
  let sending = deps.sending;
  const id = `yui-answer-${++areas}`;

  const prompt = deps.prompt;
  prompt.classList.add("yui-answer__prompt");
  prompt.id = `${id}-prompt`;
  prompt.setAttribute("role", "heading");
  prompt.setAttribute("aria-level", "3");
  prompt.replaceChildren(...entryMarkdown(ask.prompt));

  const el = document.createElement("section");
  el.className = "yui-answer";
  el.setAttribute("aria-labelledby", prompt.id);
  el.innerHTML = `
    <div class="yui-answer__head"></div>
    <div class="yui-answer__choices" role="group"></div>
    <div class="yui-answer__composer">
      <button type="button" class="yui-answer__send"></button>
    </div>
  `;
  const choicesEl = el.querySelector<HTMLElement>(".yui-answer__choices")!;
  choicesEl.setAttribute("aria-labelledby", prompt.id);
  if (ask.multiple) {
    const hint = document.createElement("small");
    hint.id = `${id}-multiple`;
    hint.className = "yui-answer__multiple";
    hint.textContent = t("ask.choose_multiple");
    choicesEl.before(hint);
    choicesEl.setAttribute("aria-describedby", hint.id);
  }
  const composer = el.querySelector<HTMLElement>(".yui-answer__composer")!;
  const send = el.querySelector<HTMLButtonElement>(".yui-answer__send")!;

  const choiceButtons = ask.choices.map((choice, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.classList.toggle("is-danger", choice.tone === "danger");
    const key = document.createElement("kbd");
    key.textContent = String(i + 1);
    button.append(key, choice.label);
    if (ask.multiple) {
      button.insertAdjacentHTML("beforeend", CHECK_SVG);
      button.lastElementChild!.classList.add("yui-answer__check");
    }
    button.addEventListener("click", () => pick(i));
    return button;
  });
  choicesEl.append(...choiceButtons);
  choicesEl.hidden = choiceButtons.length === 0;

  let field: HTMLTextAreaElement | null = null;
  if (ask.text) {
    const hint = document.createElement("small");
    hint.id = `${id}-hint`;
    hint.textContent = t("ask.send_hint");
    el.querySelector(".yui-answer__head")!.append(hint);
    field = document.createElement("textarea");
    field.rows = 1;
    field.value = draft.text;
    field.placeholder = ask.placeholder ?? "";
    field.setAttribute("aria-label", t("ask.reply_aria"));
    field.setAttribute("aria-describedby", hint.id);
    field.addEventListener("input", () => {
      draft.text = field!.value;
      deps.onDraft({ ...draft });
      grow();
      refresh();
    });
    field.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === IME_KEYCODE) return;
      e.preventDefault();
      submit();
    });
    composer.prepend(field);
  }

  if (deps.error) {
    const error = document.createElement("p");
    error.className = "yui-answer__error";
    error.setAttribute("role", "alert");
    error.textContent = t("ask.send_failed", { error: deps.error });
    el.append(error);
  }

  function grow(): void {
    if (!field) return;
    field.style.height = "auto";
    // An empty field's scrollHeight counts the lines its placeholder wraps to; it keeps its one-line minimum.
    if (!field.value) {
      field.style.height = "";
      return;
    }
    field.style.height = `${Math.min(field.scrollHeight + 2, FIELD_MAX_PX)}px`;
  }

  const text = (): string => (ask.text ? draft.text.trim() : "");
  const picked = () => ask.choices.filter((c) => draft.picks.includes(c.id));

  function refresh(): void {
    ask.choices.forEach((choice, i) => {
      choiceButtons[i]!.setAttribute("aria-pressed", String(draft.picks.includes(choice.id)));
    });
    const choices = picked();
    send.textContent =
      choices.length > 1
        ? t("ask.send_count", { n: choices.length })
        : (choices[0]?.label ?? t("ask.send"));
    send.classList.toggle(
      "is-danger",
      choices.some((choice) => choice.tone === "danger"),
    );
    send.disabled = sending || !(choices.length || text());
  }

  function pick(index: number): void {
    const choice = ask.choices[index];
    if (!choice) return;
    draft.picks = draft.picks.includes(choice.id)
      ? draft.picks.filter((id) => id !== choice.id)
      : ask.multiple
        ? [...draft.picks, choice.id]
        : [choice.id];
    deps.onDraft({ ...draft });
    refresh();
  }

  function submit(): void {
    const choices = picked();
    if (sending || !(choices.length || text())) return;
    sending = true;
    refresh();
    deps.onSend({
      ...(choices.length
        ? ask.multiple
          ? { choices: choices.map((choice) => choice.id) }
          : { choice: choices[0]!.id }
        : {}),
      ...(text() ? { text: text() } : {}),
    });
  }

  send.addEventListener("click", submit);
  refresh();
  requestAnimationFrame(grow);
  return { el, pick, send: submit };
}
