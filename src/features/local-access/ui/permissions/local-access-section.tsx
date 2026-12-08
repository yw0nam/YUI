/** Settings › Permissions section listing active session folder access. */

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { FolderAccessRow, LocalAccessSnapshot } from "../../../../contract";
import type { SnapshotFeed } from "../../../../io/snapshot-feed/snapshot-feed";
import { t } from "../../../../ui/i18n";
import "../../../../ui/controls/check-line/check-line.css";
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

type PendingFocus = { kind: "row"; id: string } | { kind: "heading" } | null;

interface ResolvedRemoval {
  revision: number | null;
  all: boolean;
  ids: ReadonlySet<string>;
}

const EMPTY_REMOVAL: ResolvedRemoval = { revision: null, all: false, ids: new Set() };

const SCOPE_KEY: Record<FolderAccessRow["access"], string> = {
  read: "local_access.perms.scope_read",
  read_dropped: "local_access.perms.scope_read_dropped",
  read_write: "local_access.perms.scope_read_write",
};

export function LocalAccessSection({ client, presetName }: LocalAccessSectionProps): ReactNode {
  const snapshot = useSyncExternalStore(client.subscribe, client.snapshot);
  const revision = snapshot?.revision ?? null;
  const [removed, setRemoved] = useState<ResolvedRemoval>(EMPTY_REMOVAL);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [busyAll, setBusyAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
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
  const baseRows = snapshot?.folders ?? [];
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
    (button ?? headingRef.current)?.focus({ preventScroll: true });
  }, [rows, focusTick]);

  const handleTakeBack = async (id: string): Promise<void> => {
    if (busyAll || busyIds.has(id)) return;
    const idx = rows.findIndex((row) => row.id === id);
    if (idx === -1) return;
    const remaining = rows.filter((row) => row.id !== id);
    const nextRow = remaining[idx] ?? remaining[idx - 1];
    const startRev = revision;

    setError(null);
    setBusyIds((prev) => new Set(prev).add(id));
    try {
      await client.takeBack(id);
      if (!mounted.current) return;
      pendingFocusRef.current = nextRow ? { kind: "row", id: nextRow.id } : { kind: "heading" };
      setRemoved((prev) => {
        const ids = new Set(prev.revision === startRev ? prev.ids : []);
        ids.add(id);
        return { revision: startRev, all: prev.revision === startRev && prev.all, ids };
      });
      setFocusTick((n) => n + 1);
    } catch {
      if (!mounted.current) return;
      setError(t("local_access.perms.err_take_back"));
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
      pendingFocusRef.current = { kind: "heading" };
      setRemoved({ revision: startRev, all: true, ids: new Set() });
      setFocusTick((n) => n + 1);
    } catch {
      if (!mounted.current) return;
      setError(t("local_access.perms.err_take_back"));
    } finally {
      if (mounted.current) setBusyAll(false);
    }
  };

  return (
    <div className="yui-sec">
      <div className="yui-sec__head">
        <h2 ref={headingRef} className="yui-sec__title yui-local-access__title" tabIndex={-1}>
          {t("local_access.perms.title")}
        </h2>
        <button
          type="button"
          className="yui-reset yui-local-access__revoke-all"
          hidden={rows.length < 2}
          disabled={busyAll}
          onClick={() => void handleTakeBackAll()}
        >
          {t("local_access.perms.take_back_all")}
        </button>
      </div>
      <p className="yui-sec__note">{t("local_access.perms.note")}</p>
      {error && (
        <p className="yui-check__err yui-check__fade yui-local-access__err" role="alert">
          {error}
        </p>
      )}
      <div className="yui-group">
        {rows.length === 0 ? (
          <p className="yui-local-empty">{t("local_access.perms.empty")}</p>
        ) : (
          rows.map((row) => {
            const preset = presetName(row.preset_id);
            return (
              <div key={row.id} className="yui-row" data-access-id={row.id}>
                <div className="yui-row__main">
                  <span className="yui-row__label">
                    <span className="yui-local-access__label">{`${row.name} · ${preset}`}</span>
                  </span>
                  <span className="yui-row__sub yui-local-access__sub">
                    <span className="yui-local-access__path">{row.display_path}</span>
                    {` · ${t(SCOPE_KEY[row.access])}`}
                  </span>
                </div>
                <button
                  ref={(node) => {
                    if (node) revokeButtonsRef.current.set(row.id, node);
                    else revokeButtonsRef.current.delete(row.id);
                  }}
                  type="button"
                  className="yui-pill yui-pill--go yui-local-access__revoke"
                  aria-label={t("local_access.perms.take_back_aria", { name: row.name, preset })}
                  disabled={busyAll || busyIds.has(row.id)}
                  onClick={() => void handleTakeBack(row.id)}
                >
                  {t("local_access.perms.take_back")}
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function createLocalAccessSection(deps: LocalAccessSectionProps): () => ReactNode {
  return () => <LocalAccessSection client={deps.client} presetName={deps.presetName} />;
}
