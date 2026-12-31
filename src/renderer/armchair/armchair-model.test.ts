import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARMCHAIR_ROOT_AT } from "./armchair-model";

describe("ARMCHAIR_ROOT_AT", () => {
  it("is where chair_watch.vrma holds the hips, within 5 mm", () => {
    const file = readFileSync(new URL("../../../public/motions/chair_watch.vrma", import.meta.url));
    const jsonLength = file.readUInt32LE(12);
    const gltf = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8"));
    const bin = file.subarray(20 + jsonLength + 8);
    const hips = gltf.nodes.findIndex((node: { name?: string }) => node.name === "Hips");
    const animation = gltf.animations[0];
    const channel = animation.channels.find(
      (c: { target: { node: number; path: string } }) =>
        c.target.node === hips && c.target.path === "translation",
    );
    const accessor = gltf.accessors[animation.samplers[channel.sampler].output];
    const view = gltf.bufferViews[accessor.bufferView];
    let y = 0;
    let z = 0;
    for (let i = 0; i < accessor.count; i++) {
      const at = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0) + i * (view.byteStride ?? 12);
      y += bin.readFloatLE(at + 4);
      z += bin.readFloatLE(at + 8);
    }

    expect(Math.abs(ARMCHAIR_ROOT_AT.y - y / accessor.count)).toBeLessThan(0.005);
    expect(Math.abs(ARMCHAIR_ROOT_AT.z - z / accessor.count)).toBeLessThan(0.005);
  });
});
