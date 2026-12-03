/** Renders the shared delegation rows, keeping their open summaries across a re-render. */

import { useState } from "react";
import type { DelegationItem } from "../../../../io/chat/push/push-frames";
import { DelegationRows } from "../../../chips/delegation-rows-view";

interface DelegatedRowsProps {
  items: DelegationItem[];
}

export function DelegatedRows({ items }: DelegatedRowsProps) {
  const [open] = useState(() => new Set<string>());
  const [, bump] = useState(0);
  return (
    <div className="yui-session__deleg-rows">
      <DelegationRows
        items={items}
        now={Date.now()}
        open={open}
        onToggle={() => bump((n) => n + 1)}
      />
    </div>
  );
}
