/** A signal group as one line: its delivery dot, its source, its label and how many more it stands for. */
import "./source-line.css";
import type { SourceLine as SourceLineData } from "../../io/bridge/message/message-bridge";
import { t } from "../i18n";

interface SourceLineProps {
  delivery: SourceLineData["delivery"];
  source: string;
  text: string;
  /** How many more the line stands for. */
  more?: number;
}

export function SourceLine({ delivery, source, text, more }: SourceLineProps) {
  return (
    <span className={`yui-signal-line yui-signal-line--${delivery}`}>
      <span className="yui-signal-line__dot" aria-hidden="true" />
      <span className="yui-signal-line__class">{t(`signals.delivery_${delivery}`)}</span>
      <b className="yui-signal-line__src">{source}</b>
      <span className="yui-signal-line__text">{text}</span>
      {more ? <span className="yui-signal-line__more">+{more}</span> : null}
    </span>
  );
}
