/** Dev-only IWER install so the XR viewer runs in desktop Chromium without a headset. */
import { SyntheticEnvironmentModule } from "@iwer/sem";
import { metaQuest3, XRDevice } from "iwer";

export async function installIwer(room: string): Promise<void> {
  const device = new XRDevice(metaQuest3);
  // Desktop Chromium exposes a native WebXR stub that reports no immersive-ar.
  device.installRuntime({ forceInstall: true });
  device.installSEM(SyntheticEnvironmentModule);
  await device.sem?.loadDefaultEnvironment(room);
}

/** mulberry32: a few lines of reproducible randomness for the evidence runs. */
export function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
