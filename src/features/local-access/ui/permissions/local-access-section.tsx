/** Settings › Permissions section listing active session folder access and command allowances. */

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  AllCommandsRow,
  CommandAccessRow,
  FolderAccessRow,
  LocalAccessSnapshot,
} from "../../../../contract";
import type { SnapshotFeed } from "../../../../io/snapshot-feed/snapshot-feed";
import { Button } from "../../../../ui/controls/button/button";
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

type DisplayRow =
  | { kind: "all_commands"; id: string; row: AllCommandsRow }
  | { kind: "folder"; id: string; row: FolderAccessRow }
  | { kind: "command"; id: string; row: CommandAccessRow };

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
    (button ?? headingRef.current)?.focus({ preventScroll: true });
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
      pendingFocusRef.current = nextRow ? { kind: "row", id: nextRow.id } : { kind: "heading" };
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
        <Button
          variant="link"
          hidden={rows.length < 2}
          disabled={busyAll}
          onClick={() => void handleTakeBackAll()}
        >
          {t("local_access.perms.take_back_all")}
        </Button>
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
          rows.map((item) => {
            const preset = presetName(item.row.preset_id);
            const allowAllLabel = t("local_access.perms.allow_all_label");
            const ariaName =
              item.kind === "all_commands"
                ? allowAllLabel
                : item.kind === "command"
                  ? item.row.command
                  : item.row.name;
            return (
              <div key={item.id} className="yui-row" data-access-id={item.id}>
                <div className="yui-row__main">
                  <span className="yui-row__label">
                    <span className="yui-local-access__label">
                      {item.kind === "all_commands" ? (
                        `${allowAllLabel} · ${preset}`
                      ) : item.kind === "command" ? (
                        <code className="yui-local-access__command" title={item.row.command}>
                          {item.row.command}
                        </code>
                      ) : (
                        `${item.row.name} · ${preset}`
                      )}
                    </span>
                  </span>
                  <span className="yui-row__sub yui-local-access__sub">
                    {item.kind === "all_commands" ? (
                      t("local_access.perms.allow_all_sub")
                    ) : item.kind === "command" ? (
                      t("local_access.perms.command_sub", {
                        preset,
                        folder: item.row.display_cwd,
                      })
                    ) : (
                      <>
                        <span className="yui-local-access__path">{item.row.display_path}</span>
                        {` · ${t(SCOPE_KEY[item.row.access])}`}
                      </>
                    )}
                  </span>
                </div>
                <Button
                  ref={(node) => {
                    if (node) revokeButtonsRef.current.set(item.id, node);
                    else revokeButtonsRef.current.delete(item.id);
                  }}
                  variant="danger"
                  size="sm"
                  className="yui-local-access__revoke"
                  aria-label={t("local_access.perms.take_back_aria", { name: ariaName, preset })}
                  disabled={busyAll || busyIds.has(item.id)}
                  onClick={() => void handleTakeBack(item.id)}
                >
                  {t("local_access.perms.take_back")}
                </Button>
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
