/** The status label as drawn: the screen-watch, capture, voice, tool, Rest and turn-notice tells in one pill. */

import { clsx } from "clsx";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { VoiceInputState } from "../../io/voice/stt-vad";
import type { SettingsPage } from "../../settings/panels/settings-pages";
import { Glyph } from "../glyph/glyph";
import { ICON_ATTRS } from "../glyph/glyph-markup";
import type { DrawStore } from "../react-root/draw-store";
import type { AllCommandsCueHandlers } from "./all-commands-cue";

export type ToolMark = "running" | "done" | "failed";

export interface StatusLabelDraw {
  /** Null when the label carries no Allow all commands segment. */
  allCommands: {
    shown: boolean;
    compact: boolean;
    expanded: boolean;
    label: string;
    offLabel: string;
    ariaLabel: string;
    tabIndex: number;
  } | null;
  allCommandsSeparator: boolean;
  /** Null when the label carries no screen-watch segment. */
  screen: { shown: boolean; label?: string } | null;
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
  label: { text: string; shown: boolean; kind?: "voice" | "tool" | "notice" };
  action: { shown: boolean; tabIndex: number; label: string; glyph: boolean };
  dnd: { shown: boolean; text: string; collapsed: boolean };
  dndSeparator: boolean;
  passthrough: { shown: boolean; text: string };
  passthroughSeparator: boolean;
}

const SCREEN_PATHS =
  '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/>';
const CAPTURE_PATHS =
  '<path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5"/><circle cx="12" cy="12" r="2.4"/>';
const VOICE_PATHS =
  '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>';
const TURN_PATHS =
  '<path d="M5.5 5h13A1.5 1.5 0 0 1 20 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V16h-1A1.5 1.5 0 0 1 4 14.5v-8A1.5 1.5 0 0 1 5.5 5Z"/>';
const ACTION_PATHS =
  '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.3v1.9M8 12.8v1.9M14.7 8h-1.9M3.2 8H1.3M12.74 3.26l-1.34 1.34M4.6 11.4l-1.34 1.34M12.74 12.74l-1.34-1.34M4.6 4.6L3.26 3.26"/>';
const DND_PATHS = '<path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7Z"/>';
const PASSTHROUGH_PATHS =
  '<path d="m5.5 4.5 5 14 2.2-5 5-2.2-12.2-6.8Z"/><path d="M14.5 14.5 19 19" stroke-dasharray="2.2 2.2"/>';
const ALLOW_ALL_PATHS =
  '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>';

interface StatusLabelViewProps {
  store: DrawStore<StatusLabelDraw>;
  onOpenSettings?: (page?: SettingsPage) => void;
  onAction: () => void;
  onToggleVoice?: () => void;
  allCommandsActions?: AllCommandsCueHandlers;
}

