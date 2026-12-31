/** Her day as one strip: the pace runs over 24 hours, the edited character's face at now and the greeting times. */

import { clsx } from "clsx";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type Pace,
  paceAt,
  type Span,
  toMinutes,
} from "../../../../../settings/active-hours/spans";
import type { ScheduleSettings } from "../../../../../settings/cues/schedule-settings";
import type { PresetEntry } from "../../../../../settings/preset/active-preset";
import { Face } from "../../../../../ui/avatar/face";
import { t } from "../../../../../ui/i18n";
import { paceRuns } from "./day-geometry";
import "./day-strip.css";

const DAY = 1440;
const DAY_AXIS = [0, 6, 12, 18, 24];

/** A position (and width) as fractions of the lane, written to the CSSOM as custom properties. */
const at = (x: number, span?: number) =>
  ({ "--yui-at": x, ...(span === undefined ? {} : { "--yui-span": span }) }) as CSSProperties;

/** A label pinned at `x`; the first and last keep inside the lane. */
function At({ x, edge, children }: { x: number; edge?: "start" | "end"; children: string }) {
  return (
    <span className={edge ? `yui-day__at yui-day__at--${edge}` : "yui-day__at"} style={at(x)}>
      {children}
    </span>
  );
}

/** The local minute of the day, read on each render and redrawn every minute. */
function useNowMinute(): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

export interface DayStripProps {
  spans: readonly Span[];
  schedule: ScheduleSettings;
  entry: PresetEntry;
}

type Run = { start: number; end: number; pace: Pace };

/** The pace runs; a run too narrow for its label keeps the colour and drops the cut word. */
function PaceTrack({ runs, now }: { runs: readonly Run[]; now: number }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState<ReadonlySet<number>>(() => new Set());
  const runsKey = runs.map((run) => `${run.start}:${run.end}:${run.pace}`).join(",");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the runs key is the run list
  useLayoutEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;
    const measure = (): void => {
      const next = new Set<number>();
      for (const el of trackEl.querySelectorAll<HTMLElement>(".yui-day__run")) {
        if (el.scrollWidth > el.clientWidth + 0.5) next.add(Number(el.dataset.runStart));
      }
      setClipped((prev) =>
        prev.size === next.size && [...next].every((key) => prev.has(key)) ? prev : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(trackEl);
    for (const label of trackEl.querySelectorAll(".yui-day__run-label")) observer.observe(label);
    return () => observer.disconnect();
  }, [runsKey]);

  return (
    <div className="yui-day__track" ref={trackRef}>
      {runs.map((run) => (
        <span
          key={run.start}
          className="yui-day__run"
          data-pace={run.pace}
          data-run-start={run.start}
          style={at(run.start / DAY, (run.end - run.start) / DAY)}
        >
          <span
            className={clsx("yui-day__run-label", clipped.has(run.start) && "is-clipped")}
            aria-hidden={clipped.has(run.start) ? true : undefined}
          >
            {t(`active_hours.pace_${run.pace}`)}
          </span>
        </span>
      ))}
      <span className="yui-day__now" style={at(now / DAY)} />
    </div>
  );
}

export function DayStrip({ spans, schedule, entry }: DayStripProps) {
  const now = useNowMinute();
  // An off span holds the schedule, so a greeting there never comes.
  const greetings = schedule.enabled
    ? schedule.entries.filter((e) => e.enabled && paceAt(spans, toMinutes(e.time)) !== "off")
    : [];

  return (
    <div className="yui-day">
      <div className="yui-day__marks">
        <Face
          entry={entry}
          size={24}
          className="yui-day__face"
          style={at(now / DAY)}
          aria-hidden="true"
        />
        {greetings.map((g) => (
          <At key={g.id} x={toMinutes(g.time) / DAY}>
            {g.time}
          </At>
        ))}
        {greetings.map((g) => (
          <span key={g.id} className="yui-day__greeting" style={at(toMinutes(g.time) / DAY)} />
        ))}
      </div>
      <PaceTrack runs={paceRuns(spans)} now={now} />
      <div className="yui-day__axis">
        {DAY_AXIS.map((h, i) => (
          <At
            key={h}
            x={h / 24}
            edge={i === 0 ? "start" : i === DAY_AXIS.length - 1 ? "end" : undefined}
          >
            {`${String(h).padStart(2, "0")}:00`}
          </At>
        ))}
      </div>
    </div>
  );
}
