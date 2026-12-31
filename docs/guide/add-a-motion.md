---
description: "Add a VRMA motion clip to the YUI source: the file, its registry entry and the checks it passes."
---

# Add a motion

YUI plays a clip by motion id: a registry entry names the file, and the renderer loads it. The registry is [`configs/motions.json`](https://github.com/yw0nam/YUI/blob/main/configs/motions.json), and [`src/config/validators/motions.ts`](https://github.com/yw0nam/YUI/blob/main/src/config/validators/motions.ts) defines its shape. A new motion is a clip file, an entry and a catalog row, from a source you may redistribute.

## 1. Add the clip

Put the `.vrma` file under `public/motions/`. Its path in the registry is `/motions/<name>.vrma`, and the name is the file name exactly, case included.

A clip you may not redistribute goes under `public/purchased_motions/` instead, which is gitignored. That entry then carries a `fallback` naming a bundled motion, as `thinking` does (see [Missing-clip fallback](motions.md#missing-clip-fallback)).

## 2. Add the entry

Add one entry to `configs/motions.json`. The validator requires five fields:

| field | value |
|---|---|
| `vrma_path` | the clip path, ending `.vrma` |
| `kind` | `ambient`, `reactive`, `state` or `oneshot` |
| `loop` | `true` to hold the clip until a signal clears it |
| `priority` | 0 to 100, higher wins; an incoming motion at equal or higher priority replaces the current one |
| `interrupt_policy` | `replace` or `ignore`: what a lower-priority motion does |

`kind` decides the motion a finishing oneshot returns to: `ambient` and `state` entries are kept as that target, `reactive` and `oneshot` entries are not, so the body falls back to the last ambient or state motion, or to `idle`. `loop` decides whether the player holds the clip or waits for it to end. The other fields are optional:

| field | rule |
|---|---|
| `variants` | 2 or more clip paths the entry rotates through |
| `variant_policy` | `random` or `sequential`; needs `variants` |
| `closeness_variants` | `idle` only: one pool per closeness, each holding `vrma_path`; needs `variants` |
| `fallback` | another registered id, played once when the clip fails to load |
| `broker_publish` | `false` keeps the id out of the agent vocabulary |
| `grounded` | keeps the lowest sole on the floor while it plays |
| `root_lock_y` | strips the clip's vertical travel |
| `root_keep_xz` | keeps the clip's horizontal travel |
| `pingpong` | forward↔reverse loop; needs `loop`, and not `crossfade_loop` |
| `crossfade_loop` | crossfades the loop wrap; needs `loop` |
| `loop_cycles` | `[lo, hi]` round trips; needs `pingpong` |
| `cycle_dwell_ms` | hold on the settled frame; a cycle motion only |
| `fade_ms` | crossfade in milliseconds, for any entry |

## 3. Add the catalog row

Add the id to the table in [`docs/guide/motions.md`](motions.md) under Top-level motions: id, kind, loop, policy, source clip and length. A motion with variants also gets its variant table.

Credit the clip in that page's Sources section, with the licence the source requires.

## 4. Run the check

[`src/config/configs.test.ts`](https://github.com/yw0nam/YUI/blob/main/src/config/configs.test.ts) compares the registry, the files under `public/motions/` and the catalog table.

```bash
pnpm vitest run --project unit src/config/configs.test.ts
```

An entry that names a missing file, a clip file that no entry names, and a missing or duplicated catalog row each fail it.
