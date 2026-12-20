/** Records a shortcut on one button: what its keys, click and blur do, and what the last attempt said. */

import { type KeyboardEvent, type RefObject, useRef, useState } from "react";
import type { Logger } from "../../../logger";
import type { PushToTalkSettingsStore } from "../../../settings/voice/push-to-talk-settings";
import type { Os } from "../../../tauri-env";
import { t } from "../../../ui/i18n";
import { speakAccel } from "../../../ui/input/format-accel";
import { type AcceleratorFromEventResult, acceleratorFromEvent } from "./accelerator-from-event";

export type RefusalReason = Extract<AcceleratorFromEventResult, { kind: "refused" }>["reason"];

export function useShortcutRecorder({
  button,
  store,
  os,
  log,
}: {
  button: RefObject<HTMLButtonElement | null>;
  store: Pick<PushToTalkSettingsStore, "set">;
  os: Os;
  log: Logger;
}) {
  const [status, setStatus] = useState<"idle" | "recording">("idle");
  const [refusal, setRefusal] = useState<RefusalReason | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const ignoreSpaceUp = useRef(false);

  // WebKit does not focus a clicked button.
  const focusButton = () => button.current?.focus({ preventScroll: true });

  function finish(said: string): void {
    setStatus("idle");
    setRefusal(null);
    setAnnouncement(said);
  }

  function start(): void {
    focusButton();
    if (status === "recording") return;
    setStatus("recording");
    setAnnouncement("");
  }

  function cancel(): void {
    if (status === "recording") finish(t("push_to_talk.status_cancelled"));
  }

  function clear(): void {
    store.set("");
    finish(t("push_to_talk.status_cleared"));
    log.info("push_to_talk_clear");
    focusButton();
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>): void {
    if (e.code === "Tab") {
      cancel();
      return;
    }
    // A key still held after it ended a recording must not start another one or close Settings.
    if (status === "recording" || e.repeat) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (e.repeat) return;
    // macOS sends no keyup for a key released while Command is held.
    ignoreSpaceUp.current = false;
    if (status !== "recording") return;

    const bare = !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey;
    if (bare && e.code === "Escape") {
      cancel();
      return;
    }
    if (bare && (e.code === "Backspace" || e.code === "Delete")) {
      clear();
      return;
    }

    const read = acceleratorFromEvent(e.nativeEvent, os);
    if (read.kind === "pending") return;
    if (read.kind === "refused") {
      setRefusal(read.reason);
      return;
    }
    ignoreSpaceUp.current = e.code === "Space";
    store.set(read.accelerator);
    finish(
      t("push_to_talk.status_set", { shortcut: speakAccel(read.accelerator, os === "macos") }),
    );
    log.info("push_to_talk_set", { accelerator: read.accelerator });
  }

  function onKeyUp(e: KeyboardEvent<HTMLButtonElement>): void {
    if (e.code !== "Space" || !ignoreSpaceUp.current) return;
    ignoreSpaceUp.current = false;
    e.preventDefault();
  }

  return {
    recording: status === "recording",
    refusal,
    announcement,
    clear,
    buttonProps: { onClick: start, onKeyDown, onKeyUp, onBlur: cancel },
  };
}
