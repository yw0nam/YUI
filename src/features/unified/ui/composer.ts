/**
 * The unified chat window's composer — the message window's field under createTextInput, and the @
 * list. It collects text and a recipient pick, names a recipient in its placeholder, and turns send
 * into stop while a reply runs; routing stays with the view.
 */

import type { AttachedThread, SkillCall } from "../../../contract";
import type { BackendCommand } from "../../../io/chat/websocket/websocket-frames";
import type { SkillCommand } from "../../../io/mcp-host/skill-commands";
import type { PresetEntry } from "../../../settings/preset/active-preset";
import { createCommandInput } from "../../../ui/commands/command-input";
import { t } from "../../../ui/i18n";
import { createTextInput } from "../../../ui/input/text-input";
import "../../../ui/surfaces/surfaces.css";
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
  onSubmit(cb: (text: string, skill?: SkillCall) => void): void;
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
  /** Register a callback for the content-free composing state; returns an unsubscribe function. */
  onComposingChange(cb: (composing: boolean) => void): () => void;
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
  // Always open (keepOpen), so it takes no summon hotkey and never reports a close.
  const input = createTextInput(
    { mount: dock, images: false, pop: false, keepOpen: true },
    {
      liftAboveInput() {},
      resetPosition() {},
    },
  );
  const { form, field } = input;
  const hint = document.createElement("p");
  hint.className = "yui-uc__threads-hint";
  hint.hidden = true;
  form.before(hint);

  let mention: Mention | null = null;
  const changeCbs: Array<() => void> = [];

  // The lists' capture listeners on the field see Enter, Tab and Escape before the text input's own keydown listener.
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
  input.onSubmit(commandInput.submitted);
  input.interceptSubmit((text, images) => {
    const command = commandInput.interceptSubmit(text, images);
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
      commandInput.onSubmit((text, _images, _threads, skill) => {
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
    setBusy: input.setBusy,
    onStop: input.onStop,
    onComposingChange: input.onComposingChange,
    showError: (message, action) => input.showInputError(message, action),
    focus: () => field.focus(),
    dispose() {
      commandInput.dispose();
      picker.dispose();
      input.dispose();
      field.removeEventListener("input", changed);
      form.remove();
    },
  };
}
