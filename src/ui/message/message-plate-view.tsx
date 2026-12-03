/** The message plate as drawn: the preset's face, its name, the state dot and text, and the dock button. */

import { useSyncExternalStore } from "react";
import type { PresetEntry } from "../../settings/preset/active-preset";
import { Glyph } from "../glyph/glyph";
import { type Locale, t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { avatarEl } from "../unified/avatar";
import { usePrepended } from "../use-prepended/use-prepended";

type PlateState = "idle" | "responding" | "waiting" | "thinking";
export type PlateConnection = "up" | "reconnecting" | "failed";

export interface MessagePlateDraw {
  name: string;
  /** Null until the preset's face is set; the slot stays empty and takes no room. */
  face: PresetEntry | null;
  state: PlateState;
  conn: PlateConnection;
  /** Changes on a locale switch, so the labels render again. */
  locale: Locale;
}

const DOCK_PATHS = '<path d="M4 14h6v6M10 14l-6 6M20 10h-6V4M14 10l6-6"/>';
const DOCK_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "2",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": "true",
} as const;

/** The sentence the plate shows for the turn state, unless the connection outranks it. */
function stateTextOf(state: PlateState, conn: PlateConnection): string {
  if (conn === "failed") return t("plate.key_rejected");
  if (conn === "reconnecting") return t("plate.reconnecting");
  if (state === "thinking") return t("plate.thinking");
  if (state === "waiting") return t("plate.waiting");
  if (state === "responding") return t("plate.responding");
  return "";
}

interface FaceProps {
  entry: PresetEntry;
}

function Face({ entry }: FaceProps) {
  const { host } = usePrepended<HTMLSpanElement>(
    () => avatarEl(entry, 20),
    [entry.id, entry.thumbnail, entry.crop?.x, entry.crop?.y, entry.crop?.size],
  );
  return <span ref={host} className="yui-plate__face" aria-hidden="true" />;
}

interface MessagePlateViewProps {
  store: DrawStore<MessagePlateDraw>;
  /** Docks the surfaces back into the character window; without it the button is absent. */
  onDock?: () => void;
}

export function MessagePlateView({ store, onDock }: MessagePlateViewProps) {
  const { name, face, state, conn } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      {face ? <Face entry={face} /> : <span className="yui-plate__face" aria-hidden="true" />}
      <span className="yui-plate__name">{name}</span>
      <span className="yui-plate__dot" aria-hidden="true" />
      <span className="yui-plate__state">{stateTextOf(state, conn)}</span>
      {onDock && (
        <button
          className="yui-plate__dock"
          type="button"
          aria-label={t("aria.dock_message")}
          title={t("aria.dock_message")}
          onClick={() => onDock()}
        >
          <Glyph attrs={DOCK_ATTRS} paths={DOCK_PATHS} />
        </button>
      )}
    </>
  );
}
