/** The status label as drawn: the capture, voice, tool, Rest and turn-notice tells in one pill. */

import { clsx } from "clsx";
import { useSyncExternalStore } from "react";
import type { VoiceInputState } from "../../io/voice/stt-vad";
import type { DrawStore } from "../react-root/draw-store";

export type ToolMark = "running" | "done" | "failed";

export interface StatusLabelDraw {
  /** Null when the label carries no capture segment. */
  capture: { shown: boolean; label?: string } | null;
  voice: {
    shown: boolean;
    state?: VoiceInputState;
    label?: string;
    tabIndex: number;
    toggle: boolean;
  };
  /** The notice's own mark, for a typed turn that has no mic to lead it. */
  turn: boolean;
  separator: boolean;
  dot: { shown: boolean; tool?: ToolMark; voice?: VoiceInputState };
  label: { text: string; shown: boolean };
  action: { shown: boolean; tabIndex: number; label: string; glyph: boolean };
  dnd: { shown: boolean; text: string };
  dndSeparator: boolean;
}

interface StatusLabelViewProps {
  store: DrawStore<StatusLabelDraw>;
  onOpenSettings?: () => void;
  onAction: () => void;
  onToggleVoice?: () => void;
}

export function StatusLabelView({
  store,
  onOpenSettings,
  onAction,
  onToggleVoice,
}: StatusLabelViewProps) {
  const { capture, voice, turn, separator, dot, label, action, dnd, dndSeparator } =
    useSyncExternalStore(store.subscribe, store.get);
  const glyphHidden = action.glyph ? {} : { hidden: true };
  return (
    <>
      {capture && (
        <button
          className="yui-status__capture"
          type="button"
          hidden={!capture.shown}
          aria-label={capture.label}
          onClick={onOpenSettings}
        >
          <svg
            className="yui-status__icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5" />
            <circle cx="12" cy="12" r="2.4" />
          </svg>
          <span className="yui-status__capture-dot" aria-hidden="true" />
        </button>
      )}
      <button
        className={clsx("yui-status__voice", voice.toggle && "is-toggle")}
        type="button"
        hidden={!voice.shown}
        tabIndex={voice.tabIndex}
        data-voice={voice.state}
        aria-label={voice.label}
        onClick={onToggleVoice}
      >
        <svg
          className="yui-status__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
        </svg>
      </button>
      <span className="yui-status__turn" hidden={!turn} aria-hidden="true">
        {/* biome-ignore lint/a11y/noSvgWithoutTitle: the turn mark is decorative and its span is hidden from the a11y tree */}
        <svg
          className="yui-status__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V16h-1A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5Z" />
        </svg>
      </span>
      <span className="yui-status__sep" hidden={!separator} aria-hidden="true" />
      <span
        className="yui-status__dot"
        hidden={!dot.shown}
        aria-hidden="true"
        data-tool={dot.tool}
        data-voice={dot.voice}
      />
      <span className="yui-status__label" hidden={!label.shown}>
        {label.text}
      </span>
      <button
        className="yui-status__action"
        type="button"
        hidden={!action.shown}
        tabIndex={action.tabIndex}
        onClick={onAction}
      >
        <span className="yui-status__action-label">{action.label}</span>
        <svg
          className="yui-status__action-glyph"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          {...glyphHidden}
        >
          <circle cx="8" cy="8" r="2.2" />
          <path d="M8 1.3v1.9M8 12.8v1.9M14.7 8h-1.9M3.2 8H1.3M12.74 3.26l-1.34 1.34M4.6 11.4l-1.34 1.34M12.74 12.74l-1.34-1.34M4.6 4.6L3.26 3.26" />
        </svg>
      </button>
      <span className="yui-status__sep" data-dnd="" hidden={!dndSeparator} aria-hidden="true" />
      <span className="yui-status__dnd" hidden={!dnd.shown}>
        <svg
          className="yui-status__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7Z" />
        </svg>
        <span className="yui-status__dnd-label">{dnd.text}</span>
      </span>
    </>
  );
}
