/** The status label as drawn: every active tell rests as an icon button and reveals its detail in place. */

import { clsx } from "clsx";
import { Fragment, useEffect, useRef, useSyncExternalStore } from "react";
import type { VoiceInputState } from "../../io/voice/stt-vad";
import { Glyph } from "../glyph/glyph";
import { ICON_ATTRS } from "../glyph/glyph-markup";
import { Icon } from "../glyph/icon/icon";
import type { IconName } from "../glyph/icon/icon-art";
import type { DrawStore } from "../react-root/draw-store";
import type { StatusDisclosureHandlers, StatusSegmentKey } from "./status-disclosure";

export type ToolMark = "running" | "done" | "failed";

export interface StatusSegmentAction {
  label: string;
  onClick: () => void;
  /** Small settings glyph beside Open mic settings on macOS. */
  glyph?: boolean;
  className?: string;
}

export interface StatusSegmentDraw {
  key: StatusSegmentKey;
  ariaLabel: string;
  detail: string;
  expanded: boolean;
  tabIndex: number;
  voiceState?: VoiceInputState;
  voiceToggle?: boolean;
  toolState?: ToolMark;
  /** Draws Rest's segment with the break's cup. */
  onBreak?: boolean;
  /** Own click action on the icon button (the voice toggle); absent means click reveals detail. */
  onIconClick?: () => void;
  action?: StatusSegmentAction;
}

export interface StatusLabelDraw {
  segments: StatusSegmentDraw[];
}

const ACTION_PATHS =
  '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.3v1.9M8 12.8v1.9M14.7 8h-1.9M3.2 8H1.3M12.74 3.26l-1.34 1.34M4.6 11.4l-1.34 1.34M12.74 12.74l-1.34-1.34M4.6 4.6L3.26 3.26"/>';

const SEGMENT_ICONS: Record<StatusSegmentKey, IconName> = {
  allCommands: "padlock",
  screen: "eye",
  capture: "capture",
  voice: "mic",
  tool: "term",
  rest: "rest",
  passthrough: "thru",
  failure: "warn",
  info: "conn",
};

function segmentIcon(seg: StatusSegmentDraw): IconName {
  if (seg.key === "rest" && seg.onBreak) return "break";
  if (seg.key === "voice" && seg.voiceState === "error") return "mic-off";
  return SEGMENT_ICONS[seg.key];
}

function buttonClassOf(seg: StatusSegmentDraw): string {
  switch (seg.key) {
    case "allCommands":
      return "yui-status__allow-all-btn";
    case "screen":
      return "yui-status__screen";
    case "capture":
      return "yui-status__capture";
    case "voice":
      return clsx("yui-status__voice", seg.voiceToggle && "is-toggle");
    case "tool":
      return "yui-status__tool";
    case "rest":
      return "yui-status__dnd";
    case "passthrough":
      return "yui-status__passthrough";
    case "failure":
      return "yui-status__failure";
    case "info":
      return "";
  }
}

interface StatusSegmentProps {
  seg: StatusSegmentDraw;
  disclosure: StatusDisclosureHandlers;
}

function StatusSegment({ seg, disclosure }: StatusSegmentProps) {
  const segRef = useRef<HTMLSpanElement | null>(null);
  const { key } = seg;

  useEffect(() => {
    const node = segRef.current;
    if (!node) return;
    const onEnter = () => disclosure.onPointerEnter(key);
    const onLeave = () => disclosure.onPointerLeave(key);
    const onFocusIn = () => disclosure.onFocusIn(key);
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget;
      if (next instanceof Node && node.contains(next)) return;
      disclosure.onFocusOut(key);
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
  }, [key, disclosure]);

  return (
    <span
      ref={segRef}
      className={clsx("yui-status__seg", seg.expanded && "is-open")}
      data-status-seg={seg.key}
    >
      <button
        className={clsx("yui-status__btn", buttonClassOf(seg))}
        data-status-btn={seg.key}
        type="button"
        tabIndex={seg.tabIndex}
        aria-label={seg.ariaLabel}
        title={seg.ariaLabel}
        aria-expanded={seg.expanded}
        data-voice={seg.voiceState}
        onClick={seg.onIconClick ?? (() => disclosure.onReveal(seg.key))}
      >
        <Icon name={segmentIcon(seg)} size={18} />
        {seg.key === "capture" && <span className="yui-status__capture-dot" aria-hidden="true" />}
        {seg.key === "voice" && (
          <span className="yui-status__dot" data-voice={seg.voiceState} aria-hidden="true" />
        )}
        {seg.key === "tool" && (
          <span className="yui-status__dot" data-tool={seg.toolState} aria-hidden="true" />
        )}
      </button>
      {seg.expanded && (
        <span className="yui-status__detail">
          <span className="yui-status__label">{seg.detail}</span>
          {seg.action && (
            <button
              className={clsx("yui-status__action", seg.action.className)}
              type="button"
              tabIndex={seg.tabIndex}
              // A double-click's second click may land on the next state's action, drawn in the same place.
              onClick={(e) => {
                if (e.detail <= 1) seg.action?.onClick();
              }}
            >
              <span className="yui-status__action-label">{seg.action.label}</span>
              {seg.action.glyph && (
                <Glyph
                  attrs={{
                    className: "yui-status__action-glyph",
                    ...ICON_ATTRS,
                    viewBox: "0 0 16 16",
                  }}
                  paths={ACTION_PATHS}
                />
              )}
            </button>
          )}
        </span>
      )}
    </span>
  );
}

interface StatusLabelViewProps {
  store: DrawStore<StatusLabelDraw>;
  disclosure: StatusDisclosureHandlers;
}

export function StatusLabelView({ store, disclosure }: StatusLabelViewProps) {
  const { segments } = useSyncExternalStore(store.subscribe, store.get);

  return (
    <>
      {segments.map((seg, idx) => {
        const showSep = idx > 0 && (seg.expanded || segments[idx - 1]?.expanded);
        return (
          <Fragment key={seg.key}>
            {showSep && <span className="yui-status__sep" aria-hidden="true" />}
            <StatusSegment seg={seg} disclosure={disclosure} />
          </Fragment>
        );
      })}
    </>
  );
}
