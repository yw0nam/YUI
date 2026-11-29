/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * Dev-only chat backend API key. Injected via `VITE_YUI_CHAT_KEY` in `.env.local`.
   * prod/OSS replaces the plaintext env with an OS keychain SecretProvider implementation.
   */
  readonly VITE_YUI_CHAT_KEY?: string;
  /** dev STT server key (Bearer). `VITE_YUI_STT_KEY` in `.env.local`. Only needed for STT servers that require a key. */
  readonly VITE_YUI_STT_KEY?: string;
  /** dev TTS server key (Bearer). `VITE_YUI_TTS_KEY` in `.env.local`. Only needed for TTS servers that require a key. */
  readonly VITE_YUI_TTS_KEY?: string;
  /** Frontend log level override (`debug` | `info` | `warn` | `error`). `VITE_YUI_LOG_LEVEL` in `.env.local`; default is debug in dev and warn in prod. */
  readonly VITE_YUI_LOG_LEVEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** The app's version from package.json, set by Vite's `define`. */
declare const __APP_VERSION__: string;
