/** The input box as drawn: the Thread chips, dropped-file pills, image chips, and the row with the field and its buttons. */

import { type ChangeEvent, type ClipboardEvent, useRef, useSyncExternalStore } from "react";
import type { AttachedThread, DroppedItem } from "../../contract";
import { FloatingChipCross } from "../chips/floating-chip/floating-chip-cross";
import { Button } from "../controls/button/button";
import { Glyph } from "../glyph/glyph";
import { BOLD_ICON_ATTRS, ICON_ATTRS, SMALL_CROSS_PATHS } from "../glyph/glyph-markup";
import { Icon } from "../glyph/icon/icon";
import type { IconName } from "../glyph/icon/icon-art";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { ATTACH_PATHS } from "./attach-icon";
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
  filePills: DroppedItem[];
  attachments: InputAttachment[];
  busy: boolean;
  /** The attach-time caps have arrived. */
  attachReady: boolean;
}

interface TextInputViewProps {
  store: DrawStore<InputDraw>;
  /** The paperclip and the image picker's image filter. */
  images: boolean;
  /** The pop-out button between the field and send. */
  pop: boolean;
  /** The button before Attach that opens the window's list beside the input. */
  leading: { labelKey: string; icon: IconName } | null;
  onPaste(e: globalThis.ClipboardEvent): void;
  onFiles(files: FileList): void;
  onRemoveAttachment(id: number): void;
  onRemoveThread(thread: AttachedThread): void;
  onRemoveFile(token: string): void;
  onStop(): void;
}

export function TextInputView({
  store,
  images,
  pop,
  leading,
  onPaste,
  onFiles,
  onRemoveAttachment,
  onRemoveThread,
  onRemoveFile,
  onStop,
}: TextInputViewProps) {
  const { threads, filePills, attachments, busy, attachReady } = useSyncExternalStore(
    store.subscribe,
    store.get,
  );
  const picker = useRef<HTMLInputElement>(null);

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
      <div className="yui-input__threads" hidden={threads.length === 0}>
        {threads.map((thread) => (
          <span key={thread.id} className="yui-input__thread">
            <span className="yui-input__thread-label">
              {t("input.thread_chip", { title: thread.title })}
            </span>
            <FloatingChipCross
              aria-label={t("aria.remove_thread", { title: thread.title })}
              onClick={() => onRemoveThread(thread)}
            />
          </span>
        ))}
      </div>
      <ul
        className="yui-input__files"
        aria-label={t("local_access.pills_aria")}
        hidden={filePills.length === 0}
      >
        {filePills.map((item) => (
          <li
            key={item.token}
            className="yui-input__file"
            aria-label={t(
              item.kind === "folder" ? "local_access.pill_folder" : "local_access.pill_file",
              { name: item.name },
            )}
          >
            <Icon name={item.kind === "folder" ? "folder" : "doc"} size={18} />
            <span className="yui-input__file-label">{item.name}</span>
            <FloatingChipCross
              aria-label={t("local_access.pill_remove", { name: item.name })}
              onClick={() => onRemoveFile(item.token)}
            />
          </li>
        ))}
      </ul>
      <div className="yui-input__tray">
        {attachments.map(({ id, url }) => (
          <div key={id} className="yui-chip">
            {/* Decorative thumbnail — the chip's remove button conveys the attachment's presence. */}
            <img src={url} alt="" />
            <Button
              className="yui-chip__remove"
              variant="quiet"
              size="sm"
              iconOnly
              aria-label={t("aria.remove_attachment")}
              onClick={() => onRemoveAttachment(id)}
            >
              <Glyph attrs={BOLD_ICON_ATTRS} paths={SMALL_CROSS_PATHS} />
            </Button>
          </div>
        ))}
      </div>
      <div className="yui-input__row">
        {leading && (
          <Button
            className="yui-input__leading"
            variant="quiet"
            iconOnly
            disabled={busy}
            aria-label={t(leading.labelKey)}
            title={t(leading.labelKey)}
          >
            <Icon name={leading.icon} />
          </Button>
        )}
        <Button
          className="yui-input__attach"
          variant="quiet"
          iconOnly
          hidden={!images}
          disabled={!attachReady}
          aria-label={t("aria.attach_image")}
          onClick={() => picker.current?.click()}
        >
          {images && <Glyph attrs={ICON_ATTRS} paths={ATTACH_PATHS} />}
        </Button>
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
          <Button
            className="yui-input__pop"
            variant="quiet"
            iconOnly
            aria-label={t("aria.pop_message")}
            title={t("aria.pop_message")}
          >
            <Glyph attrs={ICON_ATTRS} paths={POP_ICON_PATHS} />
          </Button>
        )}
        <SendButton busy={busy} onStop={onStop} />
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
    </>
  );
}