export function StatusLabelView({
  store,
  onOpenSettings,
  onAction,
  onToggleVoice,
  allCommandsActions,
}: StatusLabelViewProps) {
  const {
    allCommands,
    allCommandsSeparator,
    screen,
    capture,
    voice,
    turn,
    separator,
    dot,
    label,
    action,
    dnd,
    dndSeparator,
    passthrough,
    passthroughSeparator,
  } = useSyncExternalStore(store.subscribe, store.get);
  const allowAllRef = useRef<HTMLSpanElement | null>(null);
  const allowAllInteractive = Boolean(allCommands?.shown && !allCommands.compact);

  useEffect(() => {
    const node = allowAllRef.current;
    if (!node || !allowAllInteractive || !allCommandsActions) return;
    const onEnter = () => allCommandsActions.onPointerEnter();
    const onLeave = () => allCommandsActions.onPointerLeave();
    const onFocusIn = () => allCommandsActions.onFocus();
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget;
      if (next instanceof Node && node.contains(next)) return;
      allCommandsActions.onBlur();
    };
    node.addEventListener("pointerenter", onEnter);
    node.addEventListener("pointerleave", onLeave);
    node.addEventListener("focusin", onFocusIn);
    node.addEventListener("focusout", onFocusOut);
    return () => {
      node.removeEventListener("pointerenter", onEnter);
      node.removeEventListener("pointerleave", onLeave);
      node.removeEventListener("focusin", onFocusIn);
      node.removeEventListener("focusout", onFocusOut);
    };
  }, [allowAllInteractive, allCommandsActions]);

  return (
    <>
      {allCommands?.shown && (
        <>
          <span ref={allowAllRef} className="yui-status__allow-all" data-status-seg="allCommands">
            <button
              className="yui-status__allow-all-btn"
              data-status-btn="allCommands"
              type="button"
              tabIndex={allCommands.tabIndex}
              aria-label={allCommands.compact ? allCommands.ariaLabel : allCommands.label}
              aria-expanded={allCommands.compact ? undefined : allCommands.expanded}
              title={allCommands.compact ? allCommands.ariaLabel : undefined}
              onClick={
                allCommands.compact ? allCommandsActions?.onTurnOff : allCommandsActions?.onReveal
              }
            >
              <Glyph
                attrs={{ className: "yui-status__icon", ...ICON_ATTRS }}
                paths={ALLOW_ALL_PATHS}
              />
            </button>
            {!allCommands.compact && allCommands.expanded && (
              <span className="yui-status__allow-all-detail">
                <span className="yui-status__allow-all-label">{allCommands.label}</span>
                <span className="yui-status__sep" aria-hidden="true" />
                <button
                  className="yui-status__action yui-status__allow-all-off"
                  type="button"
                  tabIndex={allCommands.tabIndex}
                  onClick={allCommandsActions?.onTurnOff}
                >
                  {allCommands.offLabel}
                </button>
              </span>
            )}
          </span>
          <span
            className="yui-status__sep"
            data-allow-all=""
            hidden={!allCommandsSeparator}
            aria-hidden="true"
          />
        </>
      )}
      {screen && (
        <button
          className="yui-status__screen"
          type="button"
          hidden={!screen.shown}
          aria-label={screen.label}
          onClick={() => onOpenSettings?.("react")}
        >
          <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={SCREEN_PATHS} />
        </button>
      )}
      {capture && (
        <button
          className="yui-status__capture"
          type="button"
          hidden={!capture.shown}
          aria-label={capture.label}
          onClick={() => onOpenSettings?.()}
        >
          <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={CAPTURE_PATHS} />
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
        onClick={() => onToggleVoice?.()}
      >
        <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={VOICE_PATHS} />
      </button>
      <span className="yui-status__turn" hidden={!turn} aria-hidden="true">
        <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={TURN_PATHS} />
      </span>
      <span
        className="yui-status__sep"
        data-voice-sep={voice.shown && label.kind === "voice" ? "" : undefined}
        hidden={!separator}
        aria-hidden="true"
      />
      <span
        className="yui-status__dot"
        hidden={!dot.shown}
        aria-hidden="true"
        data-tool={dot.tool}
        data-voice={dot.voice}
      />
      <span className="yui-status__label" data-kind={label.kind} hidden={!label.shown}>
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
        <Glyph
          attrs={{
            className: "yui-status__action-glyph",
            ...ICON_ATTRS,
            viewBox: "0 0 16 16",
            hidden: !action.glyph,
          }}
          paths={ACTION_PATHS}
        />
      </button>
      <span className="yui-status__sep" data-dnd="" hidden={!dndSeparator} aria-hidden="true" />
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-label is set only with role="img" while Rest is collapsed */}
      <span
        className="yui-status__dnd"
        hidden={!dnd.shown}
        role={dnd.collapsed ? "img" : undefined}
        aria-label={dnd.collapsed ? dnd.text : undefined}
      >
        <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={DND_PATHS} />
        <span className="yui-status__dnd-label">{dnd.text}</span>
      </span>
      <span
        className="yui-status__sep"
        data-passthrough=""
        hidden={!passthroughSeparator}
        aria-hidden="true"
      />
      <span className="yui-status__passthrough" hidden={!passthrough.shown}>
        <Glyph attrs={{ className: "yui-status__icon", ...ICON_ATTRS }} paths={PASSTHROUGH_PATHS} />
        <span className="yui-status__passthrough-label">{passthrough.text}</span>
      </span>
    </>
  );
}
