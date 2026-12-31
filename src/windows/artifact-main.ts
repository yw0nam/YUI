/** artifact.html entry: a pet window's read-only Artifact window. */

import "../styles.css";
import { createDisposers } from "../app/disposers";
import { wireArtifactPage } from "../features/artifacts/artifact-window";
import { createLogger, initLogger } from "../logger";

const log = createLogger("artifact-main");

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");
  await wireArtifactPage({
    app,
    lifecycle: createDisposers(),
  });
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
