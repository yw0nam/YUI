/** The bubble's quote slot as drawn: a user quote, signal source lines, or a trigger line. */
import { useSyncExternalStore } from "react";
import type {
  SourceLine as SourceLineData,
  UserQuote,
} from "../../io/bridge/message/message-bridge";
import { Glyph } from "../glyph/glyph";
import { t } from "../i18n";
import type { DrawStore } from "../react-root/draw-store";
import { SourceLine } from "../signals/source-line-view";

export type QuoteSlotDraw =
  | { kind: "empty" }
  | { kind: "user"; quote: UserQuote; lead: string; text: string }
  | { kind: "sources"; lines: readonly SourceLineData[]; more: number }
  | { kind: "trigger"; text: string };

const MIC_ATTRS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: "2",
  strokeLinecap: "round",
  "aria-hidden": "true",
} as const;
const MIC_PATHS =
  '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>';

interface QuoteSlotViewProps {
  store: DrawStore<QuoteSlotDraw>;
}

export function QuoteSlotView({ store }: QuoteSlotViewProps) {
  const draw = useSyncExternalStore(store.subscribe, store.get);
  switch (draw.kind) {
    case "user":
      return (
        <>
          <span className="yui-bubble__quote-who">
            {draw.quote.via === "voice" && <Glyph attrs={MIC_ATTRS} paths={MIC_PATHS} />}
            {draw.lead}
          </span>
          <span className="yui-bubble__quote-skill" hidden={!draw.quote.skill}>
            {draw.quote.skill ? `/${draw.quote.skill}` : ""}
          </span>
          <span className="yui-bubble__quote-text">{draw.text}</span>
          <span className="yui-bubble__quote-threads">
            {(draw.quote.threads ?? []).map((title, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: a Thread title is not unique
                key={`${title}:${i}`}
                className="yui-bubble__quote-thread"
              >
                {t("bubble.quote_thread", { title })}
              </span>
            ))}
          </span>
        </>
      );
    case "sources":
      return (
        <>
          {draw.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line has no id on the wire
            <SourceLine key={`${i}:${line.source}:${line.text}`} {...line} />
          ))}
          {draw.more > 0 && (
            <span className="yui-bubble__sources-more">
              {t("bubble.sources_more", { n: draw.more })}
            </span>
          )}
        </>
      );
    case "trigger":
      return (
        <span className="yui-signal-line">
          <span className="yui-signal-line__text">{draw.text}</span>
        </span>
      );
    default:
      return null;
  }
}
