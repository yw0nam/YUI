/** The row that adds a plugin: its title says a program runs here; behind it the catalog entries not installed, Add from folder and the update check. */

import type { ReactNode } from "react";
import type { CatalogEntry } from "../../../../io/mcp-host/mcp-host";
import { Button } from "../../../../ui/controls/button/button";
import { CautionRow } from "../../../../ui/controls/caution-row/caution-row";
import { Row } from "../../../../ui/controls/row/row";
import { t } from "../../../../ui/i18n";
import { canRetry } from "../../../../ui/notices/plugin-error";
import { Badge, ErrLine, PLUS_ICON, Spinner, Version } from "./plugin-parts";
import type { PluginsState } from "./plugins-state";

function InstallRow({
  entry,
  loading,
  state,
}: {
  entry: CatalogEntry;
  loading: boolean;
  state: PluginsState;
}) {
  const ui = state.installOf(entry.id);
  const side: ReactNode = ui.installing ? (
    <span className="yui-plg-busy" role="status">
      <Spinner />
      {t("plugins.installing")}
    </span>
  ) : entry.error ? null : (
    <Button
      size="sm"
      aria-label={t("plugins.install_aria", { id: entry.id })}
      onClick={() => state.install(entry.id)}
    >
      {t("plugins.install")}
    </Button>
  );
  return (
    <div>
      <Row
        label={
          <>
            {entry.id} <Badge source={entry.source} /> <Version version={entry.version} />
          </>
        }
        sub={
          entry.summary ? (
            <span className="yui-plg-sum" title={entry.summary}>
              {entry.summary}
            </span>
          ) : null
        }
      >
        {side ? <div className="yui-plg-side">{side}</div> : null}
      </Row>
      {entry.error ? (
        <ErrLine
          lead={t("plugins.manifest_error")}
          message={entry.error}
          code={entry.code}
          tail={
            <Button variant="link" disabled={loading} onClick={() => state.load()}>
              {t("plugins.retry")}
            </Button>
          }
        />
      ) : ui.error ? (
        <ErrLine
          lead={t(ui.error.lead)}
          message={ui.error.message}
          code={ui.error.code}
          tail={
            canRetry(ui.error.code) ? (
              <Button variant="link" onClick={() => state.install(entry.id)}>
                {t("plugins.retry")}
              </Button>
            ) : undefined
          }
        />
      ) : null}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className="yui-plg-skelrow">
      <span className="yui-plg-skel"></span>
      <span className="yui-plg-skel"></span>
    </div>
  );
}

/** The update check beside Add from folder: the button, the check in flight, or its result for a while. */
function UpdateCheck({ state }: { state: PluginsState }) {
  const check = state.catalog.checkState();
  if (check === "busy")
    return (
      <span className="yui-plg-busy" role="status">
        <Spinner />
        {t("plugins.checking")}
      </span>
    );
  if (check)
    return (
      <span className="yui-plg-aside" role="status">
        {check.updates ? t("plugins.updates", { n: check.updates }) : t("plugins.up_to_date")}
      </span>
    );
  return (
    <Button variant="link" onClick={() => state.check()}>
      {t("plugins.check")}
    </Button>
  );
}

function Entries({ state }: { state: PluginsState }) {
  const installed = new Set(state.snapshot()?.plugins?.map((plugin) => plugin.id) ?? []);
  const list = state.catalog.list(installed);
  if (list.state === "loading")
    return (
      <>
        <div className="yui-plg-state" role="status" aria-busy="true">
          <Spinner />
          {t("plugins.catalog_loading")}
        </div>
        <SkeletonRow />
        <SkeletonRow />
      </>
    );
  if (list.state === "error")
    return (
      <div>
        <ErrLine
          lead={t("plugins.err_catalog")}
          message={list.error}
          code={list.code}
          tail={
            <Button variant="link" onClick={() => state.load()}>
              {t("plugins.retry")}
            </Button>
          }
        />
      </div>
    );
  if (list.entries.length === 0)
    return <div className="yui-plg-state">{t("plugins.catalog_empty")}</div>;
  return list.entries.map((entry) => (
    <InstallRow key={entry.id} entry={entry} loading={list.loading} state={state} />
  ));
}

interface CatalogRowProps {
  state: PluginsState;
}

export function CatalogRow({ state }: CatalogRowProps) {
  const { folder } = state;
  return (
    <CautionRow className="yui-plg-catalog" label={t("plugins.add_title")}>
      <Entries state={state} />
      <div className="yui-row yui-row--action">
        {folder.busy ? (
          <span className="yui-plg-busy" role="status">
            <Spinner />
            {t("plugins.reading_folder")}
          </span>
        ) : (
          <Button size="sm" onClick={() => state.addFolder()}>
            {PLUS_ICON}
            {t("plugins.add_folder")}
          </Button>
        )}
        {state.snapshot()?.plugins?.length ? <UpdateCheck state={state} /> : null}
      </div>
      {folder.error ? (
        <div>
          <ErrLine lead={t(folder.error.lead)} message={folder.error.message} />
        </div>
      ) : null}
      <p>{`${t("plugins.catalog_note")} ${t("plugins.local_foot")}`}</p>
    </CautionRow>
  );
}
