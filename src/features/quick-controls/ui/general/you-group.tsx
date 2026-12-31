/** The user: what the characters call them, and whether YUI starts with the computer. */

import type { ReactNode } from "react";
import { t } from "../../../../ui/i18n";
import { TabGroup } from "../tabs/tab-group";
import { UserNameRow, type UserNameRowProps } from "./user-name/user-name-row";

interface YouGroupProps extends UserNameRowProps {
  /** Optional Start at login row, in the desktop app. */
  startAtLoginRow?: () => ReactNode;
}

export function YouGroup({ store, getPersona, startAtLoginRow }: YouGroupProps) {
  return (
    <TabGroup scope="all" title={t("settings.group_you")}>
      <div className="yui-group">
        <UserNameRow store={store} getPersona={getPersona} />
        {startAtLoginRow?.()}
      </div>
    </TabGroup>
  );
}
