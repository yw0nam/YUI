/** The status label as drawn: every active tell rests as an icon button and reveals its detail in place. */

import { clsx } from "clsx";
import { Fragment, useEffect, useRef, useSyncExternalStore } from "react";
import type { VoiceInputState } from "../../io/voice/stt-vad";
import { Button } from "../controls/button/button";
import { Icon } from "../glyph/icon/icon";
import type { IconName } from "../glyph/icon/icon-art";
import type { DrawStore } from "../react-root/draw-store";
import type { NoticingTell } from "./noticing-tell";
import type { StatusDisclosureHandlers, StatusSegmentKey } from "./status-disclosure";

export type ToolMark = "running" | "done" | "failed";

export interface StatusSegmentAction {
  label: string;
  onClick: (keyboard?: boolean) => void;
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
  /** Which notebook the noticing segment draws. */
  look?: NoticingTell["look"];
  /** The menu the icon button opens; absent on a segment with none. */
  menuOpen?: boolean;
  /** Own click action on the icon button (the voice toggle, the notebook's menu); absent means click reveals detail. */
  onIconClick?: (button: HTMLElement) => void;
  /** Shows the steady capture accent dot while capture is actively on. */
  captureDot?: boolean;
  /** Silences live-region announcements for this segment (the quiet noticing picture cue). */
  liveOff?: boolean;
  actions?: StatusSegmentAction[];
}

export interface StatusLabelDraw {
  segments: StatusSegmentDraw[];
}

const NOTEBOOKS: Record<NoticingTell["look"], IconName> = {
  on: "note",
  pic: "note-pic",
  paused: "note-paused",
  trouble: "note-fail",
};

const SEGMENT_ICONS: Record<StatusSegmentKey, IconName> = {
  noticing: "note",
  allCommands: "padlock",
  screen: "eye",
  capture: "capture",
  voice: "mic",
  tool: "term",
  voiceOff: "voice-off",
  rest: "rest",
  passthrough: "thru",
  failure: "warn",
  info: "conn",
};

function segmentIcon(seg: StatusSegmentDraw): IconName {
  if (seg.look) return NOTEBOOKS[seg.look];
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
    case "noticing":
    case "voiceOff":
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
      className={clsx("yui-status__seg", (seg.expanded || seg.menuOpen) && "is-open")}
      data-status-seg={seg.key}
      aria-live={seg.liveOff ? "off" : undefined}
    >
      <button
        className={clsx("yui-status__btn", buttonClassOf(seg))}
        data-status-btn={seg.key}
        type="button"
        tabIndex={seg.tabIndex}
        aria-label={seg.ariaLabel}
        title={seg.ariaLabel}
        aria-haspopup={seg.menuOpen === undefined ? undefined : "menu"}
        aria-expanded={seg.menuOpen ?? seg.expanded}
        data-voice={seg.voiceState}
        onClick={(e) =>
          seg.onIconClick ? seg.onIconClick(e.currentTarget) : disclosure.onReveal(seg.key)
        }
      >
        <Icon name={segmentIcon(seg)} size={18} />
        {seg.key === "capture" && seg.captureDot && (
          <span className="yui-status__capture-dot" aria-hidden="true" />
        )}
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
          {seg.actions?.map((action) => (
            <Button
              key={action.label}
              variant="link"
              className={clsx("yui-status__action", action.className)}
              tabIndex={seg.tabIndex}
              // A double-click's second click may land on the next state's action, drawn in the same place.
              onClick={(e) => {
                if (e.detail <= 1) action.onClick(e.detail === 0);
              }}
            >
              <span className="yui-status__action-label">{action.label}</span>
            </Button>
          ))}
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
