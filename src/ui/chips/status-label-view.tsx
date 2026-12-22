/** The status label as drawn: every active tell rests as an icon button and reveals its detail in place. */

import { clsx } from "clsx";
import { Fragment, useEffect, useRef, useSyncExternalStore } from "react";
import type { VoiceInputState } from "../../io/voice/stt-vad";
import { Glyph } from "../glyph/glyph";
import { ICON_ATTRS, PADLOCK_PATHS, WARN_PATHS } from "../glyph/glyph-markup";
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

const SCREEN_PATHS =
  '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.6"/>';
const CAPTURE_PATHS =
  '<path d="M4 8.5V6a2 2 0 0 1 2-2h2.5M15.5 4H18a2 2 0 0 1 2 2v2.5M20 15.5V18a2 2 0 0 1-2 2h-2.5M8.5 20H6a2 2 0 0 1-2-2v-2.5"/><circle cx="12" cy="12" r="2.4"/>';
const VOICE_PATHS =
  '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4"/>';
const TOOL_PATHS = '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>';
const DND_PATHS = '<path d="M19.5 14.2A7.8 7.8 0 0 1 9.8 4.5a7.8 7.8 0 1 0 9.7 9.7Z"/>';
const BREAK_PATHS =
  '<path d="M5 9.5h11v5a4.5 4.5 0 0 1-4.5 4.5h-2A4.5 4.5 0 0 1 5 14.5z"/><path d="M16 11h1.5a2.2 2.2 0 0 1 0 4.4H16"/><path d="M8.5 6.5c0-1 .8-1 .8-2M12 6.5c0-1 .8-1 .8-2"/>';
const PASSTHROUGH_PATHS =
  '<path d="m5.5 4.5 5 14 2.2-5 5-2.2-12.2-6.8Z"/><path d="M14.5 14.5 19 19" stroke-dasharray="2.2 2.2"/>';
const ACTION_PATHS =
  '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.3v1.9M8 12.8v1.9M14.7 8h-1.9M3.2 8H1.3M12.74 3.26l-1.34 1.34M4.6 11.4l-1.34 1.34M12.74 12.74l-1.34-1.34M4.6 4.6L3.26 3.26"/>';

const SEGMENT_PATHS: Record<StatusSegmentKey, string> = {
  allCommands: PADLOCK_PATHS,
  screen: SCREEN_PATHS,
  capture: CAPTURE_PATHS,
  voice: VOICE_PATHS,
  tool: TOOL_PATHS,
  rest: DND_PATHS,
  passthrough: PASSTHROUGH_PATHS,
  failure: WARN_PATHS,
  info: WARN_PATHS,
};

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
        <Glyph
          attrs={{ className: "yui-status__icon", ...ICON_ATTRS }}
          paths={seg.onBreak ? BREAK_PATHS : SEGMENT_PATHS[seg.key]}
        />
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
