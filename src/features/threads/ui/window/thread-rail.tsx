/**
 * The Threads window's rail, the list pane folded to 56px: the Waiting / All segment as a mark over
 * each count, the kind select behind a funnel mark, and one source mark per row of the same list
 * view, an accent dot while it waits.
 */

import "./thread-rail.css";
import { useRef } from "react";
import type { Thread } from "../../../../contract";
import { isWaiting } from "../../../../io/threads/threads-waiting";
import { Segment } from "../../../../ui/controls/segment";
import { Select } from "../../../../ui/controls/select";
import { Tip } from "../../../../ui/controls/tooltip";
import { Glyph } from "../../../../ui/glyph/glyph";
import { GLYPH_ATTRS } from "../../../../ui/glyph/glyph-markup";
import { Icon } from "../../../../ui/glyph/icon/icon";
import { t } from "../../../../ui/i18n";
import { threadSource } from "../thread-source";
import { kindSelect, type ThreadNavProps } from "./thread-list-view";
import { stateText } from "./thread-meta";
import { useKeepRowFocus } from "./use-keep-row-focus";

const FUNNEL_PATHS = '<path d="M4 5h16l-6 7.5V18l-4 2v-7.5z"/>';

function Item({
  thread,
  selected,
  onSelect,
}: {
  thread: Thread;
  selected: boolean;
  onSelect(id: string): void;
}) {
  const name = `${thread.title} · ${stateText(thread)}`;
  return (
    <Tip text={name}>
      <button
        type="button"
        className="yui-threads-rail__item"
        data-id={thread.id}
        aria-current={String(selected) as "true" | "false"}
        aria-label={name}
        onClick={() => onSelect(thread.id)}
      >
        <span aria-hidden="true">{threadSource(thread.source).mark}</span>
        {isWaiting(thread) && <span className="yui-threads-rail__dot" aria-hidden="true" />}
      </button>
    </Tip>
  );
}

export function ThreadRail({ view, filter, selected, onSelect, onFilter }: ThreadNavProps) {
  const list = useRef<HTMLDivElement>(null);
  const keepFocus = useKeepRowFocus(list);
  const tab = (value: "waiting" | "all", icon: "ask" | "threads", n: number) => {
    const name = t(value === "waiting" ? "threads.waiting_count" : "threads.all_count", { n });
    return {
      value,
      label: (
        <>
          <Icon name={icon} size={18} />
          <span className={`yui-threads-rail__count${value === "waiting" ? " is-waiting" : ""}`}>
            {n}
          </span>
        </>
      ),
      ariaLabel: name,
      tip: name,
    };
  };
  return (
    <nav className="yui-threads-rail" aria-label={t("threads.rail_aria")}>
      <div className="yui-threads-rail__top">
        <Segment
          className="yui-threads-rail__tabs"
          label={t("threads.filter")}
          options={[
            tab("waiting", "ask", view.counts.waiting),
            tab("all", "threads", view.counts.all),
          ]}
          value={filter.tab}
          onValueChange={(next) => onFilter({ ...filter, tab: next })}
        />
        {view.kinds.length > 1 && (
          <Select
            className={`yui-threads-rail__kind${view.kind === null ? "" : " is-active"}`}
            {...kindSelect({ view, filter, onFilter })}
            tip={t("threads.kind")}
            valueLabel={(kind) => (
              <span className="yui-threads-rail__kind-mark" aria-hidden="true">
                {kind === "" ? (
                  <Glyph attrs={GLYPH_ATTRS} paths={FUNNEL_PATHS} />
                ) : (
                  threadSource(kind).mark
                )}
              </span>
            )}
          />
        )}
      </div>
      <div ref={list} className="yui-threads-rail__list" {...keepFocus}>
        {view.rows.length === 0 ? (
          <p className="yui-threads-rail__empty">{t("threads.rail_empty")}</p>
        ) : (
          view.rows.map((th) => (
            <Item key={th.id} thread={th} selected={th.id === selected} onSelect={onSelect} />
          ))
        )}
      </div>
    </nav>
  );
}
