/** xr.html entry: the XR viewer page. */
import "../styles.css";
import { wireXrViewer } from "../app/xr-viewer/wire-xr-viewer";
import { resolveAssetUrl } from "../config/asset-url";
import { loadConfig } from "../config/load";
import { connectViewerFeed } from "../io/xr-feed/feed-client";
import { createLogger, initLogger } from "../logger";
import { createXrStage, type XrStage } from "../renderer/xr/xr-stage";

const log = createLogger("xr-main");

let stage: XrStage | null = null;

async function bootstrap(): Promise<void> {
  await initLogger();
  const app = document.querySelector<HTMLDivElement>("#app");
  if (!app) throw new Error("#app mount point not found");

  const params = new URLSearchParams(window.location.search);
  const config = await loadConfig();
  if (import.meta.env.DEV) {
    const room = params.get("iwer");
    if (room) {
      const { installIwer } = await import("../app/xr-viewer/iwer-dev");
      await installIwer(room);
    }
  }

  stage = createXrStage({
    mount: app,
    motionRegistry: config.motions,
    emotionRegistry: config.emotionRegistry,
    log,
  });
  const created = stage;
  await created.loadVRM(await resolveAssetUrl(config.avatar.vrm_url));
  app.appendChild(created.enterButton());

  const seed = params.get("seed");
  let rng: () => number = Math.random;
  if (import.meta.env.DEV && seed !== null) {
    const { seededRng } = await import("../app/xr-viewer/iwer-dev");
    rng = seededRng(Number(seed));
  }
  const dispose = wireXrViewer({
    stage: created,
    connect: (sink) =>
      connectViewerFeed({
        url: "/viewer/feed",
        EventSourceCtor: EventSource,
        sink,
        log,
      }),
    rng,
  });

  if (import.meta.env.DEV) {
    import.meta.hot?.dispose(() => {
      dispose();
      created.dispose();
    });
  }
}

void bootstrap().catch((error) => {
  log.error("boot_failed", { error: String(error) });
  stage?.dispose();
});
