/** One relations row: the heart icon, the target's name and sub line, and a slider that previews on drag and commits on release. */

import { clsx } from "clsx";
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import type { Attitude, RelationPreview } from "../../../../../contract/types";
import type { Logger } from "../../../../../logger";
import {
  attitudeOf,
  MAX,
  type RelationRecord,
  SET_BY_USER,
} from "../../../../../settings/relations/relations-store";
import { Slider } from "../../../../../ui/controls/slider";
import { t } from "../../../../../ui/i18n";
import { heartsEl, setHearts } from "../../../../../ui/relation-icon/hearts";
import type { RelationsPort } from "./relations-port";

/** `Nmin` under an hour, `Nh` under a day, else `Nd`. */
function ageText(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 60) return `${mins}min`;
  return mins < 1440 ? `${Math.round(mins / 60)}h` : `${Math.round(mins / 1440)}d`;
}

/** `+9`, `−6` with a true minus, `0`. */
const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0");

/** The attitude word, then the last reason and its age; no record reads `fallback`. */
function subText(attitude: Attitude, record: RelationRecord | undefined, fallback: string): string {
  if (!record) return fallback;
  const last = record.log[0];
  const why = last?.why === SET_BY_USER ? t("relations.set_by_you") : (last?.why ?? "");
  const age = ageText(Date.now() - (last?.at ?? record.updated_at));
  return [t(`relation.attitude.${attitude}`), why, age].filter(Boolean).join(" · ");
}

export function RelationRow({
  target,
  name,
  selfName,
  record,
  firstUnrated,
  store,
  preview,
  log,
}: {
  target: string;
  name: string;
  selfName: string;
  record: RelationRecord | undefined;
  firstUnrated: boolean;
  store: RelationsPort["store"];
  preview: RelationsPort["preview"];
  log: Logger;
}) {
  // The slider's value while it is held; null at rest, when the stored record shows.
  const [draft, setDraft] = useState<number | null>(null);
  const lastSent = useRef<RelationPreview["from"] | null>(null);
  const label = useRef<HTMLSpanElement>(null);
  const icon = useRef<HTMLElement>(null);

  const value = draft ?? record?.value ?? 0;
  const attitude = attitudeOf(value);
  const rated = draft !== null || !!record;

  function storedAttitude(): RelationPreview["from"] {
    const current = store.current()[target];
    return current ? attitudeOf(current.value) : "none";
  }

  function hold(next: number): void {
    setDraft(next);
    if (target !== "user") return;
    const from = lastSent.current ?? storedAttitude();
    const to = attitudeOf(next);
    lastSent.current = to;
    if (from !== to) preview({ from, to });
  }

  useLayoutEffect(() => {
    const el = heartsEl("none");
    label.current?.prepend(el);
    icon.current = el;
    return () => el.remove();
  }, []);
  useLayoutEffect(() => {
    if (icon.current) setHearts(icon.current, rated ? attitude : "none", { animate: false });
  }, [rated, attitude]);

  function commit(next: number): void {
    const from = lastSent.current ?? storedAttitude();
    const { attitude: stored, applied } = store.set(target, next, SET_BY_USER, Date.now());
    if (applied > 0) log.info("relation_set", { target, value: next, attitude: stored });
    lastSent.current = null;
    setDraft(null);
    if (target === "user") preview({ from, to: storedAttitude() });
  }

  return (
    <div
      className={clsx(
        "yui-row yui-relations__row",
        !record && "is-unrated",
        firstUnrated && "is-first-unrated",
      )}
      data-target={target}
    >
      <div className="yui-row__main">
        <span className="yui-row__label" ref={label}>
          <span className="yui-relations__name">{name}</span>
        </span>
        <span className="yui-row__sub">
          {subText(
            attitude,
            record,
            draft !== null ? t(`relation.attitude.${attitude}`) : t("relations.not_rated"),
          )}
        </span>
      </div>
      <div
        className="yui-relations__ctl"
        style={
          {
            "--pos": String(Math.max(0, value) / (2 * MAX)),
            "--neg": String(Math.max(0, -value) / (2 * MAX)),
          } as CSSProperties
        }
      >
        <Slider
          className="yui-relations__slider"
          min={-MAX}
          max={MAX}
          step={1}
          value={value}
          onValueChange={hold}
          onValueCommitted={commit}
          label={t("relations.slider_aria", { name: selfName, target: name })}
          valueText={
            rated
              ? `${t(`relation.attitude.${attitude}`)}, ${signed(value)}`
              : t("relations.not_rated")
          }
          data-attitude={attitude}
        />
        <span className="yui-relations__value">{signed(value)}</span>
      </div>
    </div>
  );
}
