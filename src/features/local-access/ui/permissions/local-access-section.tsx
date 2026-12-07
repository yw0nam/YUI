/** Settings › Permissions section listing active local file and command session grants. */

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LocalAccessGrantRow, LocalAccessScope } from "../../../../contract/local-access";
import { t } from "../../../../ui/i18n";
import type { LocalAccessClient } from "../../io/local-access-client";
import "./local-access-section.css";

export type LocalAccessGrantsPort = Pick<
  LocalAccessClient,
  "list" | "takeBack" | "takeBackAll" | "onSnapshot"
>;

export interface LocalAccessSectionProps {
  client: LocalAccessGrantsPort;
  presetName(presetId: string): string;
}

type PendingFocus = { kind: "row"; id: string } | { kind: "heading" } | null;

const SCOPE_KEYS: Record<LocalAccessScope, string> = {
  read_dropped: "local_access.perms.scope_read_dropped",
  read: "local_access.perms.scope_read",
  read_write: "local_access.perms.scope_read_write",
  exec: "local_access.perms.scope_exec",
};

export function LocalAccessSection({ client, presetName }: LocalAccessSectionProps): ReactNode {
  const [grants, setGrants] = useState<LocalAccessGrantRow[]>([]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const revokeButtonsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusRef = useRef<PendingFocus>(null);

  useEffect(() => {
    let cancelled = false;
    let snapshotSeen = false;
    let lastRevision = -1;
    const unsubscribe = client.onSnapshot((snapshot) => {
      if (cancelled || snapshot.revision < lastRevision) return;
      snapshotSeen = true;
      lastRevision = snapshot.revision;
      setGrants(snapshot.grants);
    });
    void Promise.resolve(client.list()).then(
      (rows) => {
        if (!cancelled && !snapshotSeen) setGrants(rows);
      },
      () => {},
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [client]);

  useLayoutEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    const button =
      target.kind === "row" && grants.some((row) => row.id === target.id)
        ? revokeButtonsRef.current.get(target.id)
        : undefined;
    (button ?? headingRef.current)?.focus({ preventScroll: true });
  }, [grants]);

  const handleTakeBack = (id: string): void => {
    const idx = grants.findIndex((row) => row.id === id);
    if (idx === -1) return;
    const next = grants.filter((row) => row.id !== id);
    const nextRow = next[idx] ?? next[idx - 1];
    pendingFocusRef.current = nextRow ? { kind: "row", id: nextRow.id } : { kind: "heading" };
    setGrants(next);
    void Promise.resolve(client.takeBack(id)).catch(() => {});
  };

  const handleTakeBackAll = (): void => {
    pendingFocusRef.current = { kind: "heading" };
    setGrants([]);
    void Promise.resolve(client.takeBackAll()).catch(() => {});
  };

  return (
    <div className="yui-sec">
      <div className="yui-sec__head">
        <h2 ref={headingRef} className="yui-sec__title yui-local-access__title" tabIndex={-1}>
          {t("local_access.perms.title")}
        </h2>
        <button
          type="button"
          className="yui-reset"
          hidden={grants.length < 2}
          onClick={handleTakeBackAll}
        >
          {t("local_access.perms.take_back_all")}
        </button>
      </div>
      <p className="yui-sec__note">{t("local_access.perms.note")}</p>
      <div className="yui-group">
        {grants.length === 0 ? (
          <div className="yui-local-empty">
            <p className="yui-local-empty__title">{t("local_access.perms.empty_title")}</p>
            <p className="yui-local-empty__sub">{t("local_access.perms.empty_sub")}</p>
          </div>
        ) : (
          grants.map((row) => {
            const rowName = row.scope === "exec" ? t("local_access.perms.exec_name") : row.name;
            const pathText =
              row.scope === "exec" ? t("local_access.perms.exec_path") : row.display_path;
            return (
              <div key={row.id} className="yui-row" data-grant-id={row.id}>
                <div className="yui-row__main">
                  <span className="yui-row__label">
                    <span className="yui-local-grant__label">
                      {`${rowName} · ${presetName(row.preset_id)}`}
                    </span>
                  </span>
                  <span className="yui-row__sub yui-local-grant__sub">
                    <span className="yui-local-grant__path">{pathText}</span>
                    {` · ${t(SCOPE_KEYS[row.scope])}`}
                  </span>
                </div>
                <button
                  ref={(node) => {
                    if (node) revokeButtonsRef.current.set(row.id, node);
                    else revokeButtonsRef.current.delete(row.id);
                  }}
                  type="button"
                  className="yui-pill yui-pill--go yui-local-grant__revoke"
                  aria-label={t("local_access.perms.take_back_aria", { name: rowName })}
                  onClick={() => handleTakeBack(row.id)}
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
