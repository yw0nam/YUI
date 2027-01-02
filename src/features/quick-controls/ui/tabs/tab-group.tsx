/** One group in a tab: its heading, its own scope when it differs from the tab's, then its rows. */

import type { ReactNode } from "react";
import { Toggletip } from "../../../../ui/controls/toggletip/toggletip";
import { t } from "../../../../ui/i18n";
import { scopeLineText } from "./tab-scope";
import { type Scope, useTabScope } from "./use-tab-scope";

interface TabGroupProps {
  scope: Scope;
  title?: string;
  /** What the names and values cannot say, behind the "?" beside the heading. */
  help?: ReactNode;
  children?: ReactNode;
}

export function TabGroup({ scope, title, help, children }: TabGroupProps) {
  const { tabScope, name } = useTabScope();
  const own = scope !== tabScope ? scopeLineText(scope, name) : null;
  return (
    <div className="yui-tabgroup" data-scope={scope}>
      {title !== undefined || own !== null ? (
        <div className="yui-tabgroup__head">
          {title !== undefined ? <h2 className="yui-tabgroup__title">{title}</h2> : null}
          {title !== undefined && help ? (
            <Toggletip label={t("settings.about", { title })}>{help}</Toggletip>
          ) : null}
          {own !== null ? <span className="yui-tabgroup__scope">{own}</span> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
