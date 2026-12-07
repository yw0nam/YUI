/** The input box as drawn: the Thread chips, the image chips, and the row with the field and its buttons. */

import { clsx } from "clsx";
import { type ChangeEvent, type ClipboardEvent, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { AttachedThread, DroppedInspectItem } from "../../contract";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, ICON_ATTRS, LINE_ATTRS, SMALL_CROSS_PATHS } from "../glyph/glyph-markup";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { POP_ICON_PATHS } from "./pop-icon";
import { SendButton } from "./send-button";

export interface InputAttachment {
  id: number;
  /** The image as a data URL. */
  url: string;
}

export interface InputDraw {
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
  threads: AttachedThread[];
  fileAttachments: DroppedInspectItem[];
  attachments: InputAttachment[];
  busy: boolean;
  /** The attach-time caps have arrived. */
  attachReady: boolean;
  /** Native drag-hover cue is active over the pet window. */
  dropCueActive: boolean;
  /** Non-whitespace text is currently in the textarea. */
  hasText: boolean;
}

const DROP_CUE_PATHS =
  '<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M5 17v1a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1"/>';

function RemoveGlyph() {
  return <Glyph attrs={BOLD_ICON_ATTRS} paths={SMALL_CROSS_PATHS} />;
}

interface TextInputViewProps {
  store: DrawStore<InputDraw>;
  /** The paperclip and the image picker's image filter. */
  images: boolean;
  /** The pop-out button between the field and send. */
  pop: boolean;
  /** Opt-in pet-window file-drop pills and drag-hover cue. */
  enableFileAttachments: boolean;
  /** Overlay root where the drop cue portals so it shows even when the composer is closed. */
  dropCueMount: HTMLElement;
  onPaste(e: globalThis.ClipboardEvent): void;
  onFiles(files: FileList): void;
  onRemoveAttachment(id: number): void;
  onRemoveThread(thread: AttachedThread): void;
  onRemoveFileAttachment(path: string): void;
  onStop(): void;
}

export function TextInputView({
  store,
  images,
  pop,
  enableFileAttachments,
  dropCueMount,
  onPaste,
  onFiles,
  onRemoveAttachment,
  onRemoveThread,
  onRemoveFileAttachment,
  onStop,
}: TextInputViewProps) {
  const { threads, fileAttachments, attachments, busy, attachReady, dropCueActive, hasText } =
    useSyncExternalStore(store.subscribe, store.get);
  const picker = useRef<HTMLInputElement>(null);
  const ready =
    hasText || attachments.length > 0 || threads.length > 0 || fileAttachments.length > 0;

  function handlePaste(e: ClipboardEvent): void {
    onPaste(e.nativeEvent);
  }

  function handlePick(e: ChangeEvent<HTMLInputElement>): void {
    const input = e.currentTarget;
    if (input.files) onFiles(input.files);
    input.value = "";
  }

  return (
    <>
      <section
        className="yui-input__threads"
        hidden={threads.length === 0 && fileAttachments.length === 0}
        aria-label={fileAttachments.length > 0 ? t("local_access.pills_aria") : undefined}
      >
        {threads.map((thread) => (
          <span key={thread.id} className="yui-input__thread">
            <span className="yui-input__thread-label">
              {t("input.thread_chip", { title: thread.title })}
            </span>
            <button
              type="button"
              className="yui-input__thread-remove"
              aria-label={t("aria.remove_thread", { title: thread.title })}
              onClick={() => onRemoveThread(thread)}
            >
              <RemoveGlyph />
            </button>
          </span>
        ))}
        {fileAttachments.map((file) => (
          <span key={file.path} className="yui-input__thread" data-file-path={file.path}>
            <span className="yui-input__thread-label">
              {t(file.kind === "folder" ? "local_access.pill_folder" : "local_access.pill_file", {
                name: file.name,
              })}
            </span>
            <button
              type="button"
              className="yui-input__thread-remove"
              aria-label={t("local_access.pill_remove", { name: file.name })}
              onClick={() => onRemoveFileAttachment(file.path)}
            >
              <RemoveGlyph />
            </button>
          </span>
        ))}
      </section>
      <div className="yui-input__tray">
        {attachments.map(({ id, url }) => (
          <div key={id} className="yui-chip">
            {/* Decorative thumbnail — the chip's remove button conveys the attachment's presence. */}
            <img src={url} alt="" />
            <button
              type="button"
              className="yui-chip__remove"
              aria-label={t("aria.remove_attachment")}
              onClick={() => onRemoveAttachment(id)}
            >
              <RemoveGlyph />
            </button>
          </div>
        ))}
      </div>
      <div className="yui-input__row">
        <button
          type="button"
          className="yui-input__btn yui-input__attach"
          hidden={!images}
          disabled={!attachReady}
          aria-label={t("aria.attach_image")}
          onClick={() => picker.current?.click()}
        >
          {images && (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          )}
        </button>
        <textarea
          className="yui-input__field"
          rows={1}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={t("input.placeholder")}
          aria-label={t("aria.input_field")}
          onPaste={handlePaste}
        />
        {/* The facade fills the error line: it writes the text after showing the alert. */}
        <span className="yui-input__error" role="alert" />
        {pop && (
          <button
            type="button"
            className="yui-input__btn yui-input__pop"
            aria-label={t("aria.pop_message")}
            title={t("aria.pop_message")}
          >
            <Glyph attrs={LINE_ATTRS} paths={POP_ICON_PATHS} />
          </button>
        )}
        <SendButton busy={busy} ready={ready} onStop={onStop} />
        <input
          ref={picker}
          type="file"
          className="yui-input__picker"
          accept={images ? "image/*" : undefined}
          multiple={images}
          hidden
          onChange={handlePick}
        />
      </div>
      {enableFileAttachments &&
        createPortal(
          <div
            className={clsx("yui-drop-cue", dropCueActive && "is-active")}
            role="status"
            hidden={!dropCueActive}
          >
            <Glyph attrs={ICON_ATTRS} paths={DROP_CUE_PATHS} />
            <span>{t("local_access.drop_cue")}</span>
          </div>,
          dropCueMount,
        )}
    </>
  );
}
