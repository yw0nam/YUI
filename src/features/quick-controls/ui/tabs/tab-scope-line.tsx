/** The scope line beside the selected tab's title. */

import { scopeLineText } from "./tab-scope";
import { type Scope, useTabScope } from "./use-tab-scope";

interface TabScopeLineProps {
  scope: Scope;
}

export function TabScopeLine({ scope }: TabScopeLineProps) {
  const { name } = useTabScope();
  const text = scopeLineText(scope, name);
  return text ? (
    <p className="yui-tabpanel__scope" data-scope={scope}>
      {text}
    </p>
  ) : null;
}
