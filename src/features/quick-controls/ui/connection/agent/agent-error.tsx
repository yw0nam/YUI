/** An agent path's error line: what happened, the user's next step, and the line's own actions. */

import type { ReactNode } from "react";
import { WARN_GLYPH } from "../../glyphs";
import "../../../../../ui/controls/check-line/check-line.css";

export function AgentError({
  line,
  help,
  children,
}: {
  line: string;
  help?: string;
  children?: ReactNode;
}) {
  return (
    <div className="yui-check__err yui-check__fade" role="alert">
      {WARN_GLYPH}
      <div>
        <span className="yui-check__err-text">{line}</span>
        {help ? (
          <>
            {" "}
            <span className="yui-check__err-help">{help}</span>
          </>
        ) : null}
        {children}
      </div>
    </div>
  );
}
