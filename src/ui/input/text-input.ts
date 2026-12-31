/**
 * Text input — submit/busy/error/anchor for the composer surface.
 *
 * Pure renderer — firing ≠ judgment: this only collects and forwards what the
 * user typed/attached. No brain, persona, or mode branching lives here.
 */

import { createElement } from "react";
import type { AttachmentLimits } from "../../config/validators/guardrails";
import type { AttachedThread, DroppedItem } from "../../contract";
import type { InputDraft } from "../../io/bridge/message/message-bridge";
import type { InputErrorOffer } from "../../io/bridge/message/message-remote";
import { BOLD_ICON_ATTRS, glyph, SMALL_CROSS_PATHS } from "../glyph/glyph-markup";
import type { IconName } from "../glyph/icon/icon-art";
import { getLocale, subscribe as subscribeLocale, t } from "../i18n";
import { isImeComposing } from "../ime/is-ime-composing";
import { createDrawStore } from "../react-root/draw-store";
import { mountReactRoot } from "../react-root/mount-react-root";
import { createComposing } from "./composing";
import { downscaleToJpeg as defaultDownscaleToJpeg } from "./image-resize";
import { type InputDraw, TextInputView } from "./text-input-view";

export type SubmitInterception = false | "accepted" | "refused";

export interface TextInput {
  interceptSubmit(fn: (text: string, images: string[]) => SubmitInterception): void;
  /** Hotkey summon — slide up + focus; a draft replaces the field and the tray first. A no-op while the input is already open. */
  summonInput(draft?: InputDraft): void;
  /** Close the input, keeping its draft for the next summon. */
  dismissInput(): void;
  /** Whether the input is open. */
  isInputOpen(): boolean;
  /** Empties the input and returns its text and images, or null when it holds no draft. Does not close it. */
  takeDraft(): InputDraft | null;
  /** Register a submit callback. text is trimmed (empty string when sending attachments only); images is an array of data URLs; threads are the Thread chips shown. */
  onSubmit(cb: (text: string, images: string[], threads: AttachedThread[]) => void): void;
  /** Register a stop callback. Fires only when the send button is explicitly pressed while busy. */
  onStop(cb: () => void): void;
  /** Register a callback for the content-free composing state; returns an unsubscribe function. */
  onComposingChange(cb: (composing: boolean) => void): () => void;
  /**
   * Toggle processing state. When busy, the send button becomes stop (is-running + accent),
   * and Enter/submit becomes a no-op. Stopping fires only via a button click.
   */
  setBusy(busy: boolean): void;
  /** Show an inline error (e.g. send failure), optionally with a button that fixes it in place or resends the draft. */
  showInputError(message: string, action?: InputErrorOffer): void;
  /** Apply the configured attach-time caps (configs/guardrails.json → attachments). */
  setAttachmentLimits(limits: AttachmentLimits): void;
  /** Puts a sent message back into an open, empty composer, attachments included; a closed composer or one holding a draft is left alone. */
  restoreInput(text: string, images: string[]): void;
  /** Draws the attached Threads as chips in their own row above the field. */
  setThreads(threads: AttachedThread[]): void;
  /** Register a callback for a Thread chip's ×. */
  onThreadRemove(cb: (thread: AttachedThread) => void): void;
  /** Draws dropped files and folders as pills in their own row above the field. */
  setFilePills(items: DroppedItem[]): void;
  /** Register a callback for a dropped-file pill's ×. */
  onFileRemove(cb: (token: string) => void): void;
  /**
   * Set the input's bottom offset (px) for tracking the character's feet. Overrides
   * the CSS `bottom: var(--yui-input-bottom, 4%)` in pixels. null clears the var,
   * returning to the default 4%. Does not touch width or the slide-up reveal.
   */
  setInputAnchor(bottomPx: number | null): void;
  dispose(): void;
}

