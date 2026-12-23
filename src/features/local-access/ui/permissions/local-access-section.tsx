/** The files and commands row of Settings › Connection: what is allowed in its title, and each allowance with Take back behind it. */

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { LocalAccessSnapshot } from "../../../../contract";
import type { SnapshotFeed } from "../../../../io/snapshot-feed/snapshot-feed";
import { Button } from "../../../../ui/controls/button/button";
import { CautionRow } from "../../../../ui/controls/caution-row/caution-row";
import { t } from "../../../../ui/i18n";
import "../../../../ui/controls/check-line/check-line.css";
import { AccessRow, type DisplayRow } from "./access-row";
import "./local-access-section.css";

export interface FolderAccessPort
  extends Pick<SnapshotFeed<LocalAccessSnapshot>, "snapshot" | "subscribe"> {
  takeBack(id: string): Promise<void>;
  takeBackAll(): Promise<void>;
}

export interface LocalAccessSectionProps {
  client: FolderAccessPort;
  presetName(presetId: string): string;
}

type PendingFocus = { kind: "row"; id: string } | { kind: "title" } | null;

interface ResolvedRemoval {
  revision: number | null;
  all: boolean;
  ids: ReadonlySet<string>;
}

const EMPTY_REMOVAL: ResolvedRemoval = { revision: null, all: false, ids: new Set() };

export function LocalAccessSection({ client, presetName }: LocalAccessSectionProps): ReactNode {
  const snapshot = useSyncExternalStore(client.subscribe, client.snapshot);
  const revision = snapshot?.revision ?? null;
  const [removed, setRemoved] = useState<ResolvedRemoval>(EMPTY_REMOVAL);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [busyAll, setBusyAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const titleRef = useRef<HTMLDetailsElement | null>(null);
  const revokeButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusRef = useRef<PendingFocus>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Resolved removals bridge the gap until the snapshot feed emits a newer revision.
  const baseRows: DisplayRow[] = [
    ...(snapshot?.all_commands ?? []).map((row) => ({
      kind: "all_commands" as const,
      id: row.id,
      row,
    })),
    ...(snapshot?.folders ?? []).map((row) => ({ kind: "folder" as const, id: row.id, row })),
    ...(snapshot?.commands ?? []).map((row) => ({ kind: "command" as const, id: row.id, row })),
  ];
  const activeRemoval = removed.revision === revision ? removed : EMPTY_REMOVAL;
  const rows = activeRemoval.all
    ? []
    : activeRemoval.ids.size === 0
      ? baseRows
      : baseRows.filter((row) => !activeRemoval.ids.has(row.id));

  // biome-ignore lint/correctness/useExhaustiveDependencies: focusTick triggers focus move after take-back resolves.
  useLayoutEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    const button =
      target.kind === "row" && rows.some((row) => row.id === target.id)
        ? revokeButtonsRef.current.get(target.id)
        : undefined;
    (button ?? titleRef.current?.querySelector("summary"))?.focus({ preventScroll: true });
  }, [rows, focusTick]);

  const handleTakeBack = async (id: string): Promise<void> => {
    if (busyAll || busyIds.has(id)) return;
    const idx = rows.findIndex((row) => row.id === id);
    if (idx === -1) return;
    const targetRow = rows[idx]!;
    const remaining = rows.filter((row) => row.id !== id);
    const nextRow = remaining[idx] ?? remaining[idx - 1];
    const startRev = revision;

    setError(null);
    setBusyIds((prev) => new Set(prev).add(id));
    try {
      await client.takeBack(id);
      if (!mounted.current) return;
      pendingFocusRef.current = nextRow ? { kind: "row", id: nextRow.id } : { kind: "title" };
      setRemoved((prev) => {
        const ids = new Set(prev.revision === startRev ? prev.ids : []);
        ids.add(id);
        return { revision: startRev, all: prev.revision === startRev && prev.all, ids };
      });
      setFocusTick((n) => n + 1);
    } catch {
      if (!mounted.current) return;
      setError(
        targetRow.kind === "all_commands"
          ? t("local_access.perms.err_take_back_allow_all", {
              preset: presetName(targetRow.row.preset_id),
            })
          : t("local_access.perms.err_take_back"),
      );
    } finally {
      if (mounted.current) {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    }
  };

  const handleTakeBackAll = async (): Promise<void> => {
    if (busyAll) return;
    const startRev = revision;
    setError(null);
    setBusyAll(true);
    try {
      await client.takeBackAll();
      if (!mounted.current) return;
      pendingFocusRef.current = { kind: "title" };
      setRemoved({ revision: startRev, all: true, ids: new Set() });
      setFocusTick((n) => n + 1);
    } catch {
      if (!mounted.current) return;
      setError(t("local_access.perms.err_take_back"));
    } finally {
      if (mounted.current) setBusyAll(false);
    }
  };

  const title = rows.some((row) => row.kind === "all_commands")
    ? t("local_access.perms.title_all")
    : rows.length === 0
      ? t("local_access.perms.title_none")
      : t("local_access.perms.title_count", { n: rows.length });

  return (
    <CautionRow ref={titleRef} className="yui-local-access" label={title}>
      {error && (
        <p className="yui-check__err yui-check__fade yui-local-access__err" role="alert">
          {error}
        </p>
      )}
      {rows.map((item) => (
        <AccessRow
          key={item.id}
          item={item}
          preset={presetName(item.row.preset_id)}
          disabled={busyAll || busyIds.has(item.id)}
          onTakeBack={() => void handleTakeBack(item.id)}
          ref={(node) => {
            if (node) revokeButtonsRef.current.set(item.id, node);
            else revokeButtonsRef.current.delete(item.id);
          }}
        />
      ))}
      {rows.length === 0 ? (
        <p>{t("local_access.perms.drop_hint")}</p>
      ) : (
        <p className="yui-local-access__foot">
          <span>{t("local_access.perms.note")}</span>
          <Button
            variant="link"
            hidden={rows.length < 2}
            disabled={busyAll}
            onClick={() => void handleTakeBackAll()}
          >
            {t("local_access.perms.take_back_all")}
          </Button>
        </p>
      )}
    </CautionRow>
  );
}

export function createLocalAccessSection(deps: LocalAccessSectionProps): () => ReactNode {
  return () => <LocalAccessSection client={deps.client} presetName={deps.presetName} />;
}
