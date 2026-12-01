/**
 * The unified chat window's composer — the message window's field under createTextInput, and the @
 * list. It collects text and a recipient pick, names a recipient in its placeholder, and turns send
 * into stop while a reply runs; routing stays with the view.
 */

import type { AttachedThread, SkillTurn } from "../../contract";
import type { BackendCommand } from "../../io/chat/push/push-frames";
import type { SkillCommand } from "../../io/mcp-host/skill-commands";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { createCommandInput } from "../commands/command-input";
import { createSkillSubmit } from "../commands/skill-submit";
import { t } from "../i18n";
import { createTextInput } from "../input/text-input";
import "../surfaces/surfaces.css";
import { createMentionPicker } from "./mention-picker";
import { countedMention, type Mention, typedMention, typedMentionLength } from "./targets";

export interface Composer {
  setCommands(commands: BackendCommand[], name?: string): void;
  setSkills(skills: SkillCommand[]): void;
  onCommand(cb: (name: string, args: string) => boolean): void;
  /** The picked recipient, or null. */
  getMention(): Mention | null;
  /** The recipient a send names: the picked chip, else a typed leading @name; null leaves the fallback target to the routing. */
  getExplicitMention(): Mention | null;
  setMention(mention: Mention | null): void;
  /** Fires when getExplicitMention() may have changed: a pick, the field's text. */
  onChange(cb: () => void): void;
  /** Names a recipient in the field's placeholder; undefined, or an empty cast, names none. */
  showRecipient(name: string | undefined): void;
  /** Refreshes an open @ list from the current cast. */
  refreshCast(): void;
  /** Puts text in the field, after what it holds, the way typing does; focus stays where it is. */
  fill(text: string): void;
  /** Drops the field's leading @name token, with its space, the way typing does; the rest stays. */
  consumeMentionToken(): void;
  /** text is trimmed, and empty only when Threads are attached or a Skill command runs. */
  onSubmit(cb: (text: string, skill?: SkillTurn) => void): void;
  /** Draws main's attached Threads as chips above the field. */
  setThreads(threads: AttachedThread[]): void;
  onThreadRemove(cb: (thread: AttachedThread) => void): void;
  /** Re-reads `allowed`: a pick it no longer allows is dropped, and while it holds sends the hint shows above the field and a typed leading @name it does not allow is refused with it. */
  holdRecipients(hint: string | undefined): void;
  /** Puts a failed send's text back while the field is empty. */
  restore(text: string): void;
  /** While busy, send becomes stop and Enter sends nothing. */
  setBusy(busy: boolean): void;
  onStop(cb: () => void): void;
  /** The inline error, with a button that fixes it in place when given. */
  showError(message: string, action?: { label: string; onClick(): void }): void;
  focus(): void;
  dispose(): void;
}

