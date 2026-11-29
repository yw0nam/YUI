/**
 * The Connection page's view: Quick start, then "Set it by hand" with the chat fields. The
 * disclosure opens on mount when another server than Quick start's is set.
 */

import { type RefObject, useEffect, useLayoutEffect } from "react";
import { Disclosure } from "../../controls/disclosure";
import { t } from "../../i18n";
import {
  DetailSettings,
  type DetailSettingsDeps,
  type DetailSettingsHandle,
} from "./detail/detail-settings";
import { QuickStart, type QuickStartDeps, type QuickStartHandle } from "./quick-start/quick-start";

interface ConnectionPageViewProps {
  quick: QuickStartDeps;
  detail: DetailSettingsDeps;
  quickHandle: QuickStartHandle;
  detailHandle: DetailSettingsHandle;
  hand: RefObject<HTMLDetailsElement | null>;
  /** The disclosure opened or closed, by any hand: the user, a focus request, or settings search. */
  onHandToggle(): void;
}

export function ConnectionPageView({
  quick,
  detail,
  quickHandle,
  detailHandle,
  hand,
  onHandToggle,
}: ConnectionPageViewProps) {
  // Quick start's handle is set by now: a child's layout effect runs before its parent's.
  useLayoutEffect(() => {
    if (hand.current && quickHandle.current?.holdsKey() === false) hand.current.open = true;
  }, [hand, quickHandle]);
  useEffect(() => {
    const el = hand.current;
    el?.addEventListener("toggle", onHandToggle);
    return () => el?.removeEventListener("toggle", onHandToggle);
  }, [hand, onHandToggle]);
  return (
    <>
      <QuickStart {...quick} handle={quickHandle} />
      <Disclosure label={t("start.by_hand")} className="yui-conn-hand" ref={hand}>
        <div className="yui-tab-stack">
          <DetailSettings {...detail} handle={detailHandle} />
        </div>
      </Disclosure>
    </>
  );
}
