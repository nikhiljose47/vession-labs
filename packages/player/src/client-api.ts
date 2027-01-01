/** Portable public contracts. Deliberately no dependency on internal runtime types. */
import type { CommandBroker, CommandBrokerOptions } from './commands.js';
export type * from './commands.js';
import type { LearningOptions, LessonProgress } from './learning-api.js';
export type * from './learning-api.js';
export interface ClientCache {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
}
export interface ClientOptions extends LearningOptions {
  approvedOrigins: readonly string[];
  /** Base for relative manifest URLs; defaults to the host document's baseURI. */
  baseUrl?: string;
  allowLocalHttp?: boolean;
  /** Host authorization belongs here. The existing loader still checks origins, sizes and hashes. */
  fetch?: typeof fetch;
  cache?: ClientCache;
  reducedMotion?: boolean;
  /**
   * `'auto'`: sound starts when the learner presses Play. The recorded voice when the lesson has one and its files can be reached, else a voice of the device,
   * else text only. `'recorded'`: recordings only. Omitted or `'none'`: silent until the learner chooses, as before.
   */
  voiceMode?: 'none' | 'recorded' | 'auto';
  /** Offer temporary freehand notes over the board. Off by default. */
  annotation?: boolean;
  /**
   * Presentation only (not a permission): `false` mounts the clean student player (essential controls); `true` adds
   * the optional tools the lesson really supports (speed, scene navigation, settings). Omitted keeps the
   * earlier single layout for existing hosts. New hosts should pass `false` and switch with `setAdvancedControls`.
   */
  showAdvancedControls?: boolean;
  /** Deprecated and ignored: questions are always a popup over the player; there is no panel under the board. Kept so existing hosts compile. */
  questionPopup?: boolean | { closable?: boolean };
  /**
   * Show the bottom-right "Tutor help" launcher (TV4-03): speed, explain again, next concept, plus the host commands you registered on
   * `commands`. Omitted or false: not shown, so existing embeds are unchanged.
   */
  tutorHelp?: boolean;
  /** Used for byte-loaded lessons; downloaded manifest assets use the verified loader. */
  resolveAsset?: (id: number, signal: AbortSignal) => Promise<Uint8Array | null>;
  /** Host command broker settings (ADR 0145), e.g. `{ timeoutMs: 20000 }`. */
  commands?: CommandBrokerOptions;
}
export type ClientSource = { bytes: Uint8Array } | { manifestUrl: string };
export interface ClientState {
  status: string;
  currentSeconds: number;
  durationSeconds: number;
  sceneId: number | null;
  rate: number;
  muted: boolean;
  voiceMode: 'none' | 'recorded' | 'tts';
}
export type ClientEventType = 'loading' | 'statechange' | 'ready' | 'play' | 'pause' | 'timeupdate'
  | 'progress' | 'learning' | 'scenechange' | 'interaction' | 'offer' | 'complete'
  | 'narrationstatus' | 'asseterror' | 'couplingrelease' | 'coupledready' | 'error';
export interface ClientEvent {
  type: ClientEventType;
  state: Readonly<ClientState>;
  /** Event payload; narrow before reading. For `learning` it is a `LearningEvent`. */
  detail: unknown;
}
export interface ClientHandle {
  load(source: ClientSource): Promise<void>;
  play(): void;
  pause(): void;
  seek(seconds: number): Promise<void>;
  /** Restarts at zero, ready and stopped. */
  restart(): Promise<void>;
  setRate(rate: number): void;
  setMuted(muted: boolean): void;
  setVoiceMode(mode: 'none' | 'recorded'): void;
  /** Show or hide the optional tools in place: no reload, no time or answer loss. Applies to the next lesson too. */
  setAdvancedControls(enabled: boolean): void;
  /** Last rendered position; reading state never advances the playback clock. */
  getState(): Readonly<ClientState>;
  /** The learner's position and answers as plain JSON, or null before a lesson is loaded. */
  getProgress(): LessonProgress | null;
  subscribe(listener: (event: ClientEvent) => void): () => void;
  /**
   * Host commands (ADR 0145, `@vession/player/commands`): register what your app implements and connect one handler.
   * Requests are sent only on an explicit student action; pending ones are cancelled on load() and destroy().
   */
  readonly commands: CommandBroker;
  destroy(): void;
}
