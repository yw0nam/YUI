/** artifact.html entry: a pet window's read-only Artifact window. */

import "../styles.css";
import { createDisposers } from "../app/disposers";
import { wireArtifactPage } from "../features/artifacts/artifact-window";
import { createLogger, initLogger } from "../logger";
import { getLocale } from "../ui/i18n";

const log = createLogger("artifact-main");

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");
  document.documentElement.lang = getLocale();
  await wireArtifactPage({
    app,
    lifecycle: createDisposers(),
  });
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