/** Where the form goes and what its window's form offers. */
export interface TextInputOptions {
  /** The form is appended here. */
  mount: HTMLElement;
  /** The paperclip and the image picker's image filter. */
  images: boolean;
  /** The pop-out button between the field and send. */
  pop: boolean;
  /** A first button before Attach that opens the window's list beside the input. */
  leadingButton?: { labelKey: string; icon: IconName };
  /** The composer is always visible — Escape must not close it or lose a draft. */
  keepOpen?: boolean;
  /** Prepares a picked image for attachment; defaults to the browser downscale + JPEG encode. */
  downscaleToJpeg?: (file: File) => Promise<string>;
  /** Called once when the input closes. */
  onDismiss?: () => void;
}

/** The input's elements its window wires; read-only. */
export interface TextInputParts {
  readonly form: HTMLFormElement;
  readonly field: HTMLTextAreaElement;
  /** Null without the pop-out option. */
  readonly pop: HTMLButtonElement | null;
  /** Null without the leading-button option. */
  readonly leading: HTMLButtonElement | null;
}

/** The speech bubble's positioning hooks — the input lifts the bubble above itself while open. */
interface TextInputBubbleAnchor {
  liftAboveInput(totalOffsetPx: number, animate?: boolean): void;
  resetPosition(): void;
}

// Fallback input bottom (px) before the feet anchor arrives. The starting point
// for the calculation that lifts the bubble above the input when it opens.
const DEFAULT_INPUT_BOTTOM_PX = 48;
// Minimum gap (px) between the bubble bottom and the input top.
const BUBBLE_INPUT_GAP_PX = 12;
// A hidden window holds its fade's transitionend until it shows again; the dismiss settles at this
// floor so a closed input is out of the a11y tree even when that end never arrives.
const DISMISS_FALLBACK_MS = 400;

