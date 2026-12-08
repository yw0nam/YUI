/** ask.html entry: a pet window's Ask window. */

import "../styles.css";
import { createDisposers } from "../app/disposers";
import { wireAskPage } from "../features/ask/ask-window";
import { createLocalAccessAnswer } from "../features/local-access/ask-window";
import { createLogger, initLogger } from "../logger";
import { getLocale } from "../ui/i18n";

const log = createLogger("ask-main");

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");
  document.documentElement.lang = getLocale();
  await wireAskPage({
    app,
    lifecycle: createDisposers(),
    answerLocalAccess: createLocalAccessAnswer(),
  });
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
