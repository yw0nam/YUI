/** An agent path's error line: what happened, the user's next step, and the line's own actions. */

import type { ReactNode } from "react";
import { Icon } from "../../../../../ui/glyph/icon/icon";
import "../../../../../ui/controls/check-line/check-line.css";

interface AgentErrorProps {
  id?: string;
  line: string;
  help?: string;
  children?: ReactNode;
}

export function AgentError({ id, line, help, children }: AgentErrorProps) {
  return (
    <div className="yui-check__err yui-check__fade" id={id} role="alert">
      <Icon name="warn" size={18} />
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
