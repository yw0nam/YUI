/** One relations row: the heart icon, the target's name and sub line, and a slider that previews on drag and commits on release. */

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Attitude } from "../../../../contract/types";
import type { Logger } from "../../../../logger";
import {
  attitudeOf,
  MAX,
  type RelationRecord,
  SET_BY_USER,
} from "../../../../settings/relations/relations-store";
import { Slider } from "../../../controls/slider";
import { t } from "../../../i18n";
import { heartsEl, setHearts } from "../../../relation-icon/hearts";
import { ageText } from "../../preset/relations/relation-atoms";
import type { RelationsPort } from "./relations-port";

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
  const held = useRef<number | null>(null);
  const label = useRef<HTMLSpanElement>(null);
  const icon = useRef<HTMLElement>(null);
  const previewed = useRef<Attitude>(attitudeOf(record?.value ?? 0));
  const restPreview = useRef(preview);

  const value = draft ?? record?.value ?? 0;
  const attitude = attitudeOf(value);
  const rated = draft !== null || !!record;

  // A new drag starts from the stored attitude: a commit or a write from elsewhere re-bases it between drags.
  useEffect(() => {
    if (held.current === null) previewed.current = attitudeOf(record?.value ?? 0);
  }, [record?.value]);

  // The pet window stages each crossing as it happens; a release sends nothing and the user row leaving mid-drag rests it.
  useEffect(() => {
    restPreview.current = preview;
  }, [preview]);
  useEffect(
    () => () => {
      if (target === "user" && held.current !== null) restPreview.current(null);
    },
    [target],
  );

  function hold(next: number): void {
    held.current = next;
    setDraft(next);
    const nextAttitude = attitudeOf(next);
    if (target !== "user" || nextAttitude === previewed.current) return;
    previewed.current = nextAttitude;
    preview(nextAttitude);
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
    const { attitude: stored, applied } = store.set(target, next, SET_BY_USER, Date.now());
    if (applied > 0) log.info("relation_set", { target, value: next, attitude: stored });
    held.current = null;
    previewed.current = stored;
    setDraft(null);
  }

  return (
    <div
      className={[
        "yui-row yui-relations__row",
        !record && "is-unrated",
        firstUnrated && "is-first-unrated",
      ]
        .filter(Boolean)
        .join(" ")}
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
