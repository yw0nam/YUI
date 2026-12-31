import { expect, it, vi } from "vitest";
import { trackSheetSide } from "./sheet-side";

const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

it("reads again when a move arrives during a read and ends on the second move's side", async () => {
  const reads: Array<(side: "left" | "right") => void> = [];
  const read = vi.fn(
    () =>
      new Promise<"left" | "right">((resolve) => {
        reads.push(resolve);
      }),
  );
  let move: () => void = () => {};
  const unlisten = vi.fn();
  const side = trackSheetSide({
    enabled: true,
    read,
    onMoved: async (cb) => {
      move = cb;
      return unlisten;
    },
  });
  await flush();
  expect(reads).toHaveLength(1);
  reads[0]!("right");
  await flush();

  move();
  await flush();
  expect(reads).toHaveLength(2);
  move();
  reads[1]!("right");
  await flush();
  expect(reads).toHaveLength(3);
  reads[2]!("left");
  await flush();
  expect(side.get()).toBe("left");
  side.dispose();
  expect(unlisten).toHaveBeenCalledTimes(1);
});
