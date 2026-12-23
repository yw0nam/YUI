/**
 * The Connection page's view: the guided part, then "Set it by hand" with the chat fields. The
 * disclosure opens on mount when a server is set that the guided part does not name.
 */

import { type Ref, type RefObject, useEffect, useLayoutEffect } from "react";
import { Disclosure } from "../../../../ui/controls/disclosure";
import { t } from "../../../../ui/i18n";
import { openAndFocus } from "../tabs/open-and-focus";
import {
  DetailSettings,
  type DetailSettingsDeps,
  type DetailSettingsHandle,
} from "./detail/detail-settings";
import type { GuidedSetupHandle } from "./setup/guided-handle";
import { GuidedSetup, type GuidedSetupDeps } from "./setup/guided-setup";

interface ConnectionPageViewProps {
  guided: GuidedSetupDeps;
  detail: DetailSettingsDeps;
  guidedHandle: Ref<GuidedSetupHandle>;
  detailHandle: Ref<DetailSettingsHandle>;
  hand: RefObject<HTMLDetailsElement | null>;
  /** A server is set that the guided part does not name, so "Set it by hand" opens on mount. */
  opensHand: () => boolean;
  /** Opens "Set it by hand": the connected row's Change. */
  openHand: () => void;
  /** The disclosure opened or closed, by any hand: the user, a focus request, or settings search. */
  onHandToggle(): void;
}

export function ConnectionPageView({
  guided,
  detail,
  guidedHandle,
  detailHandle,
  hand,
  opensHand,
  openHand,
  onHandToggle,
}: ConnectionPageViewProps) {
  // The guided part's handle is set by now: a child's layout effect runs before its parent's.
  useLayoutEffect(() => {
    if (hand.current && opensHand()) openAndFocus(hand.current, { focus: false });
  }, [hand, opensHand]);
  useEffect(() => {
    const el = hand.current;
    el?.addEventListener("toggle", onHandToggle);
    return () => el?.removeEventListener("toggle", onHandToggle);
  }, [hand, onHandToggle]);
  return (
    <>
      <GuidedSetup {...guided} handle={guidedHandle} openHand={openHand} />
      <Disclosure label={t("start.by_hand")} className="yui-conn-hand" ref={hand}>
        <div className="yui-tab-stack">
          <DetailSettings {...detail} handle={detailHandle} />
        </div>
      </Disclosure>
    </>
  );
}
