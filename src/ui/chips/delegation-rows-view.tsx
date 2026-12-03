/** The delegation list's rows: dot, title and time, with an optional summary disclosure under a finished row. */

import { clsx } from "clsx";
import { Fragment } from "react";
import type { DelegationItem } from "../../io/chat/push/push-frames";
import { t } from "../i18n";
import { HIST_CHEVRON_SVG } from "../quick-controls/constants";
import { formatDelegationDuration, formatDelegationTime, sortDelegations } from "./delegation-rows";

interface DelegationRowsProps {
  items: DelegationItem[];
  now: number;
  /** The ids whose summary is open; with `onToggle`, a finished row carries a disclosure. */
  open?: Set<string>;
  onToggle?(): void;
}

export function DelegationRows({ items, now, open, onToggle }: DelegationRowsProps) {
  return (
    <>
      {sortDelegations(items).map((item, n) => {
        const openable =
          open !== undefined &&
          onToggle !== undefined &&
          item.state === "done" &&
          typeof item.summary === "string" &&
          item.summary !== "";
        const expanded = openable && open.has(item.id);
        return (
          <Fragment key={item.id}>
            {openable ? (
              <button
                type="button"
                className={clsx(
                  "yui-deleg__item",
                  "yui-deleg__item--toggle",
                  expanded && "is-open",
                )}
                data-id={item.id}
                data-state={item.state}
                data-status={item.status}
                id={`yui-deleg-row-${n}`}
                aria-expanded={expanded}
                aria-controls={`yui-deleg-sum-${n}`}
                onClick={() => {
                  if (open.has(item.id)) open.delete(item.id);
                  else open.add(item.id);
                  onToggle();
                }}
              >
                <RowParts item={item} now={now} />
                <span
                  className="yui-deleg__item-chev"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: a constant glyph shared with other surfaces
                  dangerouslySetInnerHTML={{ __html: HIST_CHEVRON_SVG }}
                />
              </button>
            ) : (
              <div
                className="yui-deleg__item"
                data-id={item.id}
                data-state={item.state}
                data-status={item.status}
              >
                <RowParts item={item} now={now} />
              </div>
            )}
            {expanded && (
              // biome-ignore lint/a11y/useSemanticElements: the panel a summary disclosure opens
              <div
                className="yui-deleg__summary"
                id={`yui-deleg-sum-${n}`}
                role="region"
                aria-labelledby={`yui-deleg-row-${n}`}
              >
                <p className="yui-deleg__summary-text">{item.summary ?? ""}</p>
                {item.ended_at !== undefined && (
                  <p className="yui-deleg__summary-meta">
                    {t("deleg.took", {
                      time: formatDelegationDuration(item.ended_at - item.started_at),
                    })}
                  </p>
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </>
  );
}

interface RowPartsProps {
  item: DelegationItem;
  now: number;
}

function RowParts({ item, now }: RowPartsProps) {
  return (
    <>
      <span className="yui-deleg__item-dot" aria-hidden="true" />
      <span className="yui-deleg__item-title">{item.title}</span>
      <span className="yui-deleg__item-time">{formatDelegationTime(item, now)}</span>
    </>
  );
}
