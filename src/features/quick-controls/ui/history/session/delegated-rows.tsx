/** Renders the shared delegation rows, keeping their open summaries across a re-render. */

import { useState } from "react";
import type { DelegationItem } from "../../../../../io/chat/websocket/websocket-frames";
import { DelegationRows } from "../../../../../ui/chips/delegation-rows-view";

interface DelegatedRowsProps {
  items: DelegationItem[];
}

export function DelegatedRows({ items }: DelegatedRowsProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  return (
    <div className="yui-session__deleg-rows">
      <DelegationRows
        items={items}
        now={Date.now()}
        open={open}
        onToggle={(id) =>
          setOpen((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })
        }
      />
    </div>
  );
}
