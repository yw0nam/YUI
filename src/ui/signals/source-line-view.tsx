/** A signal group as one line: its delivery dot, its source and its label. */
import "./source-line.css";
import type { SourceLine as SourceLineData } from "../../io/bridge/message/message-bridge";
import { t } from "../i18n";

interface SourceLineProps {
  delivery: SourceLineData["delivery"];
  source: string;
  text: string;
}

export function SourceLine({ delivery, source, text }: SourceLineProps) {
  return (
    <span className={`yui-signal-line yui-signal-line--${delivery}`}>
      <span className="yui-signal-line__dot" aria-hidden="true" />
      <span className="yui-signal-line__class">{t(`signals.delivery_${delivery}`)}</span>
      <b className="yui-signal-line__src">{source}</b>
      <span className="yui-signal-line__text">{text}</span>
    </span>
  );
}
