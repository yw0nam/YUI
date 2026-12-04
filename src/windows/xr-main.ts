/** xr.html entry: the XR viewer page. */
import "../styles.css";
import { installIwer, seededRng } from "../app/xr-viewer/iwer-dev";
import { wireXrViewer } from "../app/xr-viewer/wire-xr-viewer";
import { resolveAssetUrl } from "../config/asset-url";
import { loadConfig } from "../config/load";
import { connectViewerFeed } from "../io/xr-feed/feed-client";
import { createLogger, initLogger } from "../logger";
import { createXrStage } from "../renderer/xr/xr-stage";

const log = createLogger("xr-main");

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");

  const params = new URLSearchParams(window.location.search);
  const config = await loadConfig();
  if (import.meta.env.DEV) {
    const room = params.get("iwer");
    if (room) await installIwer(room);
  }

  const stage = createXrStage({
    mount: app,
    motionRegistry: config.motions,
    emotionRegistry: config.emotionRegistry,
    log,
  });
  await stage.loadVRM(await resolveAssetUrl(config.avatar.vrm_url));
  app.appendChild(stage.enterButton());

  const seed = params.get("seed");
  const rng = import.meta.env.DEV && seed !== null ? seededRng(Number(seed)) : Math.random;
  const dispose = wireXrViewer({
    stage,
    connect: (sink) =>
      connectViewerFeed({
        url: "/viewer/feed",
        EventSourceCtor: EventSource,
        sink,
        log,
      }),
    rng,
    log,
  });

  if (import.meta.env.DEV) {
    import.meta.hot?.dispose(() => {
      dispose();
      stage.dispose();
    });
  }
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
});
