/** One group in a tab: its heading, its own scope when it differs from the tab's, then its rows. */

import type { ReactNode } from "react";
import { type Scope, scopeLineText, useTabScope } from "./tab-scope";

interface TabGroupProps {
  scope: Scope;
  title?: string;
  children?: ReactNode;
}

export function TabGroup({ scope, title, children }: TabGroupProps) {
  const { tabScope, name } = useTabScope();
  const own = scope !== tabScope ? scopeLineText(scope, name) : null;
  return (
    <div className="yui-tabgroup" data-scope={scope}>
      {title !== undefined || own !== null ? (
        <div className="yui-tabgroup__head">
          {title !== undefined ? <h2 className="yui-tabgroup__title">{title}</h2> : null}
          {own !== null ? <span className="yui-tabgroup__scope">{own}</span> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