export function createTextInput(
  {
    mount,
    images,
    pop,
    leadingButton,
    keepOpen = false,
    downscaleToJpeg = defaultDownscaleToJpeg,
    onDismiss,
  }: TextInputOptions,
  bubble: TextInputBubbleAnchor,
  onOpenChange?: (open: boolean) => void,
): TextInput & TextInputParts {
  const submitHandlers: Array<(text: string, images: string[], threads: AttachedThread[]) => void> =
    [];
  const stopHandlers: Array<() => void> = [];
  const composingHandlers: Array<(composing: boolean) => void> = [];
  const composing = createComposing((value) => {
    for (const cb of [...composingHandlers]) cb(value);
  });
  const threadRemoveHandlers: Array<(thread: AttachedThread) => void> = [];
  const fileRemoveHandlers: Array<(token: string) => void> = [];
  let submitInterceptor: ((text: string, images: string[]) => SubmitInterception) | undefined;
  // Ids the image chips are keyed by; one image may be attached twice.
  let nextAttachmentId = 0;
  // Accepted but still being read into a data URL — counts against max_count so a
  // single multi-file drop cannot slip past the cap.
  let inFlight = 0;
  // Bumped by clearAttachments — reads started for an earlier turn are discarded.
  let epoch = 0;
  // Caps arrive from configs/guardrails.json via setAttachmentLimits; null until they do.
  let limits: AttachmentLimits | null = null;
  // The standing error's Retry button; null when it offers none.
  let retryButton: HTMLButtonElement | null = null;
  // The error line's condition text, which typing over a Retry offer empties.
  let conditionText: Text | null = null;
  // Input bottom offset (px) — updated by setInputAnchor, used to lift the bubble while the input is open.
  let inputBottomPx = DEFAULT_INPUT_BOTTOM_PX;
  // The fade-out end a dismiss waits for; a summon drops it, because a hidden window delivers it late.
  let pendingDismissEnd: ((e: TransitionEvent) => void) | null = null;
  // The dismiss floor that settles when that fade end never arrives.
  let pendingDismissTimer: ReturnType<typeof setTimeout> | null = null;
  // The open state the ops read, set before the reveal's frame so summon and dismiss agree at once.
  let open = false;
  // The reveal a summon queued; a dismiss before it runs cancels it.
  let pendingReveal: number | null = null;

  const formEl = document.createElement("form");
  formEl.className = "yui-input";
  formEl.noValidate = true;
  formEl.hidden = true;
  const draw = createDrawStore<InputDraw>({
    locale: getLocale(),
    threads: [],
    filePills: [],
    attachments: [],
    busy: false,
    attachReady: false,
  });
  const view = mountReactRoot(
    formEl,
    createElement(TextInputView, {
      store: draw,
      images,
      pop,
      leading: leadingButton ?? null,
      onPaste: onFieldPaste,
      onFiles: addFiles,
      onRemoveAttachment: removeAttachment,
      onRemoveThread(thread) {
        for (const cb of threadRemoveHandlers) cb(thread);
      },
      onRemoveFile(token) {
        for (const cb of fileRemoveHandlers) cb(token);
      },
      onStop() {
        for (const cb of stopHandlers) cb();
      },
    }),
    { name: "text-input" },
  );
  mount.append(formEl);
  const field = formEl.querySelector<HTMLTextAreaElement>(".yui-input__field")!;
  const errorEl = formEl.querySelector<HTMLElement>(".yui-input__error")!;

  // While the input is open, lift the bubble above it to prevent overlap.
  // Bubble bottom = input bottom + input height + gap. Even if the feet anchor changes each frame,
  // setInputAnchor re-calls this to update just the value; that live tick settles without a glide.
  function liftBubbleAboveInput(animate = true): void {
    bubble.liftAboveInput(inputBottomPx + formEl.offsetHeight + BUBBLE_INPUT_GAP_PX, animate);
  }

  // Auto-grow the field with its content; the bubble rides above the taller input.
  function fitField(): void {
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
    if (!formEl.hidden) liftBubbleAboveInput();
  }

  function dropPendingDismiss(): void {
    if (pendingDismissEnd) formEl.removeEventListener("transitionend", pendingDismissEnd);
    pendingDismissEnd = null;
    if (pendingDismissTimer !== null) {
      clearTimeout(pendingDismissTimer);
      pendingDismissTimer = null;
    }
  }

  function hideForm(): void {
    formEl.hidden = true;
    // Measuring is 0px while hidden — summon refits.
    field.style.height = "";
    formEl.classList.remove("is-error");
    errorEl.textContent = "";
    bubble.resetPosition();
  }

  function summonInput(draft?: InputDraft): void {
    if (draft) {
      field.value = draft.text;
      clearAttachments();
      if (draft.images.length > 0) addChips(draft.images);
      fitField();
    }
    // Idempotent: a re-summon on an open input must not reset the error state or replay the reveal.
    if (isInputOpen()) return;
    open = true;
    dropPendingDismiss();
    formEl.hidden = false;
    // WKWebView starts the slide only when the closed frame is read before the reveal adds is-open.
    void formEl.offsetWidth;
    formEl.classList.remove("is-error");
    errorEl.textContent = "";
    fitField();
    // Focus lands with the summon, so typing starts at once while the slide runs beside it.
    field.focus();
    pendingReveal = requestAnimationFrame(() => {
      pendingReveal = null;
      formEl.classList.add("is-open");
    });
    onOpenChange?.(true);
  }

  function dismissInput(): void {
    composing.clear();
    // The composer's field is always open; closing it would drop a draft restored during the fade.
    if (keepOpen) return;
    const wasOpen = open;
    open = false;
    if (wasOpen) onDismiss?.();
    // No reveal ran, so no fade follows: hide at once.
    if (pendingReveal !== null) {
      cancelAnimationFrame(pendingReveal);
      pendingReveal = null;
      // Focus landed with the summon; an early hide releases it before any reveal ran.
      field.blur();
      dropPendingDismiss();
      hideForm();
      onOpenChange?.(false);
      return;
    }
    formEl.classList.remove("is-open");
    field.blur();
    const settle = (): void => {
      dropPendingDismiss();
      // A summon since the dismiss keeps the input open and shown.
      if (!open) {
        // The draft and its chips stay for the next summon; only a send empties them.
        hideForm();
        onOpenChange?.(false);
      }
    };
    const onEnd = (e: TransitionEvent): void => {
      if (e.target !== formEl || e.propertyName !== "opacity") return;
      settle();
    };
    dropPendingDismiss();
    formEl.addEventListener("transitionend", onEnd);
    pendingDismissEnd = onEnd;
    pendingDismissTimer = setTimeout(settle, DISMISS_FALLBACK_MS);
  }

  function isInputOpen(): boolean {
    return open;
  }

  function takeDraft(): InputDraft | null {
    composing.clear();
    // Thread chips are main's, replayed to every composer, so they are no part of a draft.
    const text = field.value;
    const { attachments } = draw.get();
    if (text.trim() === "" && attachments.length === 0) return null;
    field.value = "";
    clearAttachments();
    fitField();
    return { text, images: attachments.map((a) => a.url) };
  }

  function clearInputError(): void {
    retryButton = null;
    conditionText = null;
    formEl.classList.remove("is-error");
    errorEl.textContent = "";
    // The row loses its error line — re-lift the bubble.
    fitField();
  }

  function hasDraft(): boolean {
    const { attachments, threads, filePills } = draw.get();
    return (
      field.value.trim() !== "" ||
      attachments.length > 0 ||
      threads.length > 0 ||
      filePills.length > 0
    );
  }

  // Redraw the chips, keeping Retry offered only while a draft remains.
  function redrawChips(next: Partial<InputDraw>): void {
    draw.set(next);
    if (retryButton) {
      const draft = hasDraft();
      if (!draft && !conditionText?.nodeValue) clearInputError();
      else retryButton.hidden = !draft;
    }
    if (!formEl.hidden) liftBubbleAboveInput();
  }

  function showInputError(message: string, action?: InputErrorOffer): void {
    retryButton = null;
    // Shown first — the alert only announces content inserted while it is in the tree.
    formEl.classList.add("is-error");
    errorEl.textContent = message;
    conditionText = errorEl.firstChild as Text | null;
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "yui-btn yui-input__error-action";
      button.dataset.variant = "link";
      if (action === "retry") {
        button.textContent = t("input.action_retry");
        button.hidden = !hasDraft();
        button.addEventListener("click", () => {
          submitCurrent();
          field.focus();
        });
        retryButton = button;
      } else {
        button.textContent = action.label;
        button.addEventListener("click", () => {
          clearInputError();
          field.focus();
          action.onClick();
        });
      }
      // Space first — the alert announces message and label as one string otherwise.
      errorEl.append(" ", button);
    }
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "yui-btn yui-floating-chip__cross yui-input__error-dismiss";
    dismiss.dataset.variant = "quiet";
    dismiss.dataset.size = "sm";
    dismiss.dataset.iconOnly = "";
    dismiss.setAttribute("aria-label", t("aria.dismiss_error"));
    // Icon-only — a text glyph would land inside the alert's announced string.
    dismiss.innerHTML = glyph(SMALL_CROSS_PATHS, BOLD_ICON_ATTRS);
    dismiss.addEventListener("click", () => {
      clearInputError();
      field.focus();
    });
    errorEl.append(dismiss);
    // The row gains its error line — re-lift the bubble.
    fitField();
  }

  function onSubmit(cb: (text: string, images: string[], threads: AttachedThread[]) => void): void {
    submitHandlers.push(cb);
  }

  function setThreads(threads: AttachedThread[]): void {
    redrawChips({ threads });
  }

  function setFilePills(items: DroppedItem[]): void {
    redrawChips({ filePills: items });
  }

  // The attach affordance stays off while there is nothing to validate a picked image against.
  function setAttachmentLimits(next: AttachmentLimits): void {
    limits = next;
    draw.set({ attachReady: true });
  }

  function clearAttachments(): void {
    inFlight = 0;
    epoch++;
    redrawChips({ attachments: [] });
  }

  function addFiles(files: FileList | File[]): void {
    const images = Array.from(files).filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    if (!limits) {
      showInputError(t("input.attach_not_ready"));
      return;
    }
    for (const file of images) {
      if (draw.get().attachments.length + inFlight >= limits.max_count) {
        showInputError(t("input.attach_too_many", { max: limits.max_count }));
        return;
      }
      if (file.size > limits.max_image_bytes) {
        showInputError(
          t("input.attach_too_large", {
            max: Math.round((limits.max_image_bytes / 1024 / 1024) * 10) / 10,
          }),
        );
        continue;
      }
      inFlight++;
      const batch = epoch;
      void downscaleToJpeg(file)
        .then((url) => {
          if (batch !== epoch) return;
          addChips([url]);
        })
        .catch(() => {
          if (batch !== epoch) return;
          showInputError(t("input.attach_failed"));
        })
        .finally(() => {
          if (batch !== epoch) return;
          inFlight--;
        });
    }
  }

  function addChips(urls: string[]): void {
    const added = urls.map((url) => ({ id: nextAttachmentId++, url }));
    redrawChips({ attachments: [...draw.get().attachments, ...added] });
  }

  function removeAttachment(id: number): void {
    redrawChips({ attachments: draw.get().attachments.filter((a) => a.id !== id) });
  }

  function onStop(cb: () => void): void {
    stopHandlers.push(cb);
  }

  function onComposingChange(cb: (composing: boolean) => void): () => void {
    composingHandlers.push(cb);
    return () => {
      const index = composingHandlers.indexOf(cb);
      if (index >= 0) composingHandlers.splice(index, 1);
    };
  }

  // When busy: swap send→stop icon + accent, dim the field, block submit.
  function setBusy(value: boolean): void {
    // A turn reaching the backend falsifies a standing error, whatever source started it; a busy already on starts none.
    if (value && !draw.get().busy) clearInputError();
    formEl.classList.toggle("is-running", value);
    draw.set({ busy: value });
  }

  // Surfaces aren't remounted on locale change; the view draws the labels again before this returns.
  const unsubscribeLocale = subscribeLocale((locale) => {
    draw.set({ locale });
    if (!formEl.hidden) liftBubbleAboveInput();
  });

  function setInputAnchor(bottomPx: number | null): void {
    if (bottomPx === null) formEl.style.removeProperty("--yui-input-bottom");
    else formEl.style.setProperty("--yui-input-bottom", `${bottomPx}px`);
    inputBottomPx = bottomPx ?? DEFAULT_INPUT_BOTTOM_PX;
    // The feet anchor ticks every frame while the renderer runs; settle it without a glide.
    if (!formEl.hidden) liftBubbleAboveInput(false);
  }

  function submitCurrent(): void {
    const text = field.value.trim();
    const { attachments, threads, filePills } = draw.get();
    if (text === "" && attachments.length === 0 && threads.length === 0 && filePills.length === 0)
      return;
    const images = attachments.map((a) => a.url);
    const intercepted = submitInterceptor?.(text, images);
    if (intercepted === "refused") {
      fitField();
      return;
    }
    if (intercepted !== "accepted" && draw.get().busy) return;
    clearInputError();
    // A handler can redraw the chips; every one gets the chips this submit showed.
    const shown = threads;
    if (intercepted !== "accepted") for (const cb of submitHandlers) cb(text, images, shown);
    clearAttachments();
    field.value = "";
    composing.clear();
    fitField();
  }

  function restoreInput(text: string, images: string[]): void {
    if (!isInputOpen() || field.value !== "" || draw.get().attachments.length > 0 || inFlight > 0)
      return;
    field.value = text;
    if (images.length > 0) addChips(images);
    fitField();
  }

  function handleSubmit(e: Event): void {
    e.preventDefault();
    submitCurrent();
  }

  function handleFieldKey(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      dismissInput();
      return;
    }
    // Textarea has no implicit submit; WebKit reports the IME-committing Enter as keyCode 229.
    if (e.key === "Enter" && !e.shiftKey && !isImeComposing(e)) {
      e.preventDefault();
      submitCurrent();
    }
  }
  // Typing clears the error; a Retry offer stays while the field holds a draft, and only its condition line goes.
  function clearErrorOnInput(): void {
    if (!formEl.classList.contains("is-error")) return;
    if (retryButton && hasDraft()) {
      if (conditionText) conditionText.nodeValue = "";
      retryButton.hidden = false;
    } else clearInputError();
  }
  function onFieldInput(): void {
    composing.input(field.value);
  }
  function onFieldBlur(): void {
    composing.clear();
  }

  function onFieldPaste(e: ClipboardEvent): void {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files = Array.from(items)
      .filter((i) => i.kind === "file")
      .map((i) => i.getAsFile())
      .filter((f): f is File => f !== null);
    if (files.length === 0) return;
    // For a mixed text+image paste, don't block the default so the text is preserved.
    // Only block for image-only pastes so a filename doesn't leak into the field.
    if (!e.clipboardData?.getData("text")) e.preventDefault();
    addFiles(files);
  }
  function onDragOver(e: DragEvent): void {
    // Swallowed either way — a drop the webview handles itself navigates away from the app.
    e.preventDefault();
    if (limits) formEl.classList.add("is-dragover");
  }
  function onDragLeave(e: DragEvent): void {
    // dragleave also fires when entering a child element, so clear only when actually leaving the form.
    if (!formEl.contains(e.relatedTarget as Node)) formEl.classList.remove("is-dragover");
  }
  function onDrop(e: DragEvent): void {
    e.preventDefault();
    formEl.classList.remove("is-dragover");
    if (e.dataTransfer) addFiles(e.dataTransfer.files);
  }

  // The field's keydown and input stay native: the lists' capture listeners on the field run first.
  formEl.addEventListener("submit", handleSubmit);
  field.addEventListener("keydown", handleFieldKey);
  field.addEventListener("input", clearErrorOnInput);
  field.addEventListener("input", fitField);
  field.addEventListener("input", onFieldInput);
  field.addEventListener("blur", onFieldBlur);
  formEl.addEventListener("dragover", onDragOver);
  formEl.addEventListener("dragleave", onDragLeave);
  formEl.addEventListener("drop", onDrop);

  function dispose(): void {
    if (pendingReveal !== null) {
      cancelAnimationFrame(pendingReveal);
      pendingReveal = null;
    }
    dropPendingDismiss();
    unsubscribeLocale();
    composing.dispose();
    submitInterceptor = undefined;
    formEl.removeEventListener("submit", handleSubmit);
    field.removeEventListener("keydown", handleFieldKey);
    field.removeEventListener("input", clearErrorOnInput);
    field.removeEventListener("input", fitField);
    field.removeEventListener("input", onFieldInput);
    field.removeEventListener("blur", onFieldBlur);
    formEl.removeEventListener("dragover", onDragOver);
    formEl.removeEventListener("dragleave", onDragLeave);
    formEl.removeEventListener("drop", onDrop);
    view.unmount();
    submitHandlers.length = 0;
    stopHandlers.length = 0;
    composingHandlers.length = 0;
    threadRemoveHandlers.length = 0;
    fileRemoveHandlers.length = 0;
  }

  return {
    form: formEl,
    field,
    pop: formEl.querySelector<HTMLButtonElement>(".yui-input__pop"),
    leading: formEl.querySelector<HTMLButtonElement>(".yui-input__leading"),
    summonInput,
    dismissInput,
    isInputOpen,
    takeDraft,
    onSubmit,
    interceptSubmit(fn) {
      submitInterceptor = fn;
    },
    onStop,
    onComposingChange,
    setBusy,
    showInputError,
    setAttachmentLimits,
    restoreInput,
    setThreads,
    onThreadRemove(cb) {
      threadRemoveHandlers.push(cb);
    },
    setFilePills,
    onFileRemove(cb) {
      fileRemoveHandlers.push(cb);
    },
    setInputAnchor,
    dispose,
  };
}
