/** letters.html entry: a pet window's Letters window. */

import "../styles.css";
import { createDisposers } from "../app/disposers";
import { wireLettersPage } from "../features/letters/letters-window";
import { createLogger, initLogger } from "../logger";
import { getLocale } from "../ui/i18n";

const log = createLogger("letters-main");

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");
  document.documentElement.lang = getLocale();
  await wireLettersPage({ app, lifecycle: createDisposers() });
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
