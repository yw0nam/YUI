/** The signal chips as drawn: each pill's and "+N"'s contents inside the elements the facade places, and the details sheet. */

import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { FloatingChipContent } from "../../../ui/chips/floating-chip/floating-chip-content";
import { FloatingChipCross } from "../../../ui/chips/floating-chip/floating-chip-cross";
import { t } from "../../../ui/i18n";
import type { DrawStore } from "../../../ui/react-root/draw-store";
import type { SignalChipItem } from "./signal-chips-model";
import { SignalDetails } from "./signal-details-view";

export interface PillDraw {
  /** The pill's element, which the facade places; the view renders its buttons inside. */
  host: HTMLElement;
  item: SignalChipItem;
  /** Whether the item's details are open. */
  expanded: boolean;
  /** How many chips fold behind this pill's "+N"; 0 when it has none. */
  more: number;
}

export interface MoreDraw {
  /** The group's key. */
  key: string;
  /** The "+N" button, which the facade places; the view renders its label inside. */
  host: HTMLElement;
  /** How many chips the group folds behind its newest. */
  n: number;
  unfolded: boolean;
}

export interface SignalChipsDraw {
  pills: PillDraw[];
  mores: MoreDraw[];
  /** The open sheet; `key` changes when it shows another group. */
  details: { item: SignalChipItem; key: number } | null;
}

interface PillContentsProps {
  pill: PillDraw;
  onOpen(id: string): void;
  onDismiss(id: string): void;
}

function PillContents({ pill: { item, expanded, more }, onOpen, onDismiss }: PillContentsProps) {
  const { source, label, event_type, event_id } = item.group.envelope;
  const text = label ?? event_type;
  const name = t("sigchip.chip_aria", {
    delivery: t(`signals.delivery_${item.delivery}`),
    source,
    text,
  });
  return (
    <>
      <button
        type="button"
        className="yui-floating-chip__open yui-sigchip__open"
        aria-expanded={expanded}
        aria-label={more > 0 ? `${name}. ${t("sigchip.more_aria", { n: more })}` : name}
        onClick={() => onOpen(event_id)}
      >
        <FloatingChipContent
          icon={<span className="yui-sigchip__dot" aria-hidden="true" />}
          label={
            <>
              <b className="yui-sigchip__src">{source}</b>
              <span className="yui-sigchip__text">{text}</span>
            </>
          }
          count={more > 0 ? more + 1 : undefined}
        />
      </button>
      <FloatingChipCross
        className="yui-sigchip__x"
        aria-label={t("sigchip.dismiss")}
        hidden={more > 0}
        onClick={() => onDismiss(event_id)}
      />
    </>
  );
}

interface SignalChipsViewProps {
  store: DrawStore<SignalChipsDraw>;
  onOpen(id: string): void;
  onDismiss(id: string): void;
  onCloseDetails(): void;
}

export function SignalChipsView({
  store,
  onOpen,
  onDismiss,
  onCloseDetails,
}: SignalChipsViewProps) {
  const { pills, mores, details } = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      {pills.map((pill) =>
        createPortal(
          <PillContents pill={pill} onOpen={onOpen} onDismiss={onDismiss} />,
          pill.host,
          pill.item.group.envelope.event_id,
        ),
      )}
      {mores.map(({ key, host, n, unfolded }) =>
        createPortal(unfolded ? t("sigchip.collapse") : t("sigchip.more", { n }), host, key),
      )}
      {details && (
        <SignalDetails
          key={details.key}
          item={details.item}
          onClose={onCloseDetails}
          onDismiss={() => onDismiss(details.item.group.envelope.event_id)}
        />
      )}
    </>
  );
}
