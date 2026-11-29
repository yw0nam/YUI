/**
 * A service section's endpoint drafts: typing holds a draft per field and writes nothing; a commit
 * lands one field in the store, a blur or the page's close lands every draft. A field with no draft
 * shows the stored value.
 */

import { useReducer, useState, useSyncExternalStore } from "react";
import type { Logger } from "../../../../logger";
import type { ApiKeySettingsStore } from "../../../../settings/backend/api-key-settings";
import type { EndpointOverrides } from "../../../../settings/backend/endpoints-settings";

export type EndpointKey = keyof EndpointOverrides;

/** The store a form writes: a record of string fields (the endpoint overrides, or the STT server). */
interface FieldStore<K extends string> {
  subscribe(cb: () => void): () => void;
  current(): Readonly<Record<K, string>>;
  set(patch: Partial<Record<K, string>>): void;
}

/** A field the form can reset: `resetGroup` names the service whose reset clears it. */
interface FieldRow<K extends string> {
  key: K;
  resetGroup?: string;
}
export type ServiceId = "chat" | "stt" | "tts";

export interface EndpointForm<K extends string = EndpointKey> {
  /** The field's draft, else its stored value. */
  value(key: K): string;
  /** A keystroke: the draft changes; the store does not. */
  type(key: K, value: string): void;
  /** Writes one field and drops its draft. */
  commitField(key: K, value: string): void;
  /** Writes the field's draft; a field the user has not changed writes nothing. */
  commitDraft(key: K): void;
  /** Writes every draft. */
  commitDirty(): void;
  /** Drops the drafts of fields another write just set. */
  drop(keys: readonly K[]): void;
  /** Clears the service's fields and its own key; the shared STT key is cleared on the Listening page. */
  reset(svc: ServiceId): void;
}

export function useFieldForm<K extends string>(deps: {
  store: FieldStore<K>;
  fields: readonly FieldRow<K>[];
  /** The chat and TTS key stores a service reset clears. */
  keyStores: Partial<Record<ServiceId, ApiKeySettingsStore>>;
  /** A field of this form was committed; stable for the page's life. */
  onFieldCommit?: (key: K) => void;
  /** A service reset cleared the form's fields; stable for the page's life. */
  onReset?: (service: ServiceId) => void;
  log: Logger;
}): EndpointForm<K> {
  const { store, fields, keyStores, onFieldCommit, onReset, log } = deps;
  useSyncExternalStore(store.subscribe, store.current);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [form] = useState<EndpointForm<K>>(() => {
    const drafts = new Map<K, string>();
    function commitField(key: K, value: string): void {
      drafts.delete(key);
      store.set({ [key]: value } as Partial<Record<K, string>>);
      rerender();
      onFieldCommit?.(key);
    }
    return {
      value: (key) => drafts.get(key) ?? store.current()[key],
      type(key, value) {
        drafts.set(key, value);
        rerender();
      },
      commitField,
      commitDraft(key) {
        const draft = drafts.get(key);
        if (draft !== undefined) commitField(key, draft);
      },
      commitDirty() {
        for (const [key, value] of [...drafts]) commitField(key, value);
      },
      drop(keys) {
        for (const key of keys) drafts.delete(key);
        rerender();
      },
      reset(svc) {
        // Every field tagged with the service, the enum ones (chat_api, tts_provider) included.
        const patch: Partial<Record<K, string>> = {};
        for (const { key } of fields.filter((f) => f.resetGroup === svc)) {
          patch[key] = "";
          drafts.delete(key);
        }
        store.set(patch);
        rerender();
        keyStores[svc]?.clear();
        log.info("svc_reset", { svc });
        onReset?.(svc);
      },
    };
  });
  return form;
}