export function createComposer(deps: {
  mount: HTMLElement;
  cast: () => PresetEntry[];
  /** The recipients a send may name, which the @ list offers. */
  allowed: (mention: Mention) => boolean;
}): Composer {
  const dock = deps.mount;
  dock.insertAdjacentHTML(
    "beforeend",
    `<form class="yui-input" novalidate hidden>
      <div class="yui-input__tray"></div>
      <div class="yui-input__row">
        <button type="button" class="yui-input__btn yui-input__attach" hidden></button>
        <textarea class="yui-input__field" rows="1" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <span class="yui-input__error" role="alert"></span>
        <button class="yui-input__btn yui-input__send" type="submit">
          <span class="icon-send" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg></span>
          <span class="icon-stop" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg></span>
        </button>
        <input type="file" class="yui-input__picker" hidden />
      </div>
    </form>`,
  );
  const q = <T extends HTMLElement>(sel: string): T => dock.querySelector<T>(sel)!;
  const form = q<HTMLFormElement>(".yui-input");
  const field = q<HTMLTextAreaElement>(".yui-input__field");
  const hint = document.createElement("p");
  hint.className = "yui-uc__threads-hint";
  hint.hidden = true;
  form.before(hint);

  let mention: Mention | null = null;
  const changeCbs: Array<() => void> = [];

  // The picker's capture listener is added first, so it sees Enter and Escape before the text input.
  const picker = createMentionPicker({
    field,
    mount: dock,
    cast: deps.cast,
    allowed: deps.allowed,
    onPick: setMention,
  });
  let commandRecipient: string | undefined;
  const commandInput = createCommandInput({
    field,
    form,
    mount: dock,
    label: () =>
      commandRecipient === undefined
        ? t("command.list_label")
        : t("command.list_label_for", { name: commandRecipient }),
  });
  // No summon hotkey here: a dismissed field opens again at once.
  const input = createTextInput(
    {
      formEl: form,
      field,
      errorEl: q(".yui-input__error"),
      trayEl: q(".yui-input__tray"),
      attachBtn: q(".yui-input__attach"),
      picker: q(".yui-input__picker"),
      sendBtn: q(".yui-input__send"),
    },
    { liftAboveInput() {}, resetPosition() {} },
    (open) => {
      if (!open) input.summonInput();
    },
  );
  let busy = false;
  const skills = createSkillSubmit({ commands: commandInput, input, busy: () => busy });
  input.interceptSubmit((text, images, threads) => {
    const command = commandInput.interceptSubmit(text, images, threads);
    if (command !== false || hint.hidden) return command;
    const typed = typedMention(text, deps.cast());
    if (typed === null || deps.allowed(typed)) return false;
    input.showInputError(hint.textContent ?? "");
    return "refused";
  });
  input.summonInput();

  // The recipient a send names before the fallback: the counted pick, else a typed leading @name.
  function named(): Mention | null {
    const cast = deps.cast();
    return countedMention(mention, cast) ?? typedMention(field.value, cast);
  }

  function changed(): void {
    for (const cb of changeCbs) cb();
  }

  function setMention(next: Mention | null): void {
    mention = next;
    changed();
  }

  field.addEventListener("input", changed);

  return {
    setCommands(commands, name) {
      commandRecipient = name;
      commandInput.setCommands(commands);
    },
    onCommand: commandInput.onCommand,
    setSkills: commandInput.setSkills,
    getMention: () => mention,
    getExplicitMention: () => named(),
    setMention,
    onChange: (cb) => void changeCbs.push(cb),
    showRecipient(name) {
      field.placeholder =
        name === undefined ? t("input.placeholder") : t("unified.placeholder_to", { name });
    },
    refreshCast() {
      picker.refresh();
    },
    fill(text) {
      field.value = field.value ? `${field.value} ${text}` : text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
    consumeMentionToken() {
      const length = typedMentionLength(field.value, deps.cast());
      if (length === null) return;
      field.value = field.value.slice(length);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    },
    onSubmit: (cb) =>
      skills.onSubmit((text, _images, _threads, skill) => {
        cb(text, skill);
        // The field clears after the submit handlers, with no input event — the recipient follows then.
        queueMicrotask(changed);
      }),
    setThreads: input.setThreads,
    onThreadRemove: input.onThreadRemove,
    holdRecipients(text) {
      if (mention !== null && !deps.allowed(mention)) mention = null;
      const changedHold = hint.hidden !== (text === undefined);
      hint.textContent = text ?? "";
      hint.hidden = text === undefined;
      if (changedHold) picker.refresh();
    },
    restore: (text) => input.restoreInput(text, []),
    setBusy(next) {
      busy = next;
      input.setBusy(next);
    },
    onStop: input.onStop,
    showError: (message, action) => input.showInputError(message, action),
    focus: () => field.focus(),
    dispose() {
      skills.dispose();
      commandInput.dispose();
      picker.dispose();
      input.dispose();
      field.removeEventListener("input", changed);
      form.remove();
    },
  };
}
