/** Checks custom motion clip URLs with HEAD on mount and after clip list changes, flagging missing files. */

import { useEffect, useRef, useState } from "react";
import type { ClipFetch } from "./motions-section";

export interface ClipCheckTarget {
  clipId: string;
  url: string;
}

const defaultFetchClip: ClipFetch = (url, init) => globalThis.fetch(url, init);

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) {
    if (!b.has(id)) return false;
  }
  return true;
}

export function useMissingClips(
  clips: readonly ClipCheckTarget[],
  fetchClip?: ClipFetch,
): ReadonlySet<string> {
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const fetchRef = useRef<ClipFetch>(fetchClip ?? defaultFetchClip);
  fetchRef.current = fetchClip ?? defaultFetchClip;

  const signature = clips.map((c) => `${c.clipId}\0${c.url}`).join("\n");

  useEffect(() => {
    if (signature.length === 0) {
      setMissing((prev) => (prev.size === 0 ? prev : new Set()));
      return;
    }
    const targets = signature.split("\n").map((entry) => {
      const sep = entry.indexOf("\0");
      return { clipId: entry.slice(0, sep), url: entry.slice(sep + 1) };
    });
    let active = true;
    const probe = fetchRef.current;
    void Promise.all(
      targets.map(async ({ clipId, url }) => {
        if (!url) return clipId;
        try {
          const res = await probe(url, { method: "HEAD" });
          return res.ok ? null : clipId;
        } catch {
          return clipId;
        }
      }),
    ).then((results) => {
      if (!active) return;
      const next = new Set<string>();
      for (const id of results) {
        if (id !== null) next.add(id);
      }
      setMissing((prev) => (setsEqual(prev, next) ? prev : next));
    });
    return () => {
      active = false;
    };
  }, [signature]);

  return missing;
}
