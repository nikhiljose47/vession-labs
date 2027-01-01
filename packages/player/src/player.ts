import { isBeam, isCircuit, QuestionKind, Region, SimTemplate, type IrLesson, type IrQuestion } from '@vession/protocol';
import { createGraphPreview } from './graph-preview.js';
import { buildRenderPlan, PlaybackController, PlayerStatus, spatialObjectShown, stateAtTick, SvgRenderer, type Camera, type CameraView, type PlaybackFrame, type SpatialMeshCache } from '@vession/runtime';
import { InteractionController } from './interaction.js';
import { installPinch } from './pinch.js';
import { AnnotationLayer } from './annotate.js';
import { createGeometryPreview } from './geometry-preview.js';
import type { AudioResolver, VoiceMode } from './narration.js';
import { LazyNarration } from './lazy-narration.js';
import { localVoice } from './local-voice.js';
import { LazyThreeControls } from './lazy-three-controls.js';
import { LazySpatialControls } from './lazy-spatial-controls.js';
import type * as Regions from '@vession/runtime/regions';
import type * as Particles from '@vession/runtime/particles';
import type * as Cloth from '@vession/runtime/cloth';
import type * as Coupling from '@vession/runtime/coupling';
import type * as Physics from '@vession/runtime/physics';
import type { MeshoptDecoderLike } from '@vession/runtime/meshopt';
import { ensureSimulationModule, ledger, prepareLesson, sampleObject, type GlbModel } from '@vession/runtime';
import { audienceOfSourceRefs, coachMarksOfSourceRefs, teachingIdsOfSourceRefs, Op, ObjectType, AssetKind, CLOTH2_MIME, PARTICLES2_MIME, SpatialGenerator, MESHOPT_MIMES, VessionError, type CborValue } from '@vession/protocol';
import type { ClientState } from './client-api.js';
import type { LearningEvent, LearningEventBody, LearningOptions, LessonProgress, ProgressStore } from './learning-api.js';
import { createLocalProgressStore, LearningLog, progressKey, readProgress } from './learning.js';
import { applyTheme, createLogo } from './theme.js';
import { AnswerTones } from './tones.js';
import { createQuestionView, createResultsView, QUESTION_CSS, type QuestionPhase, type QuestionView } from './question-view.js';
import { friendlyNarration, narrationFailed } from './friendly-error.js';
import { TutorHelp, TUTOR_CSS } from './tutor-menu.js';
import { createCommandBroker, type CommandBroker, type CommandContext } from './commands.js';

let nextPlayerId = 0;

export interface PlayerEnvironment {
  now(): number;
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(handle: number): void;
}

/**
 * What the player needs from an optional GPU adapter (the `@vession/gpu3d` package satisfies it). It is described here, and
 * supplied by the host through `PlayerOptions.loadGpu`, so a host that does not opt in never loads Three.js and the
 * student client bundle contains no GPU code.
 */
/** Absolute local joint rotations by joint name (see `@vession/runtime/world` `toBonePose`). Plain data; the player never interprets it. */
export interface BonePoseLike { bones: Record<string, [number, number, number, number]>; root?: [number, number, number] }
export interface GpuRendererLike {
  readonly canvas: HTMLCanvasElement;
  render(options: {
    spatial: NonNullable<PlaybackFrame['state']['spatial']>; tick: number; sceneKey: number; view: { yawTenths: number; pitchTenths: number } | null;
    reducedMotion?: boolean; board: { width: number; height: number }; plan: { width: number; height: number }; viewport: { scale: number; x: number; y: number };
    quality?: 'standard' | 'high'; sky?: TexImageSource | null; clipToBoard?: boolean;
  }): void;
  /** Optional (I06/I07): a host-computed pose for a skinned model asset; applied after the clip pose on the next render. */
  setBonePose?(asset: number, pose: BonePoseLike | null): void;
  setModelVariants?(map: ReadonlyMap<number, { asset: number; triangles: number } | null>): void;
  evictModel?(asset: number): void;
  preloadModels?(requests: readonly { asset: number; triangles: number; textured: boolean }[]): Promise<void>;
  /** Optional: load models and ready the GPU before they first appear. */
  prepare?(models: readonly { asset: number; triangles: number; textured: boolean; joints?: number }[]): Promise<void>;
  dispose(): void;
}
/** ADR 0080: structural shapes for the optional cached-deformation module (`@vession/runtime/deform`). The player never imports it; the host opts in with `loadDeform`. */
export interface DeformationSourceLike {
  has(asset: number): boolean;
  topology(asset: number): { meshId: string; vertexCount: number; indices: Uint16Array } | null;
  sample(asset: number, tick: number): { positions: Float32Array; normals: Float32Array } | null;
}
export interface DeformCacheLike { header: { meshId: string; frameCount: number; sampleRateHz: number; indexCount: number; vertexCount: number } }
export interface DeformModuleLike {
  parseDeformCache(bytes: Uint8Array): DeformCacheLike;
  DeformationRegistry: new () => DeformationSourceLike & { bind(asset: number, cache: DeformCacheLike, startTick?: number): void; dispose(): void };
}
/** ADR 0090: structural shapes for the optional live-cloth module (`@vession/runtime/cloth`). Independent of the cached-deformation module. */
export interface ClothSpecLike { meshId: string; durationTicks: number; digest: string; coupling?: 'scripted' | 'world'; version?: number; rig?: number; fallback?: string }
export type ClothInputResult = { ok: true } | { ok: false; reason: string };
export interface LiveClothSourceLike extends DeformationSourceLike {
  readonly triangles: number;
  bind(asset: number, spec: ClothSpecLike, startTick?: number): void;
  readonly profile?: { maxActive: number };
  /** AD09: only a cloth that follows rig bones needs these. */
  setScene?(spatial: NonNullable<PlaybackFrame['state']['spatial']>, sceneKey: number): void;
  bindModel?(asset: number, bytes: Uint8Array): void;
  setInput(asset: number, key: string, value: number | null): ClothInputResult;
  inputs(asset: number): { key: string; min: number; max: number }[];
  info(asset: number): { profile: string; resolution: number; substeps: number; iterations: number; step: number; overrides: string[] } | null;
  dispose(): void;
}
export interface ClothModuleLike {
  parseClothSpec(bytes: Uint8Array): ClothSpecLike;
  LiveClothRegistry: new (profile?: 'low-mobile' | 'standard-mobile' | 'desktop') => LiveClothSourceLike;
}
export interface GpuModuleLike {
  gpuAvailable(doc: Document): boolean;
  GpuSpatialRenderer: new (host: HTMLElement, options: {
    adaptive?: boolean; deformation?: DeformationSourceLike; media?: Pick<Particles.LiveParticleRegistry, 'owns' | 'groupsAt'>; resolveModel?: (assetIndex: number) => Promise<Uint8Array | null>; onModelChange?: () => void; onWarning?: (message: string) => void; onContextLost?: () => void; ktx2TranscoderPath?: string;
  }) => GpuRendererLike;
}

/**
 * ADR 0075 (experimental, host-driven): the world coordinator is reached only through this structural shape, so the player
 * never imports it. The host supplies `loadWorld` (like `loadGpu`); a host that omits it never downloads or starts the module.
 */
export interface WorldTransformLike { px: number; py: number; pz: number; qx: number; qy: number; qz: number; qw: number }
export interface WorldDriverLike {
  sync(tick: number): Readonly<Record<string, WorldTransformLike>>; dispose(): void;
  /** I11: a world that drives a cloth offers its vertices through the same renderer-neutral source, and takes its student input. */
  readonly deformation?: DeformationSourceLike; input?(key: string, value: number): { ok: true } | { ok: false; reason: string };
}
export interface WorldModuleLike { createDriver(): WorldDriverLike }

export interface PlayerOptions extends LearningOptions {
  /** Experimental, host-driven (ADR 0075): load the world coordinator. It is driven only by the PlaybackController's tick. */
  loadWorld?: () => Promise<WorldModuleLike>;
  /** Called with the committed world after every drawn frame, seek and restart once the world module is ready. */
  onWorld?: (world: Readonly<Record<string, WorldTransformLike>>, tick: number) => void;
  /** Opt in to GPU drawing of Pure 3D scenes: a loader for the adapter module. Absent, the vector picture is always used. */
  loadGpu?: () => Promise<GpuModuleLike>;
  /** AM12: initial rendering quality chosen by the host (see `chooseQuality`). Fidelity and GPU use only; never simulation. */
  quality?: { fidelity: 'standard' | 'high'; useGpu: boolean };
  /**
   * C02, opt-in: keep GPU-drawn 3D inside the board rectangle, as the vector picture already is, so a letterboxed stage
   * never shows 3D beside a split-screen panel. Default false (the earlier full-stage GPU drawing).
   */
  clipSpatialToBoard?: boolean;
  resolveModelAsset?: (assetId: number, signal?: AbortSignal) => Promise<Uint8Array | null>;
  /** Optional cached deformation (ADR 0080, capability `deformcache1`). Lessons with MODEL version 4 objects fetch their SHA-256-verified cache through `resolveModelAsset`; absent, they show a fitted box and an `asseterror`. */
  loadDeform?: () => Promise<DeformModuleLike>;
  /** Optional live cloth (ADR 0090, capability `cloth1`). Lessons whose MODEL version 4 object names a cloth spec (asset kind 5) fetch it through `resolveModelAsset`; absent, they show the fitted box and an asset error. Cached deformation never activates it. */
  loadCloth?: () => Promise<ClothModuleLike>;
  /** Optional live particles (ADR 0102, capability `particles1`). A MODEL version 4 object naming a particle declaration (asset kind 7) is fetched through
   *  `resolveModelAsset` and verified. Absent, a declared recording is shown if the declaration allows one, otherwise an `asseterror` and no particles. */
  loadParticles?: () => Promise<typeof Particles>;
  /** Optional lesson-declared coupling (ADR 0104, capability `coupling1`): rigid bodies, arms and a world-coupled cloth, from a verified asset of kind 8
   *  placed by a MODEL version 4 anchor. Absent, the lesson's own authored motion plays and an `asseterror` says the coupled world is not running. */
  loadCoupling?: () => Promise<typeof Coupling>;
  /** Optional live rigid and vehicle physics (ADR 0120, capability `physics1`): the runtime module and the host's Rapier. Neither is loaded for a
   *  lesson without a physics asset; without both, the lesson's recorded tracks play. Needs `resolveModelAsset`. */
  loadPhysics?: () => Promise<typeof Physics>;
  loadRapier?: () => Promise<unknown>;
  /** Optional region streaming (ADR 0100, capability `regions1`): only the current region's models and its neighbours' are fetched, at a level of detail
   *  that fits `regionProfile`, through `resolveModelAsset` and verified against the lesson's SHA-256. Absent, every model of the lesson loads as usual. */
  loadRegions?: () => Promise<typeof Regions>;
  /** AD13 (ADR 0113, capability `meshopt1`): the host's meshopt decoder, loaded only for a compressed model. A lesson that needs it
   *  is refused when this or `resolveModelAsset` is absent: its geometry is never replaced by boxes. */
  loadMeshopt?: () => Promise<MeshoptDecoderLike>;
  /** AD13 (capability `ktx2tex1`): where the host serves Three.js's Basis transcoder (`examples/jsm/libs/basis/`). A lesson that
   *  needs it is refused without this, `loadGpu` and `resolveModelAsset`. */
  ktx2TranscoderPath?: string;
  regionProfile?: Regions.RegionProfileId;
  /** Solver profile for live cloth, pinned for this player's lifetime so a replay is deterministic. Default `standard-mobile`. Unmeasured provisional budgets. */
  clothProfile?: 'low-mobile' | 'standard-mobile' | 'desktop';
  /** Overrides the operating system motion preference when specified. */
  reducedMotion?: boolean;
  resolveAudioAsset?: AudioResolver;
  /** Offer temporary freehand notes over the board (pointer only; never saved). Off by default. */
  annotation?: boolean;
  /**
   * Presentation only, never permission. `false`: the clean student player (essential controls; no speed,
   * scene navigation or settings in the DOM). `true`: the same player with those optional tools. Omitted: the earlier
   * single layout, unchanged, for existing hosts. Lesson interactions and questions are always present.
   */
  showAdvancedControls?: boolean;
  /**
   * Start the sound when the learner presses Play: the recorded voice when the lesson has one, else a voice of this device in the lesson's language. With
   * neither, the lesson plays as text with no message. A choice by the learner always wins. Omitted: no sound until it is chosen, as before.
   */
  autoVoice?: boolean;
  /**
   * Deprecated and ignored: questions are always shown as a white rounded popup over the player (about 90% on every side, board dimmed),
   * and there is no question panel under the board. A non-blocking question has a close button and Escape (closing never answers it);
   * a blocking one is left by answering or by Continue. The option is kept only so existing hosts still compile.
   */
  questionPopup?: boolean | { closable?: boolean };
  /**
   * Show the bottom-right "Tutor help" launcher and its menu (Teacher V4, TV4-03). Omitted: not shown, so existing embeds are unchanged.
   * The menu offers local actions (speed, explain again, next concept) and the host commands registered on `broker` (ADR 0145).
   * `courseId`/`subjectId` never come from here: the host sets them on the broker.
   */
  /** Show the Tutor help menu. Pass `{}` for the local actions only (no host app), or `{ broker }` to add the app's registered commands. */
  tutorHelp?: { broker?: CommandBroker };
  /** Optional scheduler makes the UI easy to host in apps with their own frame lifecycle. */
  environment?: PlayerEnvironment;
  /** Host container to fullscreen when the transport is outside the player root. */
  fullscreenTarget?: HTMLElement;
  /** Host-owned asset bytes keyed by validated protocol asset id; never receives lesson URLs. */
  resolveImageAsset?: (assetId: number) => Promise<Uint8Array | ArrayBuffer | Blob | null>;
}

export interface PlayerTimeEvent {
  lessonId: string;
  revision: number;
  currentTick: number;
  totalTicks: number;
}

export interface VerifiedImageBytes { bytes: Uint8Array; mime: string; width: number; height: number }

/** Verify bytes against the protocol descriptor before creating a browser object URL. */
export async function verifyImageBytes(asset: IrLesson['assets'][number], strings: readonly string[], bytes: Uint8Array, digest: (bytes: Uint8Array) => Promise<Uint8Array>): Promise<VerifiedImageBytes> {
  const mime = strings[asset.mimeStringId] ?? '';
  if (asset.kind !== 1 || bytes.byteLength !== asset.sizeBytes || bytes.byteLength > 5_000_000) throw new Error('Image byte size or asset kind is invalid');
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mime) || !matchesImageSignature(bytes, mime)) throw new Error('Image MIME does not match supported image bytes');
  if (!equalBytes(await digest(bytes), asset.sha256)) throw new Error('Image SHA-256 does not match its descriptor');
  if (!Number.isSafeInteger(asset.width) || !Number.isSafeInteger(asset.height) || asset.width <= 0 || asset.height <= 0 || asset.width * asset.height > 16_000_000) throw new Error('Image pixel dimensions exceed limits');
  return { bytes, mime, width: asset.width, height: asset.height };
}

export interface PlayerSceneEvent { sceneId: number; sceneIndex: number }

/** Native, framework-independent UI for one already-decoded lesson. */
let advancedPanelCount = 0;

/** Nodes the portable chrome moves in and out of the document. Built once; never re-created on a mode change. */
interface ChromeParts {
  heading: HTMLElement; reading: HTMLElement; controls: HTMLElement; timeline: HTMLElement; main: HTMLElement; narrationStatus: HTMLElement;
  mute: HTMLButtonElement; fullscreen: HTMLButtonElement; settings: HTMLButtonElement; resetCamera: HTMLButtonElement;
  zoomIn: HTMLButtonElement; zoomOut: HTMLButtonElement; rateLabel: HTMLElement; voiceLabel: HTMLElement; volumeLabel: HTMLElement;
  restart: HTMLButtonElement; sound: HTMLButtonElement; cc: HTMLButtonElement;
  body: HTMLElement; track: HTMLElement; spacer: HTMLElement; voiceSelect: HTMLSelectElement;
  hasCaptions: boolean; hasAudio: boolean; has3d: boolean; logo: HTMLImageElement | null;
  iconsPainted: boolean;
}

/** One small stroke-icon set, built with DOM calls (never markup strings) so it is CSP-safe and the same everywhere. */
const ICON_PATHS: Record<string, { d: string; fill?: boolean }> = {
  play: { d: 'M8 5v14l11-7z', fill: true },
  pause: { d: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', fill: true },
  restart: { d: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5' },
  sound: { d: 'M4 9.5v5h4l5 4v-13l-5 4zM16.5 9a4 4 0 0 1 0 6' },
  muted: { d: 'M4 9.5v5h4l5 4v-13l-5 4zM17 9.5l5 5M22 9.5l-5 5' },
  cc: { d: 'M3.5 6h17v12h-17zM10.5 10.2a2 2 0 1 0 0 3.6M17 10.2a2 2 0 1 0 0 3.6' },
  fullscreen: { d: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5' },
  settings: { d: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5' },
  previous: { d: 'M6 5v14M19 5v14L9 12z' },
  next: { d: 'M18 5v14M5 5v14l10-7z' },
};

function makeIcon(doc: Document, name: string): SVGSVGElement {
  const spec = ICON_PATHS[name]!;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'vp-svg');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', spec.d);
  if (spec.fill) { path.setAttribute('fill', 'currentColor'); path.setAttribute('stroke', 'none'); } else {
    path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  }
  svg.append(path);
  return svg;
}

export class VessionPlayer {
  private readonly instanceId = ++nextPlayerId;
  private readonly readingText: HTMLElement;
  private readingSignature = '';
  private readonly three: LazyThreeControls;
  private readonly spatialControls: LazySpatialControls;
  private readonly spatialMeshes: SpatialMeshCache = new Map();
  private readonly spatialModels = new Map<number, GlbModel>();
  /** Optional GPU adapter for Pure 3D (ADR 0065): loaded on first use, never for a lesson without it. */
  private gpu: GpuRendererLike | null = null;
  private readonly skies = new Map<number, HTMLImageElement | null>();
  private readonly loadGpu: PlayerOptions['loadGpu'];
  private readonly loadWorld: PlayerOptions['loadWorld'];
  private readonly onWorld: PlayerOptions['onWorld'];
  private world: WorldDriverLike | null = null;
  private worldState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private readonly clipSpatialToBoard: boolean;
  private gpuState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  /** True while 3D assets are being readied: playback waits (buffers) so nothing pops in or stalls later. */
  private preparing = false;
  private prepareTimer = 0;
  private lastClockMs = 0;
  private readonly interaction: InteractionController;
  private interactionFrame: PlaybackFrame | null = null;
  private tutor: TutorHelp | null = null;
  private readonly models = new Map<number, CborValue>();
  private readonly pendingModels = new Set<number>();
  private readonly modelResolver: PlayerOptions['resolveModelAsset'];
  private readonly loadDeform: PlayerOptions['loadDeform'];
  private readonly loadCloth: PlayerOptions['loadCloth'];
  private readonly loadParticles: PlayerOptions['loadParticles'];
  private particles: Particles.LiveParticleRegistry | null = null;
  private readonly loadCoupling: PlayerOptions['loadCoupling'];
  private loadPhysics: PlayerOptions['loadPhysics'];
  private loadRapier: PlayerOptions['loadRapier'];
  /** The one coupled world of the scene on screen; released when the scene changes. */
  private coupling: { sceneId: PlaybackFrame['sceneId']; world: Coupling.LessonCoupling | Physics.LessonPhysics | null; reported: boolean; /** releases already announced, so replaying them is silent */ announced: Set<string> } | null = null;
  private readonly particleState = new Map<number, 'loading' | 'ready' | 'failed'>();
  private readonly mediaSource: Pick<Particles.LiveParticleRegistry, 'owns' | 'groupsAt'> = {
    owns: (a) => this.particles?.owns(a) ?? false,
    groupsAt: (t, o) => this.particles?.groupsAt(t, o) ?? [],
  };
  private loadRegions: PlayerOptions['loadRegions'];
  private loadMeshopt: PlayerOptions['loadMeshopt'];
  private ktx2TranscoderPath: string | undefined;
  private regionProfile: Regions.RegionProfileId = 'standard-mobile';
  private regionBusy = false;
  private regionRun = 0;
  private readonly regionEvictions = new Set<number>();
  private regionTextured: Set<number> | null = null;
  private regions: { module: typeof Regions; declaration: Regions.RegionDeclaration; residency: Regions.RegionResidency<Uint8Array> } | null = null;
  private regionState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  private regionVariants: Map<number, { asset: number; triangles: number } | null> | null = null;
  private readonly regionBytes = new Map<number, Uint8Array>();
  private regionView: readonly [number, number, number] | null = null;
  private readonly clothProfile: NonNullable<PlayerOptions['clothProfile']>;
  private clothRegistry: LiveClothSourceLike | null = null;
  private readonly clothState = new Map<number, 'loading' | 'ready' | 'failed'>();
  /** Cloth assets whose vertices come from the host's world coordinator (spec `coupling: 'world'`). */
  private readonly coupledCloth = new Set<number>();
  private deformRegistry: (DeformationSourceLike & { bind(asset: number, cache: DeformCacheLike, startTick?: number): void; dispose(): void }) | null = null;
  private readonly deformState = new Map<number, 'loading' | 'ready' | 'failed'>();
  /** Stable proxy handed to the GPU adapter; resolves to the registry once caches are bound. */
  private readonly deformSource: DeformationSourceLike = {
    has: (a) => (this.deformRegistry?.has(a) ?? false) || (this.clothRegistry?.has(a) ?? false) || (this.world?.deformation?.has(a) ?? false) || (this.coupling?.world?.deformation?.has(a) ?? false),
    topology: (a) => this.deformRegistry?.topology(a) ?? this.clothRegistry?.topology(a) ?? this.world?.deformation?.topology(a) ?? this.coupling?.world?.deformation?.topology(a) ?? null,
    sample: (a, t) => this.deformRegistry?.sample(a, t) ?? this.clothRegistry?.sample(a, t) ?? this.world?.deformation?.sample(a, t) ?? this.coupling?.world?.deformation?.sample(a, t) ?? null,
  };
  private readonly motionPreference: MediaQueryList | null;
  private readonly reducedMotionOverride: boolean | undefined;
  private readonly narration: LazyNarration;
  private readonly voiceSelect: HTMLSelectElement;
  private readonly muteButton: HTMLButtonElement;
  private muted = false;
  private voiceMode: VoiceMode = 'none';
  /** Sound may still start by itself (`autoVoice`); false as soon as anyone chooses. */
  private autoVoice = false;
  private speaks = false;
  private canRecord = false;
  private unlocked = false;
  private stateSignature = '';
  readonly controller: PlaybackController;
  private readonly window: Window;
  private readonly root: HTMLElement;
  private readonly fullscreenTarget: HTMLElement;
  private readonly stage: HTMLElement;
  // Optional branch offers (ADR 0130): one top-right button while an offer is open, and close, continue and progress while its scene plays.
  private readonly offerOpen: HTMLButtonElement;
  private readonly offerClose: HTMLButtonElement;
  private readonly offerContinue: HTMLButtonElement;
  private readonly offerBar: HTMLElement;
  private readonly offerFill: HTMLElement;
  private readonly offerTime: HTMLElement;
  private offerOrigin: HTMLElement | null = null;
  private readonly renderer: SvgRenderer;
  private readonly environment: PlayerEnvironment;
  private readonly playButton: HTMLButtonElement;
  private readonly previousButton: HTMLButtonElement;
  private readonly nextButton: HTMLButtonElement;
  private readonly seekBar: HTMLInputElement;
  private readonly rateSelect: HTMLSelectElement;
  private readonly captionsToggle: HTMLInputElement;
  private readonly advanced: HTMLDivElement;
  private readonly onOutsidePointer: (event: Event) => void;
  private readonly timeLabel: HTMLElement;
  private readonly statusLabel: HTMLElement;
  private readonly caption: HTMLElement;
  private readonly assessment: HTMLElement;
  /** One button over the board: return from an explanation, or reopen a question closed without answering. */
  private readonly dock: HTMLElement;
  private readonly marks: HTMLElement;
  private readonly notice: HTMLElement;
  private noticeKind = '';
  private frameFailures = 0;
  private autoContinue: boolean | number = true;
  private readonly autoContinueLabel: HTMLLabelElement;
  private readonly log: LearningLog;
  private readonly tones: AnswerTones | null;
  private readonly nextLesson: LearningOptions['nextLesson'];
  private readonly progressStore: ProgressStore | null;
  /** False until saved progress has been read, so an early save can never overwrite it. */
  private progressReady = false;
  private lastSave = 0;
  private readonly simulationPanel: HTMLElement;
  private readonly simulationInputs = new Map<string, HTMLInputElement>();
  private readonly simulationNumberInputs = new Map<string, HTMLInputElement>();
  private readonly geometryPreviews = new Map<number, NonNullable<ReturnType<typeof createGeometryPreview>>>();
  private readonly graphPreviews = new Map<number, NonNullable<ReturnType<typeof createGraphPreview>>>();
  private assessmentSignature = '';
  private readonly answerSelections = new Map<number, number[]>();
  private simulationSignature = '';
  private readonly objectUrls = new Set<string>();
  private readonly pendingImageUrls = new Set<string>();
  private readonly requestedImages = new Set<number>();
  private readonly imageResolver: PlayerOptions['resolveImageAsset'];
  private readonly resolvedImages = new Map<number, string>();
  private readonly resizeObserver: ResizeObserver | null;
  private frameHandle: number | null = null;
  private destroyed = false;
  private seekingControl = false;
  private lastTimeUpdate = -Infinity;
  private lastSceneId: number | null = null;
  private lastCaptionKey: string | null = null;
  private completionSent = false;
  private readonly cameraOverrides = new Map<number, CameraView | null>();
  private disposePinch: (() => void) | undefined;
  private annotation: AnnotationLayer | undefined;
  private diagramScale = 1;
  private readonly cameraResetRefs = new Map<number, Camera | undefined>();
  /** Portable chrome (see `showAdvancedControls`). `legacy` keeps the original layout; the others re-mount nodes in place. */
  private chrome: 'legacy' | 'simple' | 'advanced' = 'legacy';
  private parts!: ChromeParts;
  private closeSettings: () => void = () => undefined;

  constructor(private readonly host: HTMLElement, private readonly lesson: IrLesson, options: PlayerOptions = {}) {
    const win = host.ownerDocument.defaultView;
    if (!win) throw new Error('VessionPlayer needs a live browser document');
    this.window = win;
    this.reducedMotionOverride = options.reducedMotion;
    this.motionPreference = typeof win.matchMedia === 'function' ? win.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.motionPreference?.addEventListener('change', this.onMotionPreferenceChange);
    this.environment = options.environment ?? {
      now: () => win.performance.now(),
      requestFrame: (callback) => win.requestAnimationFrame(callback),
      cancelFrame: (handle) => win.cancelAnimationFrame(handle),
    };
    this.controller = new PlaybackController(lesson);
    this.modelResolver = options.resolveModelAsset; this.loadDeform = options.loadDeform; this.loadCloth = options.loadCloth; this.loadParticles = options.loadParticles; this.loadCoupling = options.loadCoupling; this.loadPhysics = options.loadPhysics; this.loadRapier = options.loadRapier; this.clothProfile = options.clothProfile ?? 'standard-mobile';
    this.loadRegions = options.loadRegions;
    this.loadMeshopt = options.loadMeshopt;
    if (lesson.metadata.requiredCapabilities.includes('ktx2tex1')) {
      if (!(options.ktx2TranscoderPath && options.loadGpu && options.resolveModelAsset)) {
        throw new VessionError('UNSUPPORTED_CAPABILITY', '/metadata/requiredCapabilities', 'this lesson has compressed textures and this host cannot decode them');
      }
      this.ktx2TranscoderPath = options.ktx2TranscoderPath;
    }
    if (lesson.metadata.requiredCapabilities.includes('meshopt1') && !(options.loadMeshopt && options.resolveModelAsset)) {
      throw new VessionError('UNSUPPORTED_CAPABILITY', '/metadata/requiredCapabilities', 'this lesson has compressed models and this host cannot decode them');
    }
    this.regionProfile = options.regionProfile ?? (host.ownerDocument.defaultView?.matchMedia?.('(pointer: coarse)').matches ? 'standard-mobile' : 'desktop');
    this.loadGpu = options.loadGpu;
    this.loadWorld = options.loadWorld;
    this.onWorld = options.onWorld;
    this.clipSpatialToBoard = options.clipSpatialToBoard === true;
    this.three = new LazyThreeControls(host.ownerDocument, () => {
      this.draw(this.controller.frame(this.nowMs()));
    });
    this.spatialControls = new LazySpatialControls(host.ownerDocument, () => this.drawCurrent());
    if (options.quality) this.spatialControls.applyQuality(options.quality.fidelity, options.quality.useGpu);
    this.narration = new LazyNarration(host.ownerDocument, lesson, options.resolveAudioAsset, (message) => {
      narrationStatus.textContent = friendlyNarration(message);
      if (narrationFailed(message)) this.showNotice('narration', 'No sound for this part', friendlyNarration(message), 'Continue without sound', () => this.setVoiceMode('none'));
      else if (this.noticeKind === 'narration') this.hideNotice();
      this.dispatch('narrationstatus', { message });
    }, (active) => {
      if (this.destroyed) return;
      this.controller.setBuffering(active, this.nowMs());
      this.updateControls();
      if (active) this.cancelFrame();
      else this.scheduleFrame();
    }, () => this.pause());
    this.imageResolver = options.resolveImageAsset;

    this.root = host.ownerDocument.createElement('section');
    this.fullscreenTarget = options.fullscreenTarget ?? this.root;
    this.root.className = 'vession-player';
    this.root.tabIndex = 0;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', lesson.metadata.title || 'Lesson player');
    this.root.append(this.createStyles());

    const heading = host.ownerDocument.createElement('h2');
    heading.className = 'vp-title';
    heading.textContent = lesson.metadata.title;
    this.root.append(heading);

    this.stage = host.ownerDocument.createElement('div');
    this.stage.className = 'vp-stage';
    this.stage.setAttribute('role', 'group');
    this.stage.setAttribute('aria-label', 'Lesson board');
    this.root.append(this.stage);
    this.offerOpen = this.button('', 'Open optional example'); this.offerOpen.className = 'vp-offer vp-offer-open'; this.offerOpen.hidden = true;
    this.offerOpen.append(this.globeIcon());
    this.offerClose = this.button('×', 'Close the example and return to the lesson'); this.offerClose.className = 'vp-offer vp-offer-close'; this.offerClose.hidden = true;
    this.offerContinue = this.button('Continue lesson', 'Continue the lesson where it stopped'); this.offerContinue.className = 'vp-offer vp-offer-continue'; this.offerContinue.hidden = true;
    this.offerBar = host.ownerDocument.createElement('div'); this.offerBar.className = 'vp-offer-bar'; this.offerBar.hidden = true;
    this.offerBar.setAttribute('role', 'progressbar'); this.offerBar.setAttribute('aria-label', 'Example progress'); this.offerBar.setAttribute('aria-valuemin', '0'); this.offerBar.setAttribute('aria-valuemax', '100');
    this.offerFill = host.ownerDocument.createElement('span'); this.offerBar.append(this.offerFill);
    this.offerTime = host.ownerDocument.createElement('span'); this.offerTime.className = 'vp-offer-time'; this.offerTime.hidden = true;
    this.offerOpen.addEventListener('click', () => this.onOfferOpen());
    this.offerClose.addEventListener('click', () => this.onOfferExit('closed'));
    this.offerContinue.addEventListener('click', () => this.onOfferExit('continued'));
    this.stage.addEventListener('keydown', (event) => { if (event.key === 'Escape' && this.controller.offerActive) { event.preventDefault(); event.stopPropagation(); this.onOfferExit('closed'); } });
    // Only a lesson that contains offers gets the two reserved rows (top right above the board, bottom right below it), so the board never jumps and
    // nothing overlaps the title or the character; every other lesson keeps its earlier layout.
    if (lesson.scenes.some((s) => s.events.some((e) => e.opcode === Op.OFFER))) {
      const top = host.ownerDocument.createElement('div'), bottom = host.ownerDocument.createElement('div');
      top.className = 'vp-offer-row vp-offer-top'; bottom.className = 'vp-offer-row vp-offer-bottom';
      top.append(this.offerOpen, this.offerClose); bottom.append(this.offerTime, this.offerContinue);
      this.stage.before(top); this.stage.after(bottom);
    }
    this.stage.append(this.offerBar);
    const reading = host.ownerDocument.createElement('details');
    reading.className = 'vp-reading';
    const readingSummary = host.ownerDocument.createElement('summary');
    readingSummary.textContent = 'Read board text';
    this.readingText = host.ownerDocument.createElement('div');
    reading.append(readingSummary, this.readingText);
    this.root.append(reading);
    this.root.append(this.three.node);
    this.root.append(this.spatialControls.node);
    this.renderer = new SvgRenderer(this.stage, host.ownerDocument);
    this.interaction = new InteractionController({
      stage: this.stage,
      controlsContainer: this.root,
      text: (id) => this.lesson.strings[id] ?? '',
      position: (id) => {
        const g = this.interactionFrame?.state.objects.get(id)?.geom;
        return Array.isArray(g) && typeof g[0] === 'number' && typeof g[1] === 'number' ? [g[0], g[1]] : null;
      },
      geometry: (id) => {
        const g = this.interactionFrame?.state.objects.get(id)?.geom;
        return Array.isArray(g) ? g : null;
      },
      orientation: (id) => {
        const frame = this.interactionFrame;
        const object = frame?.state.objects.get(id);
        return this.three.orientations.get(id) ?? (frame && object ? sampleObject(frame.state, object, frame.sceneTick).motion.orientation : [0, 0]);
      },
      simVariable: (simId, varId) => {
        const sim = this.lesson.simulations.find((s) => s.id === simId);
        const variable = sim?.variables.find((v) => v.varId === varId);
        if (!variable) return null;
        const run = this.interactionFrame?.state.simulations.get(simId);
        return {
          minMilli: variable.minMilli, maxMilli: variable.maxMilli, stepMilli: variable.stepMilli,
          valueMilli: run?.values.get(varId) ?? variable.initialMilli,
        };
      },
      setSimVariable: (simId, varId, valueMilli) => {
        const changed = this.controller.setSimulationVariable(simId, varId, valueMilli, this.nowMs());
        if (changed) this.drawCurrent();
        return changed;
      },
      setOrientation: (id, value) => {
        if (value) this.three.orientations.set(id, value); else this.three.orientations.delete(id);
        this.drawCurrent();
      },
      resolved: (descriptor, how) => {
        this.dispatch('interaction', { interactionId: descriptor.id, how });
        this.onInteractionResolved(descriptor.flags);
      },
    });

    this.simulationPanel = host.ownerDocument.createElement('section');
    this.simulationPanel.className = 'vp-simulations';
    this.simulationPanel.setAttribute('aria-label', 'Interactive simulations');
    this.simulationPanel.hidden = true;
    this.root.append(this.simulationPanel);

    this.assessment = host.ownerDocument.createElement('section');
    this.assessment.className = 'vp-assessment';
    this.assessment.addEventListener('keydown', this.onQuestionKey);
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) this.assessment.addEventListener(type, this.onQuestionActivity, { passive: true });
    this.autoContinue = typeof options.autoContinue === 'number' ? Math.max(3, Math.min(60, options.autoContinue || 3)) : options.autoContinue !== false;
    this.tones = options.sounds === true ? new AnswerTones(win) : null;
    this.nextLesson = options.nextLesson;
    this.progressStore = options.progress === 'local' ? createLocalProgressStore() : options.progress ?? null;
    this.log = new LearningLog(lesson, this.controller.timeline.entries, this.controller.totalTicks, (event) => this.learning(event));
    applyTheme(this.root, options.theme);
    this.dock = host.ownerDocument.createElement('div');
    this.dock.className = 'vp-dock';
    this.stage.append(this.dock);
    this.notice = host.ownerDocument.createElement('div');
    this.notice.className = 'vp-notice';
    this.notice.setAttribute('role', 'alert');
    this.notice.hidden = true;
    this.root.append(this.notice);
    this.assessment.setAttribute('aria-label', 'Lesson questions');
    this.root.append(this.assessment);

    this.caption = host.ownerDocument.createElement('p');
    this.caption.className = 'vp-caption';
    this.caption.setAttribute('aria-live', 'polite');
    this.caption.setAttribute('aria-atomic', 'true');
    this.caption.textContent = '';
    this.root.append(this.caption);

    const captionLabel = host.ownerDocument.createElement('label');
    captionLabel.className = 'vp-caption-toggle';
    this.captionsToggle = host.ownerDocument.createElement('input');
    this.captionsToggle.type = 'checkbox';
    // ADR 0130: a lesson authored with subtitles Off carries the ordinary source reference `vession:captions=off`; viewers can still switch captions on.
    this.captionsToggle.checked = !lesson.metadata.sourceRefs.includes('vession:captions=off');
    captionLabel.append(this.captionsToggle, host.ownerDocument.createTextNode(' Captions'));

    const controls = host.ownerDocument.createElement('div');
    controls.className = 'vp-controls';
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', 'Playback controls');

    this.playButton = this.button('Play', 'Play lesson');
    this.previousButton = this.button('Previous scene', 'Go to previous scene');
    this.nextButton = this.button('Next scene', 'Go to next scene');
    const resetCamera = this.button('Reset view', 'Reset camera view');
    const fullscreen = this.button('Full screen', 'Toggle full screen');

    this.timeLabel = host.ownerDocument.createElement('output');
    this.timeLabel.className = 'vp-time';
    this.timeLabel.setAttribute('aria-live', 'off');
    this.seekBar = host.ownerDocument.createElement('input');
    this.seekBar.className = 'vp-seek';
    this.seekBar.type = 'range';
    this.seekBar.min = '0';
    this.seekBar.max = String(this.controller.totalTicks);
    this.seekBar.step = '0.1';
    this.seekBar.value = '0';
    this.seekBar.setAttribute('aria-label', 'Lesson position');

    const rateLabel = host.ownerDocument.createElement('label');
    rateLabel.className = 'vp-rate-label';
    rateLabel.append(host.ownerDocument.createTextNode('Speed '));
    this.rateSelect = host.ownerDocument.createElement('select');
    this.rateSelect.setAttribute('aria-label', 'Playback speed');
    for (const rate of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
      const option = host.ownerDocument.createElement('option');
      option.value = String(rate);
      option.textContent = `${rate}×`;
      if (rate === 1) option.selected = true;
      this.rateSelect.append(option);
    }
    rateLabel.append(this.rateSelect);

    this.statusLabel = host.ownerDocument.createElement('span');
    this.statusLabel.className = 'vp-status';
    this.statusLabel.setAttribute('role', 'status');
    this.statusLabel.textContent = 'Ready';
    const voiceLabel = host.ownerDocument.createElement('label');
    voiceLabel.textContent = 'Narration ';
    const voice = host.ownerDocument.createElement('select');
    this.voiceSelect = voice;
    for (const [value, text] of [['none', 'Text only'], ['recorded', 'Recorded voice'], ['tts', 'Local voice']]) {
      const option = host.ownerDocument.createElement('option');
      option.value = value!;
      option.textContent = text!;
      voice.append(option);
    }
    voice.addEventListener('change', () => {
      this.setVoiceMode(voice.value as VoiceMode);
      narrationStatus.textContent = voice.value === 'none' ? 'Text-only mode.' : '';
      this.drawCurrent();
    });
    voiceLabel.append(voice);
    const mute = this.button('Mute', 'Mute narration');
    this.muteButton = mute;
    mute.addEventListener('click', () => this.setMuted(!this.muted));
    const volume = host.ownerDocument.createElement('input');
    volume.type = 'range';
    volume.min = '0'; volume.max = '1'; volume.step = '.05'; volume.value = '1';
    volume.setAttribute('aria-label', 'Narration volume');
    volume.addEventListener('input', () => this.narration.setVolume(Number(volume.value)));
    const volumeLabel = host.ownerDocument.createElement('label');
    volumeLabel.append(host.ownerDocument.createTextNode('Volume '), volume);
    const narrationStatus = host.ownerDocument.createElement('p');
    narrationStatus.setAttribute('role', 'status');
    // One shared layout for every host: timeline, the everyday buttons, and a collapsed "Settings" panel
    // for the rest. Restart and the ten-second skips were removed (seek bar, arrow keys and Play-after-end cover them).
    const group = (className: string, label: string): HTMLDivElement => {
      const node = host.ownerDocument.createElement('div');
      node.className = className;
      node.setAttribute('role', 'group');
      node.setAttribute('aria-label', label);
      return node;
    };
    const timeline = group('vp-timeline', 'Timeline');
    const track = host.ownerDocument.createElement('div');
    track.className = 'vp-track';
    this.marks = host.ownerDocument.createElement('span');
    this.marks.className = 'vp-marks';
    this.marks.setAttribute('aria-hidden', 'true');
    track.append(this.seekBar, this.marks);
    timeline.append(track, this.timeLabel);
    const main = group('vp-main', 'Playback');
    const settings = this.button('Settings', 'Show advanced settings');
    settings.setAttribute('aria-expanded', 'false');
    this.advanced = group('vp-advanced', 'Advanced settings');
    this.advanced.id = `vp-advanced-${++advancedPanelCount}`;
    this.advanced.hidden = true;
    settings.setAttribute('aria-controls', this.advanced.id);
    const setOpen = (open: boolean): void => {
      this.advanced.hidden = !open;
      settings.setAttribute('aria-expanded', String(open));
      settings.setAttribute('aria-label', open ? 'Hide advanced settings' : 'Show advanced settings');
      settings.title = this.chrome === 'legacy' ? '' : (open ? 'Close settings' : 'Settings');
    };
    this.closeSettings = () => setOpen(false);
    settings.addEventListener('click', () => setOpen(this.advanced.hidden));
    // A popup: Escape or a click outside the panel closes it; Escape returns focus to the Settings button.
    this.advanced.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); settings.focus(); }
    });
    this.onOutsidePointer = (event: Event): void => {
      if (this.advanced.hidden) return;
      const target = event.target as Node | null;
      if (target && !this.advanced.contains(target) && !settings.contains(target)) setOpen(false);
    };
    host.ownerDocument.addEventListener('pointerdown', this.onOutsidePointer);
    main.append(this.previousButton, this.playButton, this.nextButton, mute, fullscreen, settings);
    this.advanced.append(rateLabel, voiceLabel, volumeLabel, captionLabel, resetCamera);
    for (const b of [this.previousButton, this.playButton, this.nextButton, mute, fullscreen, settings, resetCamera]) b.classList.add('vp-icon');
    controls.append(timeline, main, this.advanced);
    this.root.append(narrationStatus);
    // Controls sit directly under the board (video-player order); the status line follows them.
    this.stage.after(controls, this.statusLabel);
    host.append(this.root);

    this.playButton.addEventListener('click', this.onPlayClick);
    this.previousButton.addEventListener('click', () => this.seekScene(-1));
    this.nextButton.addEventListener('click', () => this.seekScene(1));
    fullscreen.addEventListener('click', this.onFullscreen);
    resetCamera.addEventListener('click', this.onCameraReset);
    const zoomIn = this.button('Zoom in', 'Zoom diagram in');
    const zoomOut = this.button('Zoom out', 'Zoom diagram out');
    zoomIn.addEventListener('click', () => this.zoomDiagram(1.25));
    zoomOut.addEventListener('click', () => this.zoomDiagram(.8));
    this.advanced.append(zoomOut, zoomIn);
    this.disposePinch = installPinch(this.stage, ratio => this.zoomDiagram(ratio),
      () => !this.destroyed && !this.annotation?.active && this.controller.activeInteractionId === null && this.controller.status !== PlayerStatus.SEEKING,
      { by: (dx, dy) => this.panDiagram(dx, dy), available: () => this.zoomed() });
    if (options.annotation) {
      this.annotation = new AnnotationLayer(this.stage, (text, label) => this.button(text, label));
      this.advanced.append(...this.annotation.controls);
    }
    // Portable chrome: every optional node exists once; `applyChrome` mounts only what the mode and the lesson's real data allow.
    const hasCaptions = lesson.narration.some((cue) => (lesson.strings[cue.textStringId] ?? '').trim() !== '');
    const restart = this.button('', 'Restart lesson');
    restart.addEventListener('click', this.onRestart);
    const sound = this.button('', 'Narration sound');
    const cc = this.button('', 'Captions');
    const spacer = host.ownerDocument.createElement('span');
    spacer.className = 'vp-spacer';
    this.parts = {
      heading, reading, controls, timeline, main, narrationStatus, mute, fullscreen, settings, resetCamera, zoomIn, zoomOut,
      rateLabel, voiceLabel, volumeLabel, restart, sound, cc, body: host.ownerDocument.createElement('div'), track,
      spacer, voiceSelect: voice, hasCaptions, hasAudio: lesson.assets.some((asset) => asset.kind === 2),
      has3d: lesson.metadata.requiredCapabilities.some((capability) => /3d|spatial|solids|model|rig|assembl/i.test(capability)),
      logo: null, iconsPainted: false,
    };
    this.parts.body.className = 'vp-body';
    sound.addEventListener('click', this.onSoundClick);
    cc.addEventListener('click', () => { this.captionsToggle.checked = !this.captionsToggle.checked; this.onCaptionsToggle(); this.updateControls(); });
    this.captionsToggle.addEventListener('change', this.onCaptionsToggle);
    // The learner's own switch, in Settings, for a lesson that has questions.
    this.autoContinueLabel = host.ownerDocument.createElement('label');
    const auto = host.ownerDocument.createElement('input');
    auto.type = 'checkbox';
    auto.checked = this.autoContinue !== false;
    const chosen = this.autoContinue === false ? true : this.autoContinue;
    auto.addEventListener('change', () => { this.autoContinue = auto.checked ? chosen : false; });
    this.autoContinueLabel.append(auto, host.ownerDocument.createTextNode(' Continue automatically after a right answer'));
    if (this.log.questions.length > 0) this.advanced.append(this.autoContinueLabel);
    this.parts.logo = createLogo(host.ownerDocument, options.theme?.logo);
    if (this.parts.logo) this.parts.main.append(this.parts.logo);
    if (options.reducedMotion === true) this.root.classList.add('vp-reduced-motion');
    this.autoVoice = options.autoVoice === true;
    this.canRecord = this.parts.hasAudio && Boolean(options.resolveAudioAsset);
    this.speaks = this.autoVoice && this.parts.hasCaptions && Boolean(this.speechEngine());
    if (this.speaks) { this.speechEngine()!.getVoices(); this.speechEngine()!.addEventListener?.('voiceschanged', this.onVoices); } // browsers list their voices late
    if (typeof options.showAdvancedControls === 'boolean') this.applyChrome(options.showAdvancedControls ? 'advanced' : 'simple');
    this.rateSelect.addEventListener('change', this.onRateChange);
    this.seekBar.addEventListener('pointerdown', this.onSeekStart);
    this.seekBar.addEventListener('pointerup', this.onSeekEnd);
    this.seekBar.addEventListener('input', this.onSeekInput);
    this.root.addEventListener('keydown', this.onKeyDown);
    host.ownerDocument.addEventListener('visibilitychange', this.onVisibilityChange);

    this.resizeObserver = typeof win.ResizeObserver === 'function'
      ? new win.ResizeObserver(() => this.drawCurrent()) : null;
    this.resizeObserver?.observe(this.stage);
    if (!this.resizeObserver) win.addEventListener('resize', this.drawCurrent);

    if (options.tutorHelp) { this.ownBroker = options.tutorHelp.broker ? null : createCommandBroker(); this.tutor = this.createTutorHelp(options.tutorHelp.broker ?? this.ownBroker!); }
    this.draw(this.controller.frame(this.nowMs()));
    this.dispatch('ready', { lessonId: lesson.metadata.lessonId, revision: lesson.metadata.revision });
    if (this.progressStore) void this.restoreProgress();
  }

  // ---- Learning events and saved progress (ADR 0148) -------------------------------------------------------------

  private learning(event: LearningEventBody): void {
    const { lessonId, revision } = this.lesson.metadata;
    const detail: LearningEvent = { ...event, version: 1, lessonId, revision, atSeconds: Math.round(this.interactionFrame?.globalTick ?? 0) / 10, occurredAt: new Date().toISOString() };
    this.dispatch('learning', detail);
  }

  /** The learner's progress as plain JSON, for a host that syncs it itself. */
  getProgress(): LessonProgress { return this.log.snapshot(this.interactionFrame?.globalTick ?? 0); }

  private saveProgress(): void {
    if (!this.progressStore || !this.progressReady || this.log.untouched) return;
    this.lastSave = this.nowMs();
    // A host's store may fail or be slow: the lesson never waits for it and never shows its errors.
    try { void Promise.resolve(this.progressStore.save(progressKey(this.lesson), this.getProgress())).catch(() => undefined); } catch { /* as above */ }
  }

  private async restoreProgress(): Promise<void> {
    let saved: LessonProgress | null = null;
    try { saved = readProgress(await this.progressStore!.load(progressKey(this.lesson)), this.lesson); } catch { /* start fresh */ }
    if (this.destroyed) return;
    this.progressReady = true;
    if (!saved) return;
    this.log.restore(saved);
    if (saved.completed) return;
    for (const { question } of this.log.questions) {
      const record = this.log.record(question.id);
      if (record?.correct) this.questionPhase.set(question.id, 'right');
      else if (record?.skipped) this.dismissedQuestions.add(question.id);
    }
    this.assessmentSignature = '';
    const tick = saved.positionSeconds * 10;
    // Never pull the lesson away from a learner who has already started it.
    if (tick < 30 || tick > this.controller.totalTicks - 10 || this.controller.status !== PlayerStatus.READY || (this.interactionFrame?.globalTick ?? 0) > 0) { this.drawCurrent(); return; }
    await this.seekTo(tick);
    if (this.destroyed) return;
    this.learning({ name: 'lesson_resumed', fromSeconds: saved.positionSeconds });
    if (this.controller.status === PlayerStatus.READY && !this.openQuestion) this.showNotice('resume', 'Welcome back', `You left off at ${formatTime(tick)}.`, 'Resume', () => this.play(), { label: 'Start over', run: () => this.onRestart() });
  }

  /** Wire the tutor menu to this player. The menu owns no clock; it calls the same public methods a host would. */
  private ownBroker: CommandBroker | null = null;
  private workingOnly = false;
  private workingKey = '';
  private workingStyle: HTMLStyleElement | null = null;
  private static uidCounter = 0;
  private readonly workingUid = `w${(VessionPlayer.uidCounter += 1)}`;
  private coachMarksCache: Map<number, Set<number>> | null = null;
  /** Scene id -> object ids the author marked as the tutor layer (ADR 0145, amended). Read once from the lesson's source references. */
  private coachMarks(): Map<number, Set<number>> { return (this.coachMarksCache ??= coachMarksOfSourceRefs(this.lesson.metadata.sourceRefs)); }

  /**
   * Working-only mode hides exactly the objects the author marked `chrome: "coach"`: never a guess from names, layers or text. It is a CSS
   * rule on the board, so no state, timer or lesson byte changes. It never hides an interaction's object or target, and it does nothing if
   * it would leave a scene with nothing else to show.
   */
  private applyWorkingOnly(frame: PlaybackFrame): void {
    const marks = this.workingOnly ? this.coachMarks().get(frame.sceneId) : undefined;
    let hide: number[] = [];
    if (marks && marks.size > 0) {
      const keep = new Set<number>();
      for (const i of frame.state.interactions) { keep.add(i.objectId); keep.add(i.targetId); }
      if ([...frame.state.objects.values()].some((o) => o.visible && !marks.has(o.id))) hide = [...marks].filter((id) => !keep.has(id)).sort((a, b) => a - b);
    }
    const key = hide.join(',');
    if (key === this.workingKey && (this.workingStyle !== null || key === '')) return;
    this.workingKey = key;
    if (hide.length === 0) { this.stage.removeAttribute('data-working-only'); this.workingStyle?.remove(); this.workingStyle = null; return; }
    this.stage.setAttribute('data-working-only', this.workingUid);
    this.workingStyle ??= this.stage.appendChild(this.host.ownerDocument.createElement('style'));
    this.workingStyle.textContent = hide.map((id) => `[data-working-only="${this.workingUid}"] [data-object-id="${id}"]`).join(',') + '{display:none !important}';
  }

  /** Whether any scene of this lesson carries tutor-layer markers (so Working only has something to hide). */
  hasTutorLayer(): boolean { return [...this.coachMarks().values()].some((s) => s.size > 0); }
  setWorkingOnly(on: boolean): void {
    this.workingOnly = on;
    if (!this.destroyed) { try { this.applyWorkingOnly(this.controller.frame(this.nowMs())); } catch { /* a frame that cannot be read leaves the board as it is */ } }
  }
  isWorkingOnly(): boolean { return this.workingOnly; }

  private createTutorHelp(broker: CommandBroker): TutorHelp {
    const sceneStart = (delta: 0 | 1): number | null => {
      const timeline = this.controller.timeline, here = timeline.locate(this.interactionFrame?.globalTick ?? 0);
      return timeline.entries[here.entry.index + delta]?.startTick ?? null;
    };
    const context = (): CommandContext | null => {
      const frame = this.interactionFrame, m = this.lesson.metadata;
      if (this.destroyed || !frame) return null;
      const audience = audienceOfSourceRefs(m.sourceRefs, m.classLevel);
      const raw: CommandContext = { lessonId: m.lessonId, revision: m.revision, sceneId: frame.sceneId, tick: Math.max(0, Math.round(frame.globalTick)), locale: m.locale, ...(audience ? { audience } : {}), ...teachingIdsOfSourceRefs(m.sourceRefs) };
      return broker.contextFor(raw) ?? raw; // the host's own topic/problem/concept ids win over the lesson's
    };
    return new TutorHelp({
      doc: this.host.ownerDocument, stage: this.stage, broker,
      status: () => this.controller.status, rate: () => this.controller.rate,
      hasNextScene: () => sceneStart(1) !== null,
      replayScene: async () => { const t = sceneStart(0); if (t !== null) await this.seekTo(t); },
      nextScene: async () => { const t = sceneStart(1); if (t !== null) await this.seekTo(t); },
      setRate: (rate) => this.setRate(rate), play: () => this.play(), pause: () => this.pause(), context,
      startExample: (offerId) => this.startOfferNow(offerId),
      hasTutorLayer: () => this.hasTutorLayer(), workingOnly: () => this.workingOnly, setWorkingOnly: (on) => this.setWorkingOnly(on),
      blocked: () => ![PlayerStatus.READY, PlayerStatus.PLAYING, PlayerStatus.PAUSED, PlayerStatus.ENDED].some((s) => s === this.controller.status) || this.controller.offerActive,
    });
  }

  /**
   * Times handed to the controller must never go backwards. A requestAnimationFrame timestamp is
   * the time the frame began, so it can predate a `performance.now()` taken moments earlier - for
   * example when finishing an interaction schedules the next frame. The runtime clock rejects a
   * backwards time ("clock source moved backwards"), which surfaced as a player error, so every
   * time the player uses is clamped to the highest it has already handed over.
   */
  private monotonic(candidate: number): number {
    if (candidate > this.lastClockMs) this.lastClockMs = candidate;
    return this.lastClockMs;
  }

  private nowMs(): number { return this.monotonic(this.environment.now()); }

  play(): void {
    this.ensureAlive();
    if (this.controller.status === PlayerStatus.ENDED) this.resetPlayback();
    if (this.noticeKind === 'resume') this.hideNotice();
    this.log.start();
    this.startVoice();
    this.controller.play(this.nowMs());
    if (this.preparing) this.controller.setBuffering(true, this.nowMs());
    this.updateControls();
    this.dispatch('play', { lessonId: this.lesson.metadata.lessonId });
    if (!this.preparing) this.scheduleFrame();
  }

  pause(): void {
    this.ensureAlive();
    if (![PlayerStatus.PLAYING, PlayerStatus.BRANCH_PLAYING, PlayerStatus.BUFFERING].some(status => status === this.controller.status)) return;
    const now = this.nowMs();
    this.controller.pause(now);
    this.cancelFrame();
    this.draw(this.controller.frame(now));
    this.updateControls();
    this.dispatch('pause', { lessonId: this.lesson.metadata.lessonId });
    this.saveProgress();
  }

  /** Imperative host API uses seconds, while the runtime clock uses 100 ms ticks. */
  async seek(seconds: number): Promise<void> {
    this.ensureAlive();
    if (!Number.isFinite(seconds)) throw new RangeError('Seek seconds must be finite');
    await this.seekTo(seconds * 10);
  }

  setRate(rate: number): void {
    this.ensureAlive();
    this.controller.setRate(rate, this.nowMs());
    this.narration.stop();
    this.controller.setBuffering(false, this.nowMs());
    this.draw(this.controller.frame(this.nowMs()));
    this.updateControls();
    this.scheduleFrame();
  }

  setMuted(muted: boolean): void {
    this.ensureAlive();
    this.muted = muted;
    this.narration.setMuted(muted);
    this.muteButton.textContent = muted ? 'Unmute' : 'Mute';
    this.muteButton.setAttribute('aria-pressed', String(muted));
    this.updateControls();
  }

  private speechEngine(): SpeechSynthesis | undefined { return (this.window as unknown as { speechSynthesis?: SpeechSynthesis }).speechSynthesis; }
  private readonly onVoices = (): void => {
    if (!this.destroyed && (this.controller.status === PlayerStatus.PLAYING || this.controller.status === PlayerStatus.BRANCH_PLAYING)) this.startVoice();
  };
  /** Phones allow speech only if the first words are asked for inside the tap itself; the tutor's first line may come seconds later. */
  private unlockSpeech(): void {
    const Utterance = (this.window as unknown as { SpeechSynthesisUtterance?: typeof SpeechSynthesisUtterance }).SpeechSynthesisUtterance;
    if (this.unlocked || !this.speaks || !Utterance) return;
    this.unlocked = true;
    const silent = new Utterance(' ');
    silent.volume = 0;
    this.speechEngine()!.speak(silent);
  }
  private startVoice(): void {
    if (!this.autoVoice || this.voiceMode !== 'none') return;
    if (!this.canRecord) this.unlockSpeech();
    const mode = this.canRecord ? 'recorded' : this.speaks && localVoice(this.speechEngine(), this.lesson.metadata.locale) ? 'tts' : null;
    if (mode) this.setVoiceMode(mode);
  }

  setVoiceMode(mode: VoiceMode): void {
    this.ensureAlive();
    if (!['none', 'recorded', 'tts'].includes(mode)) throw new RangeError('Unknown voice mode');
    this.autoVoice = false;
    this.voiceMode = mode;
    this.voiceSelect.value = mode;
    this.narration.setMode(mode);
    this.controller.setBuffering(false, this.nowMs());
    this.drawCurrent();
    this.updateControls();
    this.scheduleFrame();
  }

  getState(): Readonly<ClientState> {
    const frame = this.interactionFrame;
    return Object.freeze({
      status: this.controller.status, currentSeconds: (frame?.globalTick ?? 0) / 10,
      durationSeconds: this.controller.totalTicks / 10, sceneId: frame?.sceneId ?? null,
      rate: this.controller.rate, muted: this.muted, voiceMode: this.voiceMode,
    });
  }

  restart(): void {
    this.ensureAlive();
    this.onRestart();
  }

  /** Dispose the player and every listener/frame/observer it owns. */
  destroy(): void {
    this.disposePinch?.();
    if (this.destroyed) return;
    this.saveProgress();
    this.destroyed = true;
    this.tones?.destroy();
    this.annotation?.destroy();
    this.tutor?.destroy(); this.tutor = null; this.ownBroker?.dispose(); this.ownBroker = null;
    this.three.destroy();
    this.spatialControls.destroy();
    this.spatialMeshes.clear();
    ledger.setLive('spatial-mesh-cache', 0);
    this.disposeGpu(); this.deformRegistry?.dispose(); this.deformRegistry = null; this.clothRegistry?.dispose(); this.clothRegistry = null; this.particles?.dispose(); this.particles = null; this.regions?.residency.dispose(); this.regions = null; this.regionBytes.clear();
    this.world?.dispose();
    this.world = null;
    this.coupling?.world?.dispose();
    this.coupling = null;
    this.models.clear();
    this.spatialModels.clear();
    this.motionPreference?.removeEventListener('change', this.onMotionPreferenceChange);
    if (this.speaks) this.speechEngine()?.removeEventListener?.('voiceschanged', this.onVoices);
    this.narration.destroy();
    this.interaction.destroy();
    this.cancelFrame();
    this.resizeObserver?.disconnect();
    if (!this.resizeObserver) this.window.removeEventListener('resize', this.drawCurrent);
    this.root.removeEventListener('keydown', this.onKeyDown);
    this.host.ownerDocument.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.host.ownerDocument.removeEventListener('pointerdown', this.onOutsidePointer);
    this.playButton.removeEventListener('click', this.onPlayClick);
    this.seekBar.removeEventListener('pointerdown', this.onSeekStart);
    this.seekBar.removeEventListener('pointerup', this.onSeekEnd);
    this.seekBar.removeEventListener('input', this.onSeekInput);
    this.parts.restart.removeEventListener('click', this.onRestart);
    this.parts.sound.removeEventListener('click', this.onSoundClick);
    this.captionsToggle.removeEventListener('change', this.onCaptionsToggle);
    this.renderer.destroy();
    const URLApi = this.host.ownerDocument.defaultView?.URL;
    for (const url of this.objectUrls) URLApi?.revokeObjectURL(url);
    for (const url of this.pendingImageUrls) URLApi?.revokeObjectURL(url);
    this.objectUrls.clear();
    this.pendingImageUrls.clear();
    this.controller.destroy(this.nowMs());
    this.root.remove();
  }

  private readonly onPlayClick = (): void => {
    if (this.playButton.disabled) return; // also used by the keyboard shortcut
    if ([PlayerStatus.PLAYING, PlayerStatus.BRANCH_PLAYING, PlayerStatus.BUFFERING].some(status => status === this.controller.status)) this.pause();
    else if (this.controller.canResumeBranch) {
      this.controller.continueMain(this.nowMs());
      this.updateControls();
      this.scheduleFrame();
    }
    else this.play();
  };

  private readonly onRestart = (): void => {
    this.resetPlayback();
    this.draw(this.controller.frame(this.nowMs()));
    this.updateControls();
  };

  private resetPlayback(): void {
    this.resetQuestions();
    this.hideNotice();
    this.interaction.reset();
    this.annotation?.setDrawing(false);
    this.annotation?.clear();
    this.narration.stop();
    this.three.clear();
    this.spatialControls.clear();
    this.spatialMeshes.clear();
    ledger.setLive('spatial-mesh-cache', 0);
    this.controller.restart(this.nowMs());
    this.completionSent = false;
    this.cancelFrame();
  }

  private readonly onRateChange = (event: Event): void => {
    const select = event.currentTarget as HTMLSelectElement;
    try {
      this.controller.setRate(Number(select.value), this.nowMs());
      if (this.controller.status === PlayerStatus.BUFFERING) {
        this.narration.stop();
        this.controller.setBuffering(false, this.nowMs());
        this.scheduleFrame();
      }
      this.draw(this.controller.frame(this.nowMs()));
    } catch (error) { this.reportError(error); }
  };

  private readonly onSeekStart = (): void => { this.seekingControl = true; };
  private readonly onSeekEnd = (): void => { this.seekingControl = false; this.drawCurrent(); };
  private readonly onSeekInput = (): void => { void this.seekTo(Number(this.seekBar.value)); };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target;
    const ElementConstructor = this.host.ownerDocument.defaultView?.Element;
    if (ElementConstructor && target instanceof ElementConstructor
      && target.closest('button,input,select,textarea,summary,[contenteditable="true"]')) return;
    if (event.key === 'Escape' && this.annotation?.active) {
      event.preventDefault();
      this.annotation.setDrawing(false);
    } else if (event.shiftKey && event.key.startsWith('Arrow') && this.zoomed()) {
      // Shift+arrow moves a zoomed view; the window the learner sees travels in the arrow's direction.
      event.preventDefault();
      const step = 40;
      this.panDiagram(event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0,
        event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0);
    } else if (event.key === ' ' || event.key === 'k') {
      event.preventDefault();
      this.onPlayClick();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.seekRelative(-100);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.seekRelative(100);
    }
  };

  private readonly onFullscreen = (): void => {
    const doc = this.host.ownerDocument;
    if (doc.fullscreenElement === this.fullscreenTarget) {
      void doc.exitFullscreen().catch((error: unknown) => this.dispatch('error', { message: errorText(error) }));
    } else if (this.fullscreenTarget.requestFullscreen) {
      void this.fullscreenTarget.requestFullscreen().catch((error: unknown) => {
        this.dispatch('error', { message: errorText(error) });
        this.showNotice('fullscreen', 'Full screen is not available here', 'You can keep watching at this size.');
      });
    }
  };

  private readonly onCaptionsToggle = (): void => { this.caption.hidden = !this.captionsToggle.checked; };

  private readonly onCameraReset = (): void => {
    if (this.destroyed || this.controller.status === PlayerStatus.SEEKING) return;
    const frame = this.controller.frame(this.nowMs());
    for (const region of [Region.DIAGRAM, Region.COMPARE_LEFT, Region.COMPARE_RIGHT]) {
      this.cameraResetRefs.set(region, frame.state.cameras.get(region));
      this.cameraOverrides.set(region, null);
    }
    this.draw(frame);
    this.updateControls();
  };

  private zoomDiagram(ratio: number): void {
    if (this.destroyed || this.controller.status === PlayerStatus.SEEKING || !Number.isFinite(ratio)) return;
    const frame = this.controller.frame(this.nowMs());
    const camera = this.cameraOverrides.get(Region.DIAGRAM) ?? frame.state.cameras.get(Region.DIAGRAM);
    this.setViewOverride(frame,
      camera?.cx ?? frame.state.view[0] / 2, camera?.cy ?? frame.state.view[1] / 2,
      Math.max(1000, Math.min(8000, Math.round((camera?.zoomPermille ?? 1000) * ratio))));
  }

  /** Only the learner's own zoomed view can be panned; an authored camera is never dragged. */
  private zoomed(): boolean {
    return (this.cameraOverrides.get(Region.DIAGRAM)?.zoomPermille ?? 1000) > 1000;
  }

  /** Move a zoomed view by a screen-pixel drag. Authored objects do not move. */
  private panDiagram(dx: number, dy: number): void {
    const camera = this.cameraOverrides.get(Region.DIAGRAM);
    if (this.destroyed || !camera || !this.zoomed() || this.controller.status === PlayerStatus.SEEKING
      || this.controller.activeInteractionId !== null || !(this.diagramScale > 0) || !Number.isFinite(dx + dy)) return;
    this.setViewOverride(this.controller.frame(this.nowMs()),
      camera.cx - dx / this.diagramScale, camera.cy - dy / this.diagramScale, camera.zoomPermille);
  }

  /** Bound the view so the zoomed window stays inside the authored board; at 1x that is the centre. */
  private setViewOverride(frame: PlaybackFrame, cx: number, cy: number, zoomPermille: number): void {
    const clamp = (value: number, size: number): number => {
      const half = size * 500 / zoomPermille;
      return Math.max(half, Math.min(size - half, value));
    };
    this.cameraOverrides.set(Region.DIAGRAM, { cx: clamp(cx, frame.state.view[0]), cy: clamp(cy, frame.state.view[1]), zoomPermille });
    this.cameraResetRefs.set(Region.DIAGRAM, frame.state.cameras.get(Region.DIAGRAM));
    this.draw(frame);
  }

  private readonly onVisibilityChange = (): void => {
    if (this.host.ownerDocument.hidden) this.narration.stop();
    if (this.host.ownerDocument.hidden) { this.pause(); this.saveProgress(); }
  };

  private readonly onMotionPreferenceChange = (): void => {
    if (!this.destroyed) this.draw(this.controller.frame(this.nowMs()));
  };

  private async seekTo(tick: number): Promise<void> {
    if (this.destroyed || !Number.isFinite(tick)) return;
    this.countdown = null; this.questionPaused = false; this.resultsOpen = false; this.retryQueue.length = 0;
    if (this.openQuestion && this.phaseOf(this.openQuestion.id) === 'right') { this.dismissedQuestions.add(this.openQuestion.id); this.openQuestion = null; }
    this.interaction.reset();
    this.narration.stop();
    this.three.clear();
    const request = this.controller.seek(tick, this.environment.now.bind(this.environment));
    this.cancelFrame();
    this.updateControls();
    try {
      const frame = await request;
      if (this.destroyed) return;
      this.cameraResetRefs.clear();
      this.cameraOverrides.clear();
      this.draw(frame);
      this.updateControls();
      if (this.controller.status === PlayerStatus.PLAYING || this.controller.status === PlayerStatus.BRANCH_PLAYING) this.scheduleFrame();
      this.saveProgress();
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) this.reportError(error);
    }
  }

  /** A blocking interaction ended (done or skipped): resume the clock exactly once. */
  private onInteractionResolved(flags: number): void {
    if (this.destroyed || (flags & 1) === 0) return;
    const now = this.nowMs();
    if (!this.controller.finishInteraction(now)) return;
    this.draw(this.controller.frame(now));
    this.updateControls();
    this.scheduleFrame();
  }

  private seekRelative(delta: number): void {
    const currentTick = Number(this.seekBar.value);
    const targetTick = Math.max(0, Math.min(this.controller.totalTicks, currentTick + delta));
    if (targetTick !== currentTick) void this.seekTo(targetTick);
  }

  private seekScene(delta: -1 | 1): void {
    const timeline = this.controller.timeline;
    const current = timeline.locate(Number(this.seekBar.value));
    const target = timeline.entries[current.entry.index + delta];
    if (target) void this.seekTo(target.startTick);
  }

  private scheduleFrame(): void {
    if (this.frameHandle !== null || this.destroyed) return;
    this.frameHandle = this.environment.requestFrame(this.onFrame);
  }

  private cancelFrame(): void {
    if (this.frameHandle === null) return;
    this.environment.cancelFrame(this.frameHandle);
    this.frameHandle = null;
  }

  private readonly onFrame: FrameRequestCallback = (timestamp): void => {
    this.frameHandle = null;
    if (this.destroyed) return;
    if (this.countdown) { this.stepCountdown(this.monotonic(timestamp)); return; }
    const wasRunning = this.isRunning();
    try {
      const frame = this.controller.frame(this.monotonic(timestamp));
      const finished = wasRunning && frame.status === PlayerStatus.ENDED;
      if (finished) this.resultsOpen = this.log.questions.length > 0;
      this.draw(frame);
      if (frame.status === PlayerStatus.PLAYING || finished) this.log.reached(frame.globalTick);
      if (finished) { this.log.complete(); this.saveProgress(); }
      else if (this.nowMs() - this.lastSave > 5_000) this.saveProgress();
      this.updateControls();
      if (this.isRunning()) this.scheduleFrame();
      this.frameFailures = 0;
    } catch (error) { this.stopAfterFailure(error); }
  };

  /** A portrait board (height > width) gets a taller stage so it is not shrunk into the wide-board height. Wide boards and fullscreen keep the stylesheet height. */
  private fitStageToBoard(view: readonly number[]): void {
    const stage = this.stage, [w, h] = view;
    if (!w || !h || h <= w || stage.ownerDocument.fullscreenElement) { if (stage.style.height) stage.style.height = ''; return; }
    const win = stage.ownerDocument.defaultView;
    const want = Math.round(Math.min(stage.clientWidth * h / w, (win?.innerHeight ?? 800) * 0.8));
    if (want >= 240 && stage.style.height !== `${want}px`) stage.style.height = `${want}px`;
  }

  private drawCurrent(): void {
    if (this.destroyed || this.controller.status === PlayerStatus.SEEKING || this.controller.status === PlayerStatus.BRANCH_PLAYING) return;
    try {
      this.draw(this.controller.frame(this.nowMs()));
      this.updateControls();
    }
    catch (error) { this.reportError(error); }
  }

  /**
   * Pure 3D on the graphics card. The vector plan above stays the source of labels, names, focus rings and hit areas;
   * this only draws the picture under it, from the same evaluator, so seek and playback agree. Any failure falls back to
   * the vector picture for the rest of the session.
   */
  private drawGpu(frame: PlaybackFrame, plan: ReturnType<typeof buildRenderPlan>): void {
    const spatial = frame.state.spatial;
    const wanted = !!spatial && spatial.objects.size > 0;
    if (!wanted) { this.stage.classList.remove('vp-gpu'); this.disposeGpu(); return; }
    if (!this.spatialControls.useGpu || this.gpuState === 'failed') { this.stage.classList.remove('vp-gpu'); if (this.gpu) this.gpu.canvas.style.display = 'none'; return; }
    if (!this.gpu) {
      if (this.gpuState === 'idle') {
        if (!this.loadGpu) { this.gpuState = 'failed'; this.spatialControls.setGpuState('unavailable'); return; }
        this.gpuState = 'loading';
        this.spatialControls.setGpuState('loading');
        this.setPreparing(true);
        void this.loadGpu().then((mod) => {
          if (this.destroyed) return;
          if (!mod.gpuAvailable(this.host.ownerDocument)) throw new Error('WebGL 2 is not available');
          this.gpu = new mod.GpuSpatialRenderer(this.stage, {
            ...(this.modelResolver ? { resolveModel: (id: number) => (this.regionBytes.has(id) ? Promise.resolve(this.regionBytes.get(id)!) : (this.compressed(id) ? this.verifiedAsset(id) : this.modelResolver!(id))) } : {}),
            ...(this.ktx2TranscoderPath ? { ktx2TranscoderPath: this.ktx2TranscoderPath } : {}),
            deformation: this.deformSource,
            media: this.mediaSource,
            onModelChange: () => this.drawCurrent(),
            onWarning: (message) => this.dispatch('asseterror', { message }),
            onContextLost: () => {
              if (this.destroyed) return;
              this.failGpu();
              this.dispatch('asseterror', { message: 'The graphics context was lost: showing the simplified 3D picture.' });
            },
          });
          this.gpuState = 'ready';
          this.spatialControls.setGpuState('available');
          this.drawCurrent();
          const ready = this.gpu.prepare?.(this.streamsRegions() ? [] : this.modelRequests()) ?? Promise.resolve();
          return ready.then(() => { this.setPreparing(false); });
        }).catch(() => {
          this.setPreparing(false);
          this.gpuState = 'failed';
          this.spatialControls.setGpuState('unavailable');
          this.drawCurrent();
        });
      }
      return;
    }
    const viewport = plan.viewports.find((v) => v.region === Region.DIAGRAM);
    if (!viewport) return;
    try {
      if (this.streamsRegions()) {
        if (!this.regionVariants) return; // nothing may be fetched before the region declaration says what is resident
        this.gpu.setModelVariants?.(this.regionVariants);
      }
      this.gpu.canvas.style.display = '';
      this.gpu.render({
        spatial, tick: frame.state.tick, sceneKey: frame.sceneId, view: this.spatialControls.view,
        quality: this.spatialControls.fidelity, sky: this.skyImage(spatial.environment?.asset ?? 0),
        reducedMotion: this.reducedMotionOverride ?? this.motionPreference?.matches ?? false,
        board: { width: frame.state.view[0], height: frame.state.view[1] }, plan: { width: plan.width, height: plan.height }, viewport: viewport.transform,
        ...(this.clipSpatialToBoard ? { clipToBoard: true } : {}),
      });
      this.stage.classList.add('vp-gpu');
    } catch {
      this.failGpu();
    }
  }

  /** Give up GPU drawing for this player and redraw with the vector picture. */
  private failGpu(): void {
    this.gpuState = 'failed';
    this.spatialControls.setGpuState('unavailable');
    this.stage.classList.remove('vp-gpu');
    this.disposeGpu();
    this.setPreparing(false);
    this.drawCurrent(); // the vector surfaces were left out of the last frame
  }

  /** Every model any scene places, read from the lesson itself, plus its sky pictures. */
  private modelRequests(): { asset: number; triangles: number; textured: boolean; joints?: number }[] {
    const found = new Map<number, { asset: number; triangles: number; textured: boolean; joints?: number }>();
    for (const scene of this.lesson.scenes) {
      try {
        const spatial = stateAtTick(this.lesson, scene.id, scene.durationTicks).spatial;
        for (const object of spatial?.objects.values() ?? []) {
          if (object.generator !== SpatialGenerator.MODEL || object.generatorVersion === 4) continue;
          const [asset, , triangles] = object.params;
          found.set(asset!, { asset: asset!, triangles: triangles!, textured: object.generatorVersion === 2, ...(object.generatorVersion === 3 ? { joints: object.params[3]! } : {}) });
        }
        if (spatial?.environment?.asset) this.skyImage(spatial.environment.asset);
      } catch { /* a scene that cannot be replayed loads its models when shown */ }
    }
    return [...found.values()];
  }

  /** Hold playback while preparing, for at most 20 seconds. */
  private setPreparing(active: boolean): void {
    if (this.destroyed || active === this.preparing) return;
    this.preparing = active;
    this.window.clearTimeout(this.prepareTimer);
    if (active) this.prepareTimer = this.window.setTimeout(() => this.setPreparing(false), 20_000);
    this.controller.setBuffering(active, this.nowMs());
    this.updateControls();
    if (active) this.cancelFrame();
    else { this.drawCurrent(); this.scheduleFrame(); }
  }

  /** The sky picture of a 3D environment: resolved, hash-checked and decoded once through the image path. */
  private skyImage(assetId: number): HTMLImageElement | null {
    if (!assetId) return null;
    const ready = this.skies.get(assetId);
    if (ready !== undefined) return ready;
    this.skies.set(assetId, null);
    const win = this.host.ownerDocument.defaultView;
    const asset = this.lesson.assets.find((candidate) => candidate.id === assetId && candidate.kind === 1);
    if (!asset || !this.imageResolver || !win?.URL?.createObjectURL || !win.crypto?.subtle) return null;
    void (async () => {
      try {
        const resolved = await this.imageResolver!(assetId);
        if (!resolved || this.destroyed) return;
        const bytes = new Uint8Array(resolved instanceof Blob ? await resolved.arrayBuffer() : resolved instanceof ArrayBuffer ? resolved : resolved.slice().buffer);
        if (bytes.byteLength !== asset.sizeBytes || bytes.byteLength > 5_000_000) throw new Error('Image byte size or asset kind is invalid');
        const verified = await verifyImageBytes(asset, this.lesson.strings, bytes,
          async (input) => new Uint8Array(await win.crypto.subtle.digest('SHA-256', input.slice().buffer as ArrayBuffer)));
        const url = win.URL.createObjectURL(new Blob([verified.bytes.slice().buffer as ArrayBuffer], { type: verified.mime }));
        this.objectUrls.add(url);
        const image = this.host.ownerDocument.createElement('img');
        image.onload = () => { if (!this.destroyed) { this.skies.set(assetId, image); this.drawCurrent(); } };
        image.src = url;
      } catch (error) { if (!this.destroyed) this.dispatch('asseterror', { assetId, message: error instanceof Error ? error.message : 'Sky unavailable' }); }
    })();
    return null;
  }

  private readonly bonePoses = new Map<number, BonePoseLike>();
  /** I06/I07, host-driven: set (or clear with null) the solved pose of a skinned model asset. Stored here and forwarded to the GPU adapter; it never triggers a redraw by itself. */
  setBonePose(asset: number, pose: BonePoseLike | null): void { if (pose) this.bonePoses.set(asset, pose); else this.bonePoses.delete(asset); this.gpu?.setBonePose?.(asset, pose); }

  /** ADR 0104: the frame with coupled objects posed by the lesson's own world. A lesson without a coupling asset takes the first return. */
  private coupled(frame: PlaybackFrame): PlaybackFrame {
    const live = (a: { kind: number }): boolean => a.kind === AssetKind.COUPLING || a.kind === AssetKind.PHYSICS;
    if (this.destroyed || !this.lesson.assets.some(live)) return frame;
    if (this.coupling && this.coupling.sceneId !== frame.sceneId) { this.coupling.world?.dispose(); this.coupling = null; }
    const spatial = frame.state.spatial;
    if (!spatial) return frame;
    if (!this.coupling) {
      for (const o of spatial.objects.values()) {
        if (o.generator !== SpatialGenerator.MODEL || o.generatorVersion !== 4) continue;
        const asset = this.lesson.assets.find((a) => a.id === o.params[0] && live(a));
        if (asset) {
          this.coupling = { sceneId: frame.sceneId, world: null, reported: false, announced: new Set() };
          void (asset.kind === AssetKind.PHYSICS ? this.loadPhysicsWorld(this.coupling, asset.id, asset.durationTicks) : this.loadCoupledWorld(this.coupling, asset.id, asset.durationTicks, spatial));
          break;
        }
      }
      return frame;
    }
    const { world } = this.coupling;
    if (!world) return frame;
    try {
      const posed = world.apply(spatial, frame.state.tick);
      if (world.error && !this.coupling.reported) { this.coupling.reported = true; this.dispatch('asseterror', { message: `Coupled world stopped: ${world.error}` }); }
      for (const release of world.releasesAt(frame.state.tick)) {
        const key = `${release.effector}@${release.tick}`;
        if (this.coupling.announced.has(key)) continue;
        this.coupling.announced.add(key);
        this.dispatch('couplingrelease', { ...release, sceneId: frame.sceneId });
      }
      return { ...frame, state: { ...frame.state, spatial: posed } };
    } catch (error) {
      world.dispose(); this.coupling.world = null;
      this.dispatch('asseterror', { message: `Coupled world not shown: ${error instanceof Error ? error.message : 'unavailable'}` });
      return frame;
    }
  }

  private async loadCoupledWorld(slot: NonNullable<VessionPlayer['coupling']>, id: number, durationTicks: number, spatial: NonNullable<PlaybackFrame['state']['spatial']>): Promise<void> {
    const stale = (): boolean => this.destroyed || this.coupling !== slot;
    try {
      await Promise.resolve(); // never report from inside the host's own mount call, before it can listen
      if (!this.loadCoupling || !this.modelResolver) throw new Error('this host does not support coupled lessons');
      const [module, bytes] = await Promise.all([this.loadCoupling(), this.verifiedAsset(id)]);
      if (stale()) return;
      const declaration = module.parseCouplingAsset(bytes!);
      let cloth: Coupling.LessonCouplingOptions['cloth'];
      for (const o of spatial.objects.values()) {
        if (o.generator !== SpatialGenerator.MODEL || o.generatorVersion !== 4 || !this.lesson.assets.some((a) => a.id === o.params[0] && a.kind === AssetKind.CLOTH)) continue;
        if (!this.loadCloth) throw new Error('this host does not support live cloth');
        const [mod, clothBytes] = await Promise.all([this.loadCloth() as unknown as Promise<typeof Cloth>, this.verifiedAsset(o.params[0]!)]);
        if (stale()) return;
        const spec = mod.parseClothSpec(clothBytes!);
        if (spec.coupling !== 'world') continue;
        if (cloth) throw new Error('only one cloth can be coupled (unsupported coupling)');
        const p = mod.CLOTH_PROFILES[this.clothProfile];
        const adapter = mod.clothAdapter(mod.clothConfigFor(spec, p.resolution, p.substeps, p.iterations));
        if (adapter.indices.length / 3 > o.params[2]!) throw new Error('more triangles than the lesson declared');
        cloth = { adapter, asset: o.params[0]!, allow: Object.fromEntries(spec.interactive.map((r) => [r.key, [r.min, r.max] as [number, number]])) };
      }
      slot.world = new module.LessonCoupling(declaration, { durationTicks, ...(cloth ? { cloth } : {}) });
      this.draw(this.controller.frame(this.nowMs()));
      this.dispatch('coupledready', { sceneId: slot.sceneId });
    } catch (error) {
      if (!stale()) this.dispatch('asseterror', { assetId: id, message: `Coupled world not shown: ${error instanceof Error ? error.message : 'unavailable'}` });
    }
  }

  /** ADR 0120: the same slot, driven by the host's Rapier on this scene's ticks. */
  private async loadPhysicsWorld(slot: NonNullable<VessionPlayer['coupling']>, id: number, durationTicks: number): Promise<void> {
    const stale = (): boolean => this.destroyed || this.coupling !== slot;
    try {
      await Promise.resolve(); // never report from inside the host's own mount call, before it can listen
      if (!this.loadPhysics || !this.loadRapier || !this.modelResolver) throw new Error('this host does not support live physics');
      const [module, rapier, bytes] = await Promise.all([this.loadPhysics(), this.loadRapier(), this.verifiedAsset(id)]);
      if (stale()) return;
      const world = await module.createLessonPhysics(module.parsePhysicsAsset(bytes!), rapier, { durationTicks });
      if (stale()) { world.dispose(); return; }
      slot.world = world;
      this.draw(this.controller.frame(this.nowMs()));
      this.dispatch('coupledready', { sceneId: slot.sceneId });
    } catch (error) {
      if (!stale()) this.dispatch('asseterror', { assetId: id, message: `Physics not running, showing the recording: ${error instanceof Error ? error.message : 'unavailable'}` });
    }
  }

  /** The values the coupled world on screen lets a host set (ADR 0104): empty when there is none. */
  coupledInputs(): { key: string; min: number; max: number }[] { return this.coupling?.world?.inputs() ?? []; }
  /** Sets one of them from the next tick. A later seek back keeps it until another value is set from an earlier tick. */
  setCoupledInput(key: string, value: number): { ok: true } | { ok: false; reason: string } {
    const world = this.coupling?.world;
    if (!world) return { ok: false, reason: 'no coupled world is running' };
    const result = world.input(key, value);
    if (result.ok) this.drawCurrent();
    return result;
  }

  /** ADR 0075: the only place the world coordinator is advanced, and only with the controller's own tick. */
  private syncWorld(tick: number): void {
    if (!this.loadWorld || this.destroyed) return;
    if (this.world) {
      try { this.onWorld?.(this.world.sync(tick), tick); } catch (error) { this.dispatch('asseterror', { message: error instanceof Error ? error.message : 'World state unavailable' }); }
      return;
    }
    if (this.worldState !== 'idle') return;
    this.worldState = 'loading';
    void this.loadWorld().then((module) => {
      if (this.destroyed) return;
      this.world = module.createDriver(); this.worldState = 'ready'; this.drawCurrent();
    }, (error: unknown) => { this.worldState = 'failed'; if (!this.destroyed) this.dispatch('asseterror', { message: error instanceof Error ? error.message : 'World module unavailable' }); });
  }

  private disposeGpu(): void {
    this.gpu?.dispose();
    this.gpu = null;
    if (this.gpuState === 'ready') this.gpuState = 'idle';
  }

  private draw(authored: PlaybackFrame): void {
    const frame = this.coupled(authored);
    this.applyWorkingOnly(frame);
    if (this.lastSceneId !== null && this.lastSceneId !== frame.sceneId) { this.spatialMeshes.clear(); ledger.setLive('spatial-mesh-cache', 0); }
    this.three.update(frame);
    this.spatialControls.update(frame);
    void this.loadModels(frame);
    void this.loadSpatialModels(frame);
    void this.loadDeformations(frame);
    void this.loadClothObjects(frame);
    void this.loadParticleObjects(frame);
    const spatialNow = frame.state.spatial, coupledWorld = this.coupling?.world;
    if (spatialNow) this.clothRegistry?.setScene?.(spatialNow, frame.sceneId);
    if (spatialNow) this.particles?.setScene(spatialNow, frame.sceneId, frame.state.tick, coupledWorld ? (t) => coupledWorld.posesAt(spatialNow, t) : null);
    void this.updateRegions(frame);
    this.narration.update(frame, this.controller.rate);
    this.fitStageToBoard(frame.state.view);
    const width = Math.max(1, this.stage.clientWidth);
    const height = Math.max(1, this.stage.clientHeight);
    for (const [region, camera] of this.cameraResetRefs) {
      if (frame.state.cameras.get(region) !== camera) {
        this.cameraResetRefs.delete(region);
        this.cameraOverrides.delete(region);
      }
    }
    const finalPlan = buildRenderPlan(frame.state, {
      spatialView: this.spatialControls.view,
      spatialMeshes: this.spatialMeshes,
      spatialModels: this.spatialModels,
      spatialSurfacesHidden: this.gpu !== null && this.spatialControls.useGpu && this.stage.classList.contains('vp-gpu'),
      orientationOverrides: this.three.orientations,
      geometryOf: (object, sampled) => {
        const geom = sampled.geom; // carries derived simulation output (R01)
        if (object.type !== ObjectType.PRIMITIVE_3D || !Array.isArray(geom) || geom[4] !== 6 || !Array.isArray(geom[5])) return geom;
        const edges = this.models.get(Number(geom[5][0]));
        return edges ? [...geom.slice(0, 5), [edges]] : geom;
      },
      reducedMotion: this.reducedMotionOverride ?? this.motionPreference?.matches ?? false,
      width, height, strings: this.lesson.strings, cameraOverrides: this.cameraOverrides,
      imageUrls: this.imageUrlsForState(frame),
    });
    ledger.setLive('spatial-mesh-cache', this.spatialMeshes.size);
    const readingContent = [
      ...finalPlan.text.filter(block => block.visible).map(block => block.content),
      ...(finalPlan.spatialLabels ?? []),
    ];
    const readingSignature = JSON.stringify(readingContent);
    if (readingSignature !== this.readingSignature) {
      this.readingSignature = readingSignature;
      this.readingText.replaceChildren(...readingContent.map(content => {
        const paragraph = this.host.ownerDocument.createElement('p');
        paragraph.textContent = content;
        return paragraph;
      }));
    }
    this.renderer.render(finalPlan);
    const diagram = finalPlan.viewports.find((v) => v.region === Region.DIAGRAM)?.transform;
    this.diagramScale = diagram?.scale ?? 1;
    this.drawGpu(frame, finalPlan);
    this.syncWorld(frame.globalTick);
    this.interactionFrame = frame;
    this.interaction.update(frame.sceneId, frame.state.interactions, this.controller.activeInteractionId,
      (id) => frame.state.objects.has(id) ? frame.state.objects.get(id)?.visible !== false : spatialObjectShown(frame.state.spatial, id));
    this.annotation?.update(frame.sceneId, finalPlan.width, finalPlan.height, diagram ?? { scale: 1, x: 0, y: 0 },
      this.interaction.activeId, this.controller.activeInteractionId !== null);
    void this.updateImages(frame);
    this.updateSimulations(frame);
    this.updateAssessment(frame);
    this.updateOffer(frame);
    if (!this.seekingControl) this.seekBar.value = String(frame.globalTick);
    const index = frame.branch ? this.controller.timeline.locate(frame.globalTick).entry.index : frame.sceneIndex;
    this.previousButton.disabled = index === 0;
    this.nextButton.disabled = index === this.controller.timeline.entries.length - 1;
    this.seekBar.setAttribute('aria-valuetext', `${formatTime(frame.globalTick)} of ${formatTime(frame.totalTicks)}`);
    this.timeLabel.textContent = `${formatTime(frame.globalTick)} / ${formatTime(frame.totalTicks)}`;
    this.seekBar.setAttribute('aria-valuetext', `${formatTime(frame.globalTick)} of ${formatTime(frame.totalTicks)}`);
    this.updateCaption(frame);

    if (this.lastSceneId !== null && this.lastSceneId !== frame.sceneId) {
      this.dispatch('scenechange', { sceneId: frame.sceneId, sceneIndex: frame.sceneIndex });
    }
    this.lastSceneId = frame.sceneId;

    const now = this.nowMs();
    if (now - this.lastTimeUpdate >= 250 || frame.status === PlayerStatus.ENDED) {
      this.lastTimeUpdate = now;
      const detail: PlayerTimeEvent = {
        lessonId: this.lesson.metadata.lessonId,
        revision: this.lesson.metadata.revision,
        currentTick: frame.globalTick,
        totalTicks: frame.totalTicks,
      };
      this.dispatch('timeupdate', detail);
      this.dispatch('progress', detail);
    }
    if (frame.status === PlayerStatus.ENDED && !this.completionSent) {
      this.completionSent = true;
      this.dispatch('complete', { lessonId: this.lesson.metadata.lessonId, revision: this.lesson.metadata.revision });
    }
  }

  private updateSimulations(frame: PlaybackFrame): void {
    // Physics playback parameters have template-specific scales and are fixed, not generic milli sliders.
    const active = [...frame.state.simulations.entries()].filter(([, run]) => !run.projectile && !run.oscillation && !run.contact);
    const signature = active.map(([id]) => {
      const sim = this.lesson.simulations.find((item) => item.id === id);
      return sim ? `${id}:${sim.variables.map((v) => v.varId).join(',')}` : String(id);
    }).join('|') || 'empty';
    this.simulationPanel.hidden = active.length === 0 && frame.state.simulationError === null;
    if (signature !== this.simulationSignature) {
      this.simulationSignature = signature;
      this.simulationInputs.clear();
      this.simulationNumberInputs.clear();
      this.geometryPreviews.clear();
      this.graphPreviews.clear();
      const doc = this.host.ownerDocument;
      const sections: HTMLElement[] = [];
      for (const [simId] of active) {
        const sim = this.lesson.simulations.find((item) => item.id === simId);
        if (!sim) continue;
        const card = doc.createElement('fieldset');
        card.className = 'vp-simulation';
        const legend = doc.createElement('legend');
        legend.textContent = this.lesson.strings[sim.descriptionStringId] ?? 'Explore';
        card.append(legend);
        const graph = createGraphPreview(doc, sim);
        if (graph) {
          this.graphPreviews.set(simId, graph);
          card.append(graph.node);
        }
        const preview = createGeometryPreview(doc, sim, (values) => {
          const now = this.nowMs();
          const changed = this.controller.setSimulationValues(simId, values, now);
          const current = this.controller.frame(now);
          this.draw(current);
          this.updateControls();
          if (changed && current.status === PlayerStatus.INTERACTION_PAUSED) this.cancelFrame();
        });
        if (preview) {
          this.geometryPreviews.set(simId, preview);
          card.append(preview.node);
        }
        // ADR 0048: circuit parameters and outputs are fixed; no controls, only the labels the lesson binds.
        for (const variable of isCircuit(sim.templateId) || isBeam(sim.templateId) ? [] : sim.variables) {
          const label = doc.createElement('div');
          label.className = 'vp-simulation-variable';
          const name = doc.createElement('span');
          name.textContent = this.lesson.strings[variable.nameStringId] ?? `Value ${variable.varId}`;
          label.append(name);
          const input = doc.createElement('input');
          input.type = 'range';
          input.min = String(variable.minMilli / 1000);
          input.max = String(variable.maxMilli / 1000);
          input.step = String(variable.stepMilli / 1000);
          input.setAttribute('aria-label', this.lesson.strings[variable.nameStringId] ?? `Simulation value ${variable.varId}`);
          input.addEventListener('input', () => {
            const ok = this.controller.setSimulationVariable(simId, variable.varId, Math.round(Number(input.value) * 1000), this.nowMs());
            const current = this.controller.frame(this.nowMs());
            this.draw(current);
            this.updateControls();
            if (ok && current.status === PlayerStatus.INTERACTION_PAUSED) this.cancelFrame();
          });
          const value = doc.createElement('input');
          value.type = 'number';
          value.min = input.min;
          value.max = input.max;
          value.step = input.step;
          value.setAttribute('aria-label', `${this.lesson.strings[variable.nameStringId] ?? `Simulation value ${variable.varId}`} numeric value`);
          value.addEventListener('change', () => {
            if (value.value.trim() === '' || !Number.isFinite(value.valueAsNumber)) {
              value.value = input.value;
              return;
            }
            const ok = this.controller.setSimulationVariable(simId, variable.varId, Math.round(value.valueAsNumber * 1000), this.nowMs());
            const current = this.controller.frame(this.nowMs());
            this.draw(current);
            const currentValue = current.state.simulations.get(simId)?.values.get(variable.varId);
            if (currentValue !== undefined) value.value = String(currentValue / 1000);
            this.updateControls();
            if (ok && current.status === PlayerStatus.INTERACTION_PAUSED) this.cancelFrame();
          });
          label.append(input, value);
          card.append(label);
          this.simulationInputs.set(`${simId}:${variable.varId}`, input);
          this.simulationNumberInputs.set(`${simId}:${variable.varId}`, value);
        }
        const reset = this.button('Reset values', `Reset simulation ${simId} to its initial values`);
        reset.addEventListener('click', () => {
          this.controller.resetSimulation(simId);
          this.draw(this.controller.frame(this.nowMs()));
        });
        reset.dataset.simulationReset = String(simId);
        card.append(reset);
        sections.push(card);
      }
      const error = doc.createElement('p');
      error.className = 'vp-simulation-error';
      error.setAttribute('role', 'status');
      error.dataset.simulationError = 'true';
      sections.push(error);
      const continueButton = this.button('Continue lesson', 'Continue the lesson after exploring the simulation');
      continueButton.dataset.simulationContinue = 'true';
      continueButton.addEventListener('click', () => {
        this.controller.continueMain(this.nowMs());
        this.draw(this.controller.frame(this.nowMs()));
        this.updateControls();
        this.scheduleFrame();
      });
      sections.push(continueButton);
      this.simulationPanel.replaceChildren(...sections);
    }
    for (const [simId, run] of active) {
      const reset = this.simulationPanel.querySelector<HTMLButtonElement>(`[data-simulation-reset="${simId}"]`);
      if (reset) reset.disabled = run.policy === 0;
      const sim = this.lesson.simulations.find((item) => item.id === simId);
      if (!sim) continue;
      for (const variable of sim.variables) {
        const input = this.simulationInputs.get(`${simId}:${variable.varId}`);
        if (!input) continue;
        input.disabled = run.policy === 0;
        const value = run.values.get(variable.varId) ?? variable.initialMilli;
        input.value = String(value / 1000);
        const numeric = this.simulationNumberInputs.get(`${simId}:${variable.varId}`);
        if (numeric) {
          numeric.disabled = run.policy === 0;
          if (this.host.ownerDocument.activeElement !== numeric) numeric.value = String(value / 1000);
        }
      }
      this.geometryPreviews.get(simId)?.draw(run.values, run.policy !== 0);
      this.graphPreviews.get(simId)?.draw(run.values);
    }
    const error = this.simulationPanel.querySelector<HTMLElement>('[data-simulation-error]');
    if (error) error.textContent = frame.state.simulationError ?? '';
    const continueButton = this.simulationPanel.querySelector<HTMLButtonElement>('[data-simulation-continue]');
    if (continueButton) continueButton.hidden = this.controller.status !== PlayerStatus.INTERACTION_PAUSED;
  }

  /** A small globe drawn from plain SVG shapes: no icon font, no image file, no network. Decorative: the button carries the name. */
  private globeIcon(): SVGSVGElement {
    const ns = 'http://www.w3.org/2000/svg', doc = this.host.ownerDocument;
    const svg = doc.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
    const circle = doc.createElementNS(ns, 'circle'); circle.setAttribute('cx', '12'); circle.setAttribute('cy', '12'); circle.setAttribute('r', '9');
    const meridian = doc.createElementNS(ns, 'path'); meridian.setAttribute('d', 'M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18');
    svg.append(circle, meridian);
    return svg;
  }

  /** Show, hide and label the optional-offer controls for this frame. Hidden unless a valid offer is open or its scene is playing. */
  private updateOffer(frame: PlaybackFrame): void {
    const active = this.controller.offerActive;
    const open = active ? null : this.controller.offerIn(frame);
    if (open) {
      this.offerOpen.title = open.label; // compact globe icon; the name is spoken from aria-label and shown as a tooltip
      this.offerOpen.setAttribute('aria-label', `${open.label}: optional example. The lesson keeps playing if you ignore it.`);
      this.offerOpen.dataset.offerId = String(open.offerId);
    }
    this.offerOpen.hidden = !open;
    this.offerClose.hidden = !active; this.offerContinue.hidden = !active; this.offerBar.hidden = !active; this.offerTime.hidden = !active;
    this.seekBar.disabled = active;
    if (active) {
      const total = this.lesson.scenes.find((s) => s.id === frame.sceneId)?.durationTicks ?? 1;
      const pct = Math.max(0, Math.min(100, Math.round((frame.sceneTick / total) * 100)));
      this.offerFill.style.width = `${pct}%`;
      this.offerBar.setAttribute('aria-valuenow', String(pct));
      this.offerTime.textContent = `Example ${formatTime(frame.sceneTick)} / ${formatTime(total)}`;
    }
  }

  private onOfferOpen(): void {
    if (this.destroyed) return;
    if (!this.startOfferNow(Number(this.offerOpen.dataset.offerId)) && !this.controller.offerActive) this.offerOpen.hidden = true;
  }

  /** Open the optional example with this id if it is authorised right now (the same path as the globe icon and the Tutor help menu). */
  private startOfferNow(id: number): boolean {
    if (this.destroyed) return false;
    this.offerOrigin = this.offerOpen;
    try {
      if (!this.controller.startOffer(id, this.nowMs())) return false;
      this.cancelFrame();
      this.draw(this.controller.frame(this.nowMs()));
      this.updateControls();
      this.scheduleFrame();
      this.dispatch('offer', { offerId: id, state: 'opened' });
      this.offerClose.focus?.();
      return true;
    } catch (error) { this.reportError(error); return false; }
  }

  private onOfferExit(how: 'closed' | 'continued'): void {
    if (this.destroyed || !this.controller.offerActive) return;
    try {
      this.cancelFrame();
      const restored = this.controller.exitBranch(this.nowMs());
      this.draw(restored);
      this.updateControls();
      if (restored.status === PlayerStatus.PLAYING) this.scheduleFrame();
      this.dispatch('offer', { state: how });
      const back = this.offerOrigin && !this.offerOrigin.hidden ? this.offerOrigin : this.stage;
      if (back === this.stage) this.stage.setAttribute('tabindex', '-1');
      back.focus?.();
    } catch (error) { this.reportError(error); }
  }

  // ---- Questions -----------------------------------------------------------------------------------------------
  // One question at a time, always as a popup. While it is open the lesson waits: a blocking question already holds the clock; for any other
  // the player pauses and resumes once. The question stays open after an answer until the learner continues (or the countdown does).

  /** Closed or finished for this showing; forgotten once the question leaves the board, so a replayed scene asks again. */
  private readonly dismissedQuestions = new Set<number>();
  private readonly questionPhase = new Map<number, QuestionPhase>();
  private readonly numericAnswers = new Map<number, string>();
  private openQuestion: { id: number; policy: number; view: QuestionView } | null = null;
  /** True when opening a question is what paused the lesson, so only then does closing it resume. */
  private questionPaused = false;
  /** Time left before a right answer continues by itself. Stepped by `onFrame`; there is no separate timer. */
  private countdown: { total: number; left: number; last: number | null } | null = null;
  private resultsOpen = false;
  /** Missed questions being asked again from the results, without moving the lesson. */
  private readonly retryQueue: number[] = [];

  private phaseOf(id: number): QuestionPhase { return this.questionPhase.get(id) ?? 'ask'; }

  private updateAssessment(frame: PlaybackFrame): void {
    const explaining = frame.branch && !this.controller.offerActive;
    const visible = new Map<number, number>();
    if (!explaining) for (const shown of frame.state.shownQuestions) if (this.lesson.questions.some((q) => q.id === shown.questionId)) visible.set(shown.questionId, shown.policy);
    if (!frame.branch) {
      for (const id of [...this.dismissedQuestions]) if (!visible.has(id)) this.dismissedQuestions.delete(id);
      for (const [id, phase] of [...this.questionPhase]) if (phase === 'wrong' && !visible.has(id)) this.askAgain(id);
    }
    const ids = [...visible.keys()], openId = this.openQuestion?.id ?? null;
    let held = this.controller.heldQuestionId;
    if (held !== null && held !== openId && (this.dismissedQuestions.has(held) || this.phaseOf(held) === 'right')) {
      // Already dealt with (answered after a seek, or before the lesson was reopened): the lesson must not stop for it again.
      this.controller.continueMain(this.nowMs());
      this.scheduleFrame();
      held = null;
    }
    const waiting = ids.filter((id) => !this.dismissedQuestions.has(id) && (this.phaseOf(id) !== 'right' || id === openId));
    let id: number | null = openId !== null && waiting.includes(openId) ? openId
      : held !== null && waiting.includes(held) ? this.firstAskedWith(held, waiting) : waiting[0] ?? null;
    // Nothing covers the Play button before the lesson starts, and dragging the timeline past a question does not flash it.
    if ((frame.status === PlayerStatus.READY && frame.globalTick === 0) || this.seekingControl || this.resultsOpen) id = null;
    const retrying = this.retryQueue[0];
    if (retrying !== undefined) id = retrying;

    if (id !== null && this.isRunning()) {
      const now = this.nowMs();
      this.controller.pause(now);
      this.questionPaused = true;
      this.cancelFrame();
      this.narration.update(this.controller.frame(now), this.controller.rate);
    }
    const showResults = this.resultsOpen && retrying === undefined;
    const later = id === null && !this.resultsOpen ? ids.find((q) => this.dismissedQuestions.has(q) && this.phaseOf(q) !== 'right') ?? null : null;
    const canReview = id !== null && this.controller.canStartWrongBranch(id, frame);
    const attempts = id === null ? 0 : this.log.record(id)?.attempts ?? 0;
    const signature = JSON.stringify([id, id === null ? '' : this.phaseOf(id), attempts, ids.length, canReview, explaining, later, showResults, this.log.summary().attempted]);
    if (signature === this.assessmentSignature) return;
    this.assessmentSignature = signature;
    this.updateMarks();

    // The board stays visible during an explanation, so only one button is shown over it.
    if (explaining) this.showDock('Return to question', () => this.returnToQuestion());
    else if (later !== null) this.showDock('Answer question', () => { this.dismissedQuestions.delete(later); this.drawCurrent(); });
    else this.dock.replaceChildren();

    if (showResults) { this.openQuestion = null; this.showResults(); return; }
    if (id === null) { this.openQuestion = null; this.hidePopup(); return; }
    const question = this.lesson.questions.find((q) => q.id === id)!;
    const policy = retrying !== undefined ? 0 : visible.get(id)!;
    const current = id, details = this.log.detailsOf(id);
    if (id !== openId) this.log.shown(question);
    const view = createQuestionView(this.host.ownerDocument, {
      question, strings: this.lesson.strings, uid: String(this.instanceId), phase: this.phaseOf(id), attempts,
      selection: this.answerSelections.get(id) ?? [], numeric: this.numericAnswers.get(id) ?? '',
      index: this.log.questions.findIndex((q) => q.question.id === current) + 1, total: this.log.questions.length,
      sorting: question.kind === QuestionKind.MCQ && this.lesson.strings[question.conceptStringId] === 'number-classification'
        && [...frame.state.simulations.keys()].some((sim) => this.lesson.simulations.find((s) => s.id === sim)?.templateId === SimTemplate.NUMBER_CLASSIFICATION),
      closable: policy !== 1, skippable: policy === 1 || this.retryQueue.length > 1, canReview, canReplay: this.replayTick(id) !== null && !frame.branch,
      details, hintsShown: this.log.record(id)?.hintsUsed ?? 0, countdown: this.countdown !== null,
    }, {
      select: (selection) => { this.answerSelections.set(current, selection); this.log.selected(question, selection); },
      numeric: (value) => this.numericAnswers.set(current, value),
      check: () => this.checkAnswer(question),
      retry: () => { this.askAgain(current); this.drawCurrent(); },
      review: () => {
        if (!this.controller.startWrongBranch(current, this.nowMs())) return;
        this.draw(this.controller.frame(this.nowMs()));
        this.updateControls();
        this.focusPlayer();
        this.scheduleFrame();
      },
      replay: () => this.explainAgain(current),
      hint: (shown) => this.log.hint(question, shown),
      proceed: () => this.finishQuestion(),
      stay: () => { this.countdown = null; this.openQuestion?.view.endCountdown(); this.openQuestion?.view.focus.focus({ preventScroll: true }); },
      close: () => { this.retryQueue.length = Math.min(this.retryQueue.length, 1); this.finishQuestion(); },
    });
    this.openQuestion = { id, policy, view };
    if (this.countdown) view.setCountdown(1, Math.ceil(this.countdown.total / 1000));
    this.showPopup(view.node, view.focus, 'Question');
    // On a small screen the result can start below the fold: bring it into view inside the card, never by scrolling the page.
    const result = view.node.querySelector<HTMLElement>('.vq-result');
    if (result?.parentElement) result.parentElement.scrollTop = result.offsetTop - 72;
  }

  private showResults(): void {
    const missed = this.log.questions.filter((q) => !this.log.record(q.question.id)?.correct);
    const next = this.nextLesson;
    const view = createResultsView(this.host.ownerDocument, this.log.summary(), missed.map(({ question }) => ({
      questionId: question.id, prompt: this.lesson.strings[question.promptStringId] || 'Question',
      attempts: this.log.record(question.id)?.attempts ?? 0, canReplay: this.replayTick(question.id) !== null,
    })), {
      retry: () => {
        for (const { question } of missed) this.askAgain(question.id);
        this.retryQueue.push(...missed.map((q) => q.question.id));
        this.drawCurrent();
      },
      explain: (id) => this.explainAgain(id),
      replay: () => { this.focusPlayer(); this.play(); },
      close: () => this.closeResults(),
      next: next ? { label: next.title ? `Next: ${next.title}` : 'Next lesson', open: () => { this.saveProgress(); next.open(); } } : null,
    });
    this.showPopup(view.node, view.focus, 'Lesson results');
  }

  /** Questions that start together are asked in lesson order; the clock is held by the last of them. */
  private firstAskedWith(held: number, waiting: readonly number[]): number {
    const tick = this.log.questions.find((q) => q.question.id === held)?.tick;
    return this.log.questions.find((q) => q.tick === tick && waiting.includes(q.question.id))?.question.id ?? held;
  }

  /** The main-playlist tick where the author says this question is taught, or null. */
  private replayTick(id: number): number | null {
    const at = this.log.detailsOf(id).at;
    const entry = at && this.controller.timeline.entries.find((e) => e.scene.id === at.sceneId);
    return entry && at.tick < entry.scene.durationTicks ? entry.startTick + at.tick : null;
  }

  /** Play the part that teaches this question. The lesson then runs on to the question, which asks again. */
  private explainAgain(id: number): void {
    const tick = this.replayTick(id);
    if (tick === null) return;
    this.dismissedQuestions.delete(id);
    this.askAgain(id);
    this.openQuestion = null;
    this.focusPlayer();
    void this.seekTo(tick).then(() => {
      if (!this.destroyed && !this.openQuestion && (this.controller.status === PlayerStatus.PAUSED || this.controller.status === PlayerStatus.READY)) this.play();
    });
  }

  private closeResults(): void { this.resultsOpen = false; this.focusPlayer(); this.drawCurrent(); }

  private returnToQuestion(): void {
    const question = this.controller.activeBranchQuestionId;
    if (question === null) return;
    this.askAgain(question);
    this.cancelFrame();
    this.draw(this.controller.exitBranch(this.nowMs()));
    this.updateControls();
  }

  private showDock(label: string, run: () => void): void {
    const button = this.button(label, label);
    button.className = 'vq-btn vq-primary';
    button.addEventListener('click', run);
    this.dock.replaceChildren(button);
  }

  private showPopup(node: HTMLElement, focus: HTMLElement, label: string): void {
    this.assessment.replaceChildren(node);
    this.assessment.classList.add('vp-popup');
    this.assessment.setAttribute('role', 'dialog');
    this.assessment.setAttribute('aria-modal', 'true');
    this.assessment.setAttribute('aria-label', label);
    focus.focus({ preventScroll: true });
  }

  private hidePopup(): void {
    this.assessment.replaceChildren();
    this.assessment.classList.remove('vp-popup');
    this.assessment.removeAttribute('role');
    this.assessment.removeAttribute('aria-modal');
  }

  /** Focus the player itself, so Space and the arrow keys work straight after a popup closes. */
  private focusPlayer(): void { this.root.focus({ preventScroll: true }); }

  private askAgain(id: number): void {
    this.questionPhase.delete(id);
    this.answerSelections.delete(id);
    this.numericAnswers.delete(id);
  }

  private checkAnswer(question: IrQuestion): void {
    const open = this.openQuestion;
    if (this.destroyed || open?.id !== question.id || this.phaseOf(question.id) !== 'ask') return;
    const choice = question.kind === QuestionKind.MCQ || question.kind === QuestionKind.MULTI_SELECT;
    const selection = [...(this.answerSelections.get(question.id) ?? [])].sort((a, b) => a - b);
    const typed = (this.numericAnswers.get(question.id) ?? '').trim();
    if (choice ? selection.length === 0 : typed === '' || !Number.isFinite(Number(typed))) {
      open.view.hint(choice ? 'Choose an answer first.' : 'Type a number first.');
      open.view.focus.focus({ preventScroll: true });
      return;
    }
    const submitted = choice ? selection : Number(typed) * 1000;
    const correct = isAnswerCorrect(question, submitted);
    this.log.attempted(question, choice ? { options: selection } : { value: Number(typed) }, correct);
    if (!this.muted) this.tones?.play(correct);
    this.questionPhase.set(question.id, correct ? 'right' : 'wrong');
    if (correct) {
      if (this.autoContinue !== false) {
        // Long enough to read the explanation (about 200 words a minute), between 6 and 20 seconds, unless the host chose a time.
        const words = (this.lesson.strings[question.explanationStringId] ?? '').split(/\s+/).filter(Boolean).length;
        const total = typeof this.autoContinue === 'number' ? this.autoContinue * 1000 : Math.min(20_000, Math.max(6_000, 3_000 + words * 300));
        this.countdown = { total, left: total, last: null };
      }
    }
    this.drawCurrent();
    this.saveProgress();
    if (this.countdown) this.scheduleFrame();
  }

  /** One step of the countdown. A gap (a hidden tab, a stalled page) counts as at most a second, so nobody returns to a lesson that moved on. */
  private stepCountdown(now: number): void {
    const c = this.countdown, open = this.openQuestion;
    if (!c || !open) { this.countdown = null; return; }
    if (c.last !== null) c.left -= Math.min(1_000, Math.max(0, now - c.last));
    c.last = now;
    if (c.left <= 0) { this.finishQuestion(); return; }
    open.view.setCountdown(c.left / c.total, Math.ceil(c.left / 1000));
    this.scheduleFrame();
  }

  /** Close the open question and carry on: to the next waiting question, or to the lesson if the question was holding it. */
  private finishQuestion(): void {
    const open = this.openQuestion;
    if (this.destroyed || !open) return;
    this.countdown = null;
    this.cancelFrame();
    this.openQuestion = null;
    if (this.phaseOf(open.id) === 'ask' && !this.log.record(open.id)?.attempts) this.log.skipped(this.lesson.questions.find((q) => q.id === open.id)!);
    if (this.phaseOf(open.id) === 'wrong') this.askAgain(open.id);
    if (this.retryQueue.length > 0) { this.retryQueue.shift(); this.drawCurrent(); this.saveProgress(); return; }
    this.dismissedQuestions.add(open.id);
    this.focusPlayer();
    try {
      const shown = this.controller.frame(this.nowMs()).state.shownQuestions;
      if (!shown.some((q) => !this.dismissedQuestions.has(q.questionId) && this.phaseOf(q.questionId) !== 'right')) this.resumeAfterQuestion(open.policy === 1);
      this.draw(this.controller.frame(this.nowMs()));
      this.updateControls();
      this.saveProgress();
      if (this.isRunning()) this.scheduleFrame();
    } catch (error) { this.reportError(error); }
  }

  private isRunning(): boolean { return this.controller.status === PlayerStatus.PLAYING || this.controller.status === PlayerStatus.BRANCH_PLAYING; }

  private resumeAfterQuestion(blocking: boolean): void {
    const resume = blocking || this.questionPaused;
    this.questionPaused = false;
    const now = this.nowMs(), status = this.controller.status;
    if (status === PlayerStatus.INTERACTION_PAUSED) {
      if (this.controller.heldQuestionId === null && !(resume && this.controller.canResumeBranch)) return;
      this.controller.continueMain(now);
    } else if (resume && status === PlayerStatus.PAUSED) this.controller.continueMain(now);
    else if (resume && status === PlayerStatus.READY) { this.log.start(); this.controller.play(now); }
    else return;
    if (this.preparing) this.controller.setBuffering(true, this.nowMs());
  }

  /** Forget every answer: a restarted lesson asks its questions again. */
  private resetQuestions(): void {
    this.dismissedQuestions.clear(); this.questionPhase.clear(); this.answerSelections.clear(); this.numericAnswers.clear(); this.log.clearAnswers();
    this.openQuestion = null; this.countdown = null; this.questionPaused = false; this.resultsOpen = false; this.retryQueue.length = 0; this.assessmentSignature = '';
  }

  /** Dots on the timeline where the lesson asks something: white, then green (right) or amber (not right yet). */
  private updateMarks(): void {
    const questions = this.log.questions;
    if (this.marks.childElementCount !== questions.length) {
      this.marks.replaceChildren(...questions.map(({ tick }) => {
        const dot = this.host.ownerDocument.createElement('i');
        dot.style.left = `${((tick / this.controller.totalTicks) * 100).toFixed(2)}%`;
        return dot;
      }));
    }
    questions.forEach(({ question }, index) => {
      const record = this.log.record(question.id);
      this.marks.children[index]!.className = record?.attempts ? (record.correct ? 'is-right' : 'is-wrong') : '';
    });
  }

  private readonly onQuestionKey = (event: KeyboardEvent): void => {
    event.stopPropagation(); // the player's own shortcuts wait while a popup is open
    if (event.key === 'Escape') {
      if (this.resultsOpen) this.closeResults();
      else if (this.openQuestion && this.openQuestion.policy !== 1) this.finishQuestion();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = Array.from(this.assessment.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)'));
    const first = stops[0], last = stops.at(-1), active = this.host.ownerDocument.activeElement;
    if (!first || !last) return;
    if (event.shiftKey ? active === first : active === last) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
  };

  /** Any touch, scroll or key inside the popup means the learner is still reading: the countdown starts over. */
  private readonly onQuestionActivity = (): void => { if (this.countdown) this.countdown.left = this.countdown.total; };

  private async updateImages(frame: PlaybackFrame): Promise<void> {
    const win = this.host.ownerDocument.defaultView;
    if (!this.imageResolver || !win?.URL?.createObjectURL || !win.crypto?.subtle) return;
    for (const object of frame.state.objects.values()) {
      if (object.type !== 10 || !Array.isArray(object.geom)) continue;
      const assetId = Number((object.geom as unknown[])[0]);
      if (this.requestedImages.has(assetId)) continue;
      const asset = this.lesson.assets.find((candidate) => candidate.id === assetId && candidate.kind === 1);
      if (!asset) continue;
      this.requestedImages.add(assetId);
      try {
        const resolved = await this.imageResolver(assetId);
        if (!resolved || this.destroyed) continue;
        const size = resolved instanceof Blob ? resolved.size : resolved.byteLength;
        if (size !== asset.sizeBytes || size > 5_000_000) throw new Error('Image byte size or asset kind is invalid');
        const blob: Blob = resolved instanceof Blob ? resolved
          : resolved instanceof ArrayBuffer ? new Blob([resolved])
            : new Blob([resolved.slice().buffer]);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const verified = await verifyImageBytes(asset, this.lesson.strings, bytes,
          async (input) => new Uint8Array(await win.crypto.subtle.digest('SHA-256', input.slice().buffer as ArrayBuffer)));
        if (this.destroyed) continue;
        if (blob.type && blob.type !== verified.mime) throw new Error('Image Blob MIME does not match its descriptor');
        const url = win.URL.createObjectURL(new Blob([verified.bytes.slice().buffer as ArrayBuffer], { type: verified.mime }));
        this.pendingImageUrls.add(url);
        const image = this.host.ownerDocument.createElement('img');
        image.onload = () => {
          if (this.destroyed || image.naturalWidth !== verified.width || image.naturalHeight !== verified.height
            || image.naturalWidth * image.naturalHeight > 16_000_000) {
            this.pendingImageUrls.delete(url); win.URL.revokeObjectURL(url); this.objectUrls.delete(url); return;
          }
          this.pendingImageUrls.delete(url);
          this.objectUrls.add(url); this.resolvedImages.set(assetId, url);
          this.dispatch('assetready', { assetId });
          if (!this.destroyed) this.draw(this.controller.frame(this.nowMs()));
        };
        image.onerror = () => { this.pendingImageUrls.delete(url); win.URL.revokeObjectURL(url); };
        image.src = url;
      } catch (error) {
        if (this.destroyed) continue;
        this.dispatch('asseterror', { assetId, message: error instanceof Error ? error.message : 'Image validation failed' });
        this.showNotice('image', 'A picture did not load', 'The lesson will carry on without it.', 'Try again', () => { this.requestedImages.delete(assetId); this.drawCurrent(); });
      }
    }
  }

  /**
   * ADR 0080: caches for `MODEL` version 4 objects. Each is fetched through the host's asset resolver, checked against the lesson's asset record
   * (kind, size, SHA-256) and parsed (topology, counts, finite coordinates, budgets), then its mesh id, length and triangle budget are
   * matched to what the lesson declared. Anything else is refused with an `asseterror`; the picture keeps the fitted box.
   */
  private async loadDeformations(frame: PlaybackFrame): Promise<void> {
    for (const object of frame.state.spatial?.objects.values() ?? []) {
      if (object.generator !== SpatialGenerator.MODEL || object.generatorVersion !== 4) continue;
      const id = object.params[0]!;
      if (this.lesson.assets.some((item) => item.id === id && (item.kind === AssetKind.CLOTH || item.kind === AssetKind.PARTICLES || item.kind === AssetKind.COUPLING || item.kind === AssetKind.PHYSICS))) continue; // live cloth and particles have their own modules and paths (ADR 0090, 0102)
      if (this.deformState.has(id)) continue;
      this.deformState.set(id, 'loading');
      const fail = (message: string): void => { this.deformState.set(id, 'failed'); if (!this.destroyed) this.dispatch('asseterror', { assetId: id, message: `Cached deformation not shown: ${message}` }); };
      try {
        if (!this.loadDeform || !this.modelResolver) return fail('this host does not support cached deformation');
        const asset = this.lesson.assets.find((item) => item.id === id && item.kind === AssetKind.DEFORM);
        if (!asset) return fail('the lesson has no such deformation asset');
        const [mod, bytes] = await Promise.all([this.loadDeform(), this.modelResolver(id)]);
        if (this.destroyed) return;
        if (!bytes || bytes.byteLength !== asset.sizeBytes) return fail('size does not match the lesson');
        const hash = new Uint8Array(await this.window.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
        if (this.destroyed) return;
        if (hash.length !== asset.sha256.length || hash.some((value, index) => value !== asset.sha256[index])) return fail('SHA-256 does not match the lesson');
        const cache = mod.parseDeformCache(bytes); const h = cache.header;
        if (h.meshId !== (asset.altStringId === null ? '' : this.lesson.strings[asset.altStringId])) return fail('mesh id differs from the lesson');
        if (Math.abs(((h.frameCount - 1) * 10) / h.sampleRateHz - asset.durationTicks) > 1e-6) return fail('length differs from the lesson');
        if (h.indexCount / 3 > object.params[2]!) return fail('more triangles than the lesson declared');
        this.deformRegistry ??= new mod.DeformationRegistry();
        this.deformRegistry.bind(id, cache, 0);
        this.deformState.set(id, 'ready');
        this.draw(this.controller.frame(this.nowMs()));
      } catch (error) { fail(error instanceof Error ? error.message : 'unavailable'); }
    }
  }

  /**
   * ADR 0090: live cloth for `MODEL` version 4 objects whose asset is a cloth spec (kind 5). Fetched through the host's resolver, checked against the lesson's
   * asset record (size, SHA-256), parsed and validated, then its mesh id, length and the profile's triangle count are matched to what the lesson declared.
   * Nothing here runs unless the lesson names a cloth asset, so cached lessons never load the solver.
   */
  private async loadClothObjects(frame: PlaybackFrame): Promise<void> {
    for (const object of frame.state.spatial?.objects.values() ?? []) {
      if (object.generator !== SpatialGenerator.MODEL || object.generatorVersion !== 4) continue;
      const id = object.params[0]!;
      const asset = this.lesson.assets.find((item) => item.id === id && item.kind === AssetKind.CLOTH);
      if (!asset || this.clothState.has(id)) continue;
      this.clothState.set(id, 'loading');
      const fail = (message: string): void => { this.clothState.set(id, 'failed'); if (!this.destroyed) this.dispatch('asseterror', { assetId: id, message: `Live cloth not shown: ${message}` }); };
      try {
        if (!this.modelResolver) return fail('this host does not support live cloth');
        const [mod, bytes] = await Promise.all([this.loadCloth ? this.loadCloth().catch(() => null) : null, this.modelResolver(id)]);
        if (this.destroyed) return;
        if (!bytes || bytes.byteLength !== asset.sizeBytes) return fail('size does not match the lesson');
        const hash = new Uint8Array(await this.window.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
        if (this.destroyed) return;
        if (hash.length !== asset.sha256.length || hash.some((value, index) => value !== asset.sha256[index])) return fail('SHA-256 does not match the lesson');
        if (!mod) { if (await this.showClothRecording(id, bytes, asset, object.params[2]!)) return; return fail('this host does not support live cloth'); }
        const spec = mod.parseClothSpec(bytes);
        if (spec.meshId !== (asset.altStringId === null ? '' : this.lesson.strings[asset.altStringId])) return fail('mesh id differs from the lesson');
        if (spec.durationTicks !== asset.durationTicks) return fail('length differs from the lesson');
        if ((spec.version === 2) !== (this.lesson.strings[asset.mimeStringId] === CLOTH2_MIME)) return fail('the cloth version differs from what the lesson declares');
        if (spec.coupling === 'world' && this.lesson.assets.some((a) => a.kind === AssetKind.COUPLING)) {
          // ADR 0104: the lesson declares the world itself; the coupling module builds the solver for this cloth
          this.coupledCloth.add(id); this.clothState.set(id, 'ready'); return;
        }
        if (spec.coupling === 'world') {
          // I11: driven by the world coordinator the host supplies through `loadWorld`; this player binds no scripted solver for it
          if (!this.loadWorld) return fail('this lesson needs a world host and none was supplied');
          this.coupledCloth.add(id); this.clothState.set(id, 'ready'); this.draw(this.controller.frame(this.nowMs())); return;
        }
        this.clothRegistry ??= new mod.LiveClothRegistry(this.clothProfile);
        try {
          if (this.clothRegistry.triangles > object.params[2]!) throw new Error('more triangles than the lesson declared');
          // when the lesson has more cloth than this profile runs live, one that carries a recording yields, whatever order they load in
          if (spec.fallback !== undefined && this.lesson.assets.filter((a) => a.kind === AssetKind.CLOTH).length > (this.clothRegistry.profile?.maxActive ?? Infinity)) throw new Error('no live cloth slot for this one');
          if (spec.rig !== undefined) {
            const rig = [...frame.state.spatial!.objects.values()].sort((a, b) => a.order - b.order)[spec.rig];
            if (!rig || rig.generator !== SpatialGenerator.MODEL || rig.generatorVersion !== 3) throw new Error('the cloth names no skinned model to follow');
            const model = await this.verifiedAsset(rig.params[0]!);
            if (this.destroyed) return;
            this.clothRegistry.bindModel!(rig.params[0]!, model);
          }
          this.clothRegistry.bind(id, spec, 0);
        } catch (error) { if (await this.showClothRecording(id, bytes, asset, object.params[2]!)) return; throw error; } // this profile cannot run it live
        this.clothState.set(id, 'ready');
        this.draw(this.controller.frame(this.nowMs()));
      } catch (error) { fail(error instanceof Error ? error.message : 'unavailable'); }
    }
  }

  /**
   * Student input for a live cloth (a pin on/off or a pin/collider target the lesson lists as interactive). Transient: it acts on the time that plays
   * from now on and is discarded by a backward seek or restart. A cached deformation (asset kind 4) is refused, visibly, and the live solver is not started for it.
   */
  setClothInput(assetId: number, key: string, value: number | null): ClothInputResult {
    const rec = this.lesson.assets.find((item) => item.id === assetId);
    if (!rec) return { ok: false, reason: 'the lesson has no such asset' };
    if (rec.kind === AssetKind.DEFORM) return { ok: false, reason: 'a cached deformation is a recording and cannot be manipulated' };
    if (rec.kind !== AssetKind.CLOTH) return { ok: false, reason: 'that asset is not a live cloth' };
    if (this.coupledCloth.has(assetId)) {
      const driver = this.coupling?.world ?? this.world;
      if (!driver?.input) return { ok: false, reason: 'the world driving this cloth is not ready' };
      if (value === null) return { ok: false, reason: 'a world-coupled cloth keeps its input history; send a value instead' };
      return driver.input(key, value);
    }
    if (!this.clothRegistry || this.clothState.get(assetId) !== 'ready') return { ok: false, reason: 'the live cloth is not ready' };
    return this.clothRegistry.setInput(assetId, key, value);
  }
  /**
   * ADR 0102: live particles for a MODEL version 4 anchor naming a particle declaration (kind 7). Nothing here runs unless the lesson names one.
   * A recording is used only when the live module is unavailable AND the declaration names one (the parser refuses that for interactive emitters),
   * and it is always announced.
   */
  private async loadParticleObjects(frame: PlaybackFrame): Promise<void> {
    for (const object of frame.state.spatial?.objects.values() ?? []) {
      if (object.generator !== SpatialGenerator.MODEL || object.generatorVersion !== 4) continue;
      const id = object.params[0]!;
      if (!this.lesson.assets.some((a) => a.id === id && a.kind === AssetKind.PARTICLES) || this.particleState.has(id)) continue;
      this.particleState.set(id, 'loading');
      const fail = (message: string): void => { this.particleState.set(id, 'failed'); if (!this.destroyed) this.dispatch('asseterror', { assetId: id, message: `Live particles not shown: ${message}` }); };
      try {
        if (!this.modelResolver) return fail('this host cannot resolve lesson assets');
        const bytes = await this.verifiedAsset(id);
        if (this.destroyed) return;
        const module = this.loadParticles && this.loadGpu ? await this.loadParticles().catch(() => null) : null;
        if (this.destroyed) return;
        if (!module) { if (await this.showParticleRecording(id, bytes, object.params[2]!)) return; return fail('this host does not support live particles'); }
        const spec = module.parseParticlesSpec(bytes);
        const record = this.lesson.assets.find((a) => a.id === id)!;
        if ((spec.version === 2) !== (this.lesson.strings[record.mimeStringId] === PARTICLES2_MIME)) return fail('the particle version differs from what the lesson declares');
        const registry = (this.particles ??= new module.LiveParticleRegistry());
        if (spec.emitters.some((e) => e.bone !== null)) {
          const parent = frame.state.spatial!.objects.get(object.parent);
          if (!parent || parent.generator !== SpatialGenerator.MODEL || parent.generatorVersion !== 3) return fail('a bone emitter must be a child of a skinned model');
          const model = await this.verifiedAsset(parent.params[0]!);
          if (this.destroyed) return;
          registry.bindModel(parent.params[0]!, model);
        }
        registry.bind(id, spec);
        this.particleState.set(id, 'ready');
        this.draw(this.controller.frame(this.nowMs()));
      } catch (error) { fail(error instanceof Error ? error.message : 'unavailable'); }
    }
  }

  private async showParticleRecording(id: number, bytes: Uint8Array, maxTriangles: number): Promise<boolean> {
    let spec: { fallback?: unknown; emitters?: { interactive?: unknown }[] };
    try { spec = JSON.parse(new TextDecoder().decode(bytes)) as typeof spec; } catch { return false; }
    if (spec.emitters?.some((e) => e.interactive === true) !== false) return false;
    if (!(await this.bindRecording(id, spec.fallback, maxTriangles))) return false;
    this.particleState.set(id, 'ready');
    this.announceRecording(id, 'particles');
    return true;
  }

  /** ADR 0090: a cloth nobody can manipulate may carry a recording of itself. The live module may be absent, so the spec is read here without it. */
  private async showClothRecording(id: number, bytes: Uint8Array, asset: { altStringId: number | null; durationTicks: number }, maxTriangles: number): Promise<boolean> {
    let spec: { fallback?: unknown; interactive?: unknown; coupling?: unknown };
    try { spec = JSON.parse(new TextDecoder().decode(bytes)) as typeof spec; } catch { return false; }
    if (!Array.isArray(spec.interactive) || spec.interactive.length || spec.coupling === 'world') return false;
    const meshId = asset.altStringId === null ? '' : this.lesson.strings[asset.altStringId];
    if (!(await this.bindRecording(id, spec.fallback, maxTriangles, { meshId, durationTicks: asset.durationTicks }))) return false;
    this.clothState.set(id, 'ready');
    this.announceRecording(id, 'cloth');
    return true;
  }

  /** Binds the lesson's `deformcache1` asset with this SHA-256 under the live asset's id. False when there is none or it does not fit. */
  private async bindRecording(id: number, fallback: unknown, maxTriangles: number, expect?: { meshId: string | undefined; durationTicks: number }): Promise<boolean> {
    if (typeof fallback !== 'string' || !this.loadDeform) return false;
    const record = this.lesson.assets.find((a) => a.kind === AssetKind.DEFORM && Array.from(a.sha256, (v) => v.toString(16).padStart(2, '0')).join('') === fallback);
    if (!record) return false;
    const [module, data] = await Promise.all([this.loadDeform(), this.verifiedAsset(record.id)]);
    if (this.destroyed) return true;
    const cache = module.parseDeformCache(data); const h = cache.header;
    if (h.indexCount / 3 > maxTriangles) return false;
    if (expect && (h.meshId !== expect.meshId || Math.abs(((h.frameCount - 1) * 10) / h.sampleRateHz - expect.durationTicks) > 1e-6)) return false;
    this.deformRegistry ??= new module.DeformationRegistry();
    this.deformRegistry.bind(id, cache, 0);
    return true;
  }

  private announceRecording(id: number, what: 'particles' | 'cloth'): void {
    if (this.destroyed) return;
    this.dispatch('asseterror', { assetId: id, message: `Live ${what} unavailable: showing the lesson\u2019s recording, which cannot be changed.` });
    this.draw(this.controller.frame(this.nowMs()));
  }

  /** Student control of an emitter the lesson marks interactive. Transient: discarded by a backward seek, restart or scene change. */
  setParticleInput(assetId: number, emitterId: string, value: number | null): { ok: true } | { ok: false; reason: string } {
    if (!this.particles || this.particleState.get(assetId) !== 'ready') return { ok: false, reason: 'the live particles are not ready' };
    const result = this.particles.setInput(assetId, emitterId, value);
    if (result.ok) this.drawCurrent();
    return result;
  }
  particleInfo(): { emitters: number; capacity: number; active: number; bytes: number } | null { return this.particles?.info() ?? null; }

  private streamsRegions(): boolean {
    return this.loadRegions !== undefined && this.modelResolver !== undefined && this.regionState !== 'failed' && this.lesson.assets.some((a) => a.kind === AssetKind.REGIONS);
  }

  private async verifiedAsset(id: number, signal?: AbortSignal): Promise<Uint8Array> {
    const asset = this.lesson.assets.find((a) => a.id === id);
    const bytes = asset ? await this.modelResolver!(id, signal) : null;
    if (!asset || !bytes || bytes.byteLength !== asset.sizeBytes) throw new Error('Asset byte size mismatch');
    const hash = new Uint8Array(await this.window.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
    if (hash.some((value, index) => value !== asset.sha256[index])) throw new Error('Asset hash mismatch');
    return this.compressed(id) ? this.expand(bytes) : bytes;
  }

  private compressed(id: number): boolean {
    return this.lesson.assets.some((a) => a.id === id && a.kind === AssetKind.MODEL && MESHOPT_MIMES.includes(this.lesson.strings[a.mimeStringId] ?? ''));
  }

  /** Called only after the compressed bytes match the lesson's SHA-256. */
  private async expand(bytes: Uint8Array): Promise<Uint8Array> {
    const [{ decodeMeshoptGlb }, decoder] = await Promise.all([import('@vession/runtime/meshopt'), this.loadMeshopt!()]);
    return decodeMeshoptGlb(bytes, decoder);
  }

  /** Follow the authored camera: load what the view needs, release what it left. Presentation only; the lesson's objects and state are unaffected. */
  private async updateRegions(frame: PlaybackFrame): Promise<void> {
    const spatial = frame.state.spatial;
    if (!spatial || !this.streamsRegions() || this.regionState === 'loading') return;
    try {
      if (!this.regions) {
        this.regionState = 'loading';
        const record = this.lesson.assets.find((a) => a.kind === AssetKind.REGIONS)!;
        const [module, bytes] = await Promise.all([this.loadRegions!(), this.verifiedAsset(record.id)]);
        if (this.destroyed) return;
        const declaration = module.parseRegionsAsset(bytes, new Map(this.lesson.assets.filter((a) => a.kind === AssetKind.MODEL).map((a) => [a.id, a] as const)));
        const residency = new module.RegionResidency<Uint8Array>(declaration.regions, {
          profile: this.regionProfile,
          load: async (hash, signal) => { const id = declaration.assetOf.get(hash)!; const value = await this.verifiedAsset(id, signal); signal.throwIfAborted(); this.regionBytes.set(id, value); this.regionEvictions.delete(id); return value; },
          // the GPU copy is freed only after the picture has stopped using it
          release: (hash) => { const id = declaration.assetOf.get(hash)!; this.regionBytes.delete(id); this.regionEvictions.add(id); },
        });
        this.regions = { module, declaration, residency };
        this.regionState = 'ready';
      }
      const { sampleSpatial } = await import('@vession/runtime/spatial');
      if (this.destroyed || !this.regions) return;
      const { target, eye } = sampleSpatial(spatial, frame.state.tick).camera;
      const at = this.regionView;
      const moved = at ? Math.hypot(target[0] - at[0], target[1] - at[1], target[2] - at[2]) : Infinity;
      // While an update is loading, only a jump (a seek) replaces it and cancels its loads; steady motion waits, so it always makes progress.
      if (moved < 0.5 || (this.regionBusy && moved < 5)) return;
      this.regionView = [target[0], target[1], target[2]];
      const { module, declaration, residency } = this.regions;
      const jumped = moved >= 5;
      const run = ++this.regionRun;
      this.regionBusy = true;
      if (jumped) this.setPreparing(true); // hold the clock until a first view or a seek has its assets
      try {
        const report = await residency.update({ position: this.regionView, eye: [eye[0], eye[1], eye[2]] });
        if (this.destroyed || report.stale) return;
        const next = module.regionVariantMap(declaration, report.resident);
        this.regionTextured ??= new Set(this.modelRequests().filter((r) => r.textured).map((r) => r.asset));
        await this.gpu?.preloadModels?.([...next].flatMap(([base, v]) => (v ? [{ ...v, textured: this.regionTextured!.has(base) }] : [])));
        if (this.destroyed || run !== this.regionRun) return;
        this.regionVariants = next;
        if (report.blocked.length) this.dispatch('asseterror', { message: `Region not available: ${report.blocked.join(', ')}` });
        this.dispatch('regionchange', report);
        this.drawCurrent();
        for (const id of this.regionEvictions) this.gpu?.evictModel?.(id);
        this.regionEvictions.clear();
      } finally {
        if (run === this.regionRun) {
          this.regionBusy = false;
          if (jumped) this.setPreparing(false);
          if (!this.destroyed) this.drawCurrent(); // pick up motion that happened while loading
        }
      }
    } catch (error) {
      if (this.destroyed) return;
      this.regionState = 'failed'; // fall back to ordinary model loading
      this.dispatch('asseterror', { message: error instanceof Error ? error.message : 'Region declaration unavailable' });
      this.drawCurrent();
    }
  }

  /** The inputs a student may set on a live cloth and how the solver was pinned (empty for anything else). */
  clothInputs(assetId: number): { key: string; min: number; max: number }[] { return this.clothRegistry?.inputs(assetId) ?? []; }
  clothInfo(assetId: number): ReturnType<LiveClothSourceLike['info']> { return this.clothRegistry?.info(assetId) ?? null; }

  /** GLB models for the vector picture of a Pure 3D scene: verified like any asset, then decoded in memory. */
  private async loadSpatialModels(frame: PlaybackFrame): Promise<void> {
    if (!this.modelResolver) return;
    for (const object of frame.state.spatial?.objects.values() ?? []) {
      // A textured model (version 2) is GPU only; the vector picture keeps its fitted box.
      if (object.generator !== SpatialGenerator.MODEL || object.generatorVersion !== 1) continue;
      const id = object.params[0]!;
      if (this.streamsRegions()) continue; // streamed models are GPU only; the vector picture keeps the fitted box
      if (this.pendingModels.has(id) || this.spatialModels.has(id)) continue;
      this.pendingModels.add(id);
      try {
        const asset = this.lesson.assets.find(item => item.id === id && item.kind === AssetKind.MODEL);
        if (!asset || asset.sizeBytes > 5_000_000) throw new Error('Unsupported model descriptor');
        const bytes = await this.modelResolver(id);
        if (this.destroyed) return;
        if (!bytes || bytes.byteLength !== asset.sizeBytes) throw new Error('Model byte size mismatch');
        const hash = new Uint8Array(await this.window.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
        if (this.destroyed) return;
        if (hash.length !== asset.sha256.length || hash.some((value, index) => value !== asset.sha256[index])) throw new Error('Model hash mismatch');
        const { extractGlbModel } = await import('@vession/runtime/spatial'); // ADR 0070 B: GLB parsing is loaded only when a model asset exists
        if (this.destroyed) return;
        const plain = this.compressed(id) ? await this.expand(bytes) : bytes;
        if (this.destroyed) return;
        this.spatialModels.set(id, extractGlbModel(plain, object.params[2]!));
        this.draw(this.controller.frame(this.nowMs()));
      } catch (error) {
        if (!this.destroyed) this.dispatch('asseterror', { assetId: id, message: error instanceof Error ? error.message : 'Model unavailable' });
      }
    }
  }

  private async loadModels(frame: PlaybackFrame): Promise<void> {
    if (!this.modelResolver) return;
    for (const object of frame.state.objects.values()) {
      if (object.type !== ObjectType.PRIMITIVE_3D || !Array.isArray(object.geom) ||
        object.geom[4] !== 6 || !Array.isArray(object.geom[5])) continue;
      const id = Number(object.geom[5][0]);
      if (this.pendingModels.has(id) || this.models.has(id)) continue;
      this.pendingModels.add(id);
      try {
        const asset = this.lesson.assets.find(item => item.id === id && item.kind === AssetKind.MODEL);
        if (!asset || asset.sizeBytes > 5_000_000 ||
          this.lesson.strings[asset.mimeStringId] !== 'application/vnd.vession.mesh+json') throw new Error('Unsupported model descriptor');
        const bytes = await this.modelResolver(id);
        if (this.destroyed) return;
        if (!bytes || bytes.byteLength !== asset.sizeBytes) throw new Error('Model byte size mismatch');
        const hash = new Uint8Array(await this.window.crypto.subtle.digest('SHA-256', bytes.slice().buffer));
        if (this.destroyed) return;
        if (hash.length !== asset.sha256.length || hash.some((value, index) => value !== asset.sha256[index])) throw new Error('Model hash mismatch');
        const { parseModel } = await import('./model.js');
        const edges = parseModel(bytes);
        if (this.destroyed) return;
        this.models.set(id, edges);
        this.draw(this.controller.frame(this.nowMs()));
      } catch (error) {
        if (!this.destroyed) this.dispatch('asseterror', { assetId: id, message: error instanceof Error ? error.message : 'Model unavailable' });
      }
    }
  }

  private imageUrlsForState(frame: PlaybackFrame): ReadonlyMap<number, string> {
    const urls = new Map<number, string>();
    for (const object of frame.state.objects.values()) {
      if (object.type === 10) {
        const url = this.resolvedImages.get(Number((object.geom as unknown[])[0]));
        if (url) urls.set(object.id, url);
      }
    }
    return urls;
  }

  private updateCaption(frame: PlaybackFrame): void {
    const cue = this.lesson.narration.find((item) => item.sceneId === frame.sceneId
      && item.startTick <= frame.sceneTick && frame.sceneTick < item.startTick + item.durationTicks);
    const key = cue ? `${cue.sceneId}:${cue.cueId}` : null;
    if (key === this.lastCaptionKey) return;
    this.lastCaptionKey = key;
    this.caption.textContent = cue ? (this.lesson.strings[cue.textStringId] ?? '') : '';
    this.caption.hidden = !this.captionsToggle.checked;
  }

  private updateControls(): void {
    this.tutor?.update();
    const status = this.controller.status;
    const playing = status === PlayerStatus.PLAYING || status === PlayerStatus.BRANCH_PLAYING || status === PlayerStatus.BUFFERING;
    const waitingForActivity = status === PlayerStatus.INTERACTION_PAUSED && !this.controller.canResumeBranch;
    this.playButton.disabled = status === PlayerStatus.SEEKING || waitingForActivity;
    this.rateSelect.value = String(this.controller.rate);
    if (this.chrome === 'legacy') {
      this.playButton.textContent = playing ? 'Pause' : 'Play';
      this.playButton.setAttribute('aria-label', playing ? 'Pause lesson' : 'Play lesson');
    }
    this.statusLabel.textContent = this.controller.heldQuestionId !== null ? 'Waiting for your answer'
      : waitingForActivity ? 'Paused for interaction. Use the activity controls to continue.' : statusText(status);
    this.updateChromeState(playing, status === PlayerStatus.ENDED, waitingForActivity || status === PlayerStatus.ERROR || status === PlayerStatus.BUFFERING);
    const state = this.getState();
    const signature = `${state.status}:${state.rate}:${state.muted}:${state.voiceMode}`;
    if (signature !== this.stateSignature) {
      this.stateSignature = signature;
      this.dispatch('statechange', state);
    }
  }

  // ---- Portable chrome (showAdvancedControls) -------------------------------------------------------------------

  /** Presentation only: re-mounts optional controls in place. Time, answers, the renderer and the lesson are untouched. */
  setAdvancedControls(enabled: boolean): void {
    this.ensureAlive();
    this.applyChrome(enabled ? 'advanced' : 'simple');
  }

  private setIcon(button: HTMLButtonElement, name: string, label?: string): void {
    if (label !== undefined) { button.setAttribute('aria-label', label); button.title = label; }
    if (button.dataset.icon === name) return;
    button.dataset.icon = name;
    button.replaceChildren(makeIcon(this.host.ownerDocument, name));
  }

  /** Make `parent`'s children exactly `wanted`, moving only nodes that are out of place (a focused node is never re-inserted needlessly). */
  private syncChildren(parent: Node, wanted: readonly Node[]): void {
    wanted.forEach((node, index) => {
      const current = parent.childNodes[index] ?? null;
      if (current !== node) parent.insertBefore(node, current);
    });
    while (parent.childNodes.length > wanted.length) parent.lastChild?.remove();
  }

  private applyChrome(mode: 'simple' | 'advanced'): void {
    const doc = this.host.ownerDocument;
    const p = this.parts;
    const advanced = mode === 'advanced';
    const hadFocus = doc.activeElement && this.root.contains(doc.activeElement) ? doc.activeElement : null;
    this.closeSettings();
    this.chrome = mode;
    this.root.classList.add('vp-pro');
    this.root.classList.toggle('vp-advanced-mode', advanced);
    this.root.classList.toggle('vp-simple-mode', !advanced);
    if (!p.iconsPainted) {
      p.iconsPainted = true;
      // Only narration modes this lesson and this browser can honestly provide stay in the menu.
      const speech = Boolean((this.window as unknown as { speechSynthesis?: unknown }).speechSynthesis);
      for (const option of Array.from(p.voiceSelect.options)) {
        if ((option.value === 'recorded' && !p.hasAudio) || (option.value === 'tts' && !(speech && p.hasCaptions))) option.remove();
      }
      for (const [button, icon, label] of [
        [p.restart, 'restart', 'Restart lesson'], [p.fullscreen, 'fullscreen', 'Full screen'], [p.settings, 'settings', 'Settings'],
        [p.cc, 'cc', 'Captions'], [this.previousButton, 'previous', 'Previous scene'],
        [this.nextButton, 'next', 'Next scene'],
      ] as const) { this.setIcon(button, icon, label); button.classList.add('vp-icon'); }
      p.restart.classList.add('vp-icon'); p.sound.classList.add('vp-icon');
      p.fullscreen.setAttribute('aria-label', 'Toggle full screen');
      p.settings.setAttribute('aria-label', 'Show advanced settings');
      p.settings.title = 'Settings';
    }
    if (!p.body.parentNode) { this.stage.before(p.body); }
    this.syncChildren(p.body, [this.stage]);
    const bar = Array.from(this.root.children).find((node) => node.classList.contains('vp-interaction'));
    let anchor: Element = p.body;
    for (const node of [bar, this.caption, p.controls, this.statusLabel].filter((x): x is Element => Boolean(x))) {
      if (anchor.nextElementSibling !== node) anchor.after(node);
      anchor = node;
    }
    if (p.heading.parentNode) p.heading.remove();
    if (p.reading.previousElementSibling !== this.statusLabel) this.statusLabel.after(p.reading);
    this.caption.classList.toggle('vp-has-captions', p.hasCaptions);
    this.caption.hidden = !p.hasCaptions || !this.captionsToggle.checked;
    const fullscreenOk = doc.fullscreenEnabled === true;
    const scenes = this.controller.timeline.entries.length > 1;
    this.syncChildren(p.timeline, [p.track]);
    this.syncChildren(p.main, [
      this.playButton, p.restart, ...(advanced && scenes ? [this.previousButton, this.nextButton] : []), this.timeLabel, p.spacer, ...(p.logo ? [p.logo] : []),
      ...(p.hasAudio || this.speaks ? [p.sound] : []), ...(p.hasCaptions ? [p.cc] : []),
      ...(advanced ? [p.settings] : []),
      ...(fullscreenOk ? [p.fullscreen] : []),
    ]);
    const settingsItems: Node[] = advanced ? [
      p.rateLabel, ...(p.voiceSelect.options.length > 1 ? [p.voiceLabel] : []), ...(p.hasAudio || this.speaks ? [p.volumeLabel] : []),
      p.zoomOut, p.zoomIn, ...(p.has3d ? [p.resetCamera] : []), ...(this.annotation?.controls ?? []),
      ...(this.log.questions.length > 0 ? [this.autoContinueLabel] : []),
    ] : [];
    this.syncChildren(this.advanced, settingsItems);
    this.syncChildren(p.controls, advanced ? [p.timeline, p.main, this.advanced] : [p.timeline, p.main]);
    if (!advanced && p.narrationStatus.parentNode) p.narrationStatus.remove();
    else if (advanced && !p.narrationStatus.parentNode) this.root.append(p.narrationStatus);
    this.updateControls();
    // A control that was focused and is now gone (panel closed, mode changed): keep keyboard focus on something visible.
    if (hadFocus && !hadFocus.isConnected) (this.playButton as HTMLElement).focus({ preventScroll: true });
  }

  private readonly onSoundClick = (): void => {
    const on = this.voiceMode !== 'none' && !this.muted;
    if (on) { this.setMuted(true); return; }
    // An explicit click is the learner's own request for sound; nothing is switched on at load.
    if (this.voiceMode === 'none') this.setVoiceMode(this.canRecord || !this.speaks ? 'recorded' : 'tts');
    this.setMuted(false);
  };

  /** Pro-chrome state that follows the player's one state: icons, pressed flags, and which status text is worth showing. */
  private updateChromeState(playing: boolean, ended: boolean, attention: boolean): void {
    if (this.chrome === 'legacy') return;
    const p = this.parts;
    if (ended) this.setIcon(this.playButton, 'restart', 'Replay lesson');
    else this.setIcon(this.playButton, playing ? 'pause' : 'play', playing ? 'Pause lesson' : 'Play lesson');
    p.restart.style.display = ended ? 'none' : ''; // Replay already restarts; two identical buttons would only confuse
    const soundOn = this.voiceMode !== 'none' && !this.muted;
    this.setIcon(p.sound, soundOn ? 'sound' : 'muted', 'Narration sound');
    p.sound.setAttribute('aria-pressed', String(soundOn));
    p.cc.setAttribute('aria-pressed', String(this.captionsToggle.checked));
    this.statusLabel.classList.toggle('vp-attention', attention);
  }

  private button(label: string, accessibleName: string): HTMLButtonElement {
    const button = this.host.ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-label', accessibleName);
    return button;
  }

  private createStyles(): HTMLStyleElement {
    const style = this.host.ownerDocument.createElement('style');
    style.textContent = `
      .vession-player{box-sizing:border-box;background:#fff;color:#000;border:1px solid #222;padding:16px;font:16px/1.5 var(--vp-font);max-width:100%;}
      .vession-player *{box-sizing:border-box}.vp-title{margin:0 0 12px;font-size:1.25rem}.vp-interaction{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-top:8px;padding:6px 10px;background:#fff;color:#000;border:1px solid #000;font:inherit}.vp-interaction button{min-height:44px;padding:6px 10px;border:1px solid #222;background:#fff;color:#000;font:inherit}.vp-interaction[hidden]{display:none}.vp-stage{height:clamp(min(320px,52vh),58vh,720px);min-width:0;position:relative;overflow:hidden;border:1px solid #777;background:#fff}
      .vp-caption{min-height:1.5em;margin:8px 0}.vp-controls{display:flex;flex-wrap:wrap;align-items:center;gap:8px}.vp-controls button,.vp-rate-label select{min-height:40px;padding:6px 10px;background:#fff;color:#000;border:1px solid #222;border-radius:4px;font:inherit}
      .vp-simulations{display:grid;gap:12px;margin-top:16px}.vp-simulation{border:1px solid #555;padding:12px}.vp-simulation-variable{display:grid;grid-template-columns:minmax(8rem,1fr) minmax(8rem,2fr) 4rem;align-items:center;gap:10px;margin:8px 0}.vp-simulation input[type=range]{width:100%;accent-color:#000}.vp-simulation button,.vp-simulations>button{min-height:40px;padding:6px 10px;margin:4px;border:1px solid #222;background:#fff;color:#000;font:inherit}.vp-simulation-error{color:#8b0000;margin:0}
      .vp-simulations[hidden]{display:none}.vp-simulation{min-width:0}.vp-simulation input[type=number]{width:100%;font:inherit}.vp-geometry svg{display:block;width:100%;height:200px}.vp-geometry p{margin:4px 0 12px}.vp-geometry-handle.is-editable{cursor:grab;touch-action:none}.vp-geometry-handle.is-editable:active{cursor:grabbing}
      .vp-controls{margin-bottom:12px}.vp-controls button:disabled{opacity:.5}.vp-controls select{font:inherit;max-width:100%;min-height:44px}.vp-simulation,.vp-caption{overflow-wrap:anywhere}.vp-controls input[type=range]{min-height:44px;max-width:100%}
      @media(max-width:480px){.vp-simulation-variable{grid-template-columns:minmax(0,1fr) 5rem}.vp-simulation-variable span{grid-column:1/-1}}
      .vp-seek{flex:1 1 180px;min-width:140px;accent-color:#000}.vp-time{white-space:nowrap;font-variant-numeric:tabular-nums}.vp-status{display:block;margin-top:6px;min-height:1.5em}
      .vession-player :focus-visible{outline:3px solid #0057b8;outline-offset:2px}.vp-offer-row{display:flex;align-items:center;justify-content:flex-end;gap:10px;min-height:46px;padding:3px 0}.vp-offer{min-height:40px;padding:8px 16px;border:0;border-radius:999px;background:#0b2a55;color:#fff;font:600 .9rem/1.2 system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 10px rgba(15,23,42,.35)}.vp-offer[hidden],.vp-offer-bar[hidden],.vp-offer-time[hidden]{display:none}.vp-offer-open{width:44px;height:44px;min-height:44px;padding:0;display:inline-grid;place-items:center;max-width:100%}.vp-offer-close{width:44px;height:44px;padding:0;font-size:1.5rem}.vp-offer-continue{background:#1a56db}.vp-offer-bar{position:absolute;z-index:19;left:0;right:0;bottom:0;height:5px;background:#dbe3ef}.vp-offer-bar span{display:block;height:100%;background:#1a56db}.vp-offer-time{margin-right:auto;font:.8rem system-ui,sans-serif;color:#0b2a55}@media(max-width:600px){.vession-player{padding:10px}.vp-stage{height:50vh;min-height:280px}.vp-controls button{flex:1 1 auto}}
      .vession-player{min-width:0}.vession-player button,.vession-player select,.vession-player input[type=number],.vession-player summary{min-height:44px;font:inherit}
      .vession-player button,.vession-player select,.vession-player input[type=number]{background:#fff;color:#000;border:1px solid #222;max-width:100%}
      .vession-player fieldset{min-width:0;max-width:100%}.vession-player legend,.vp-reading{overflow-wrap:anywhere}
      .vp-reading{color:#000;background:#fff}.vp-reading summary{padding:8px 0;cursor:pointer}
      .vp-gpu .vp-spatial-face{fill-opacity:0;stroke-opacity:0}.vp-gpu-canvas{z-index:0}.vp-gpu .vp-spatial-dots{display:none}
      .vp-spatial-ring{display:none}.vession-player [data-vp-interactive="object"]>.vp-spatial-ring{display:inline}
      .vession-player [aria-label="3D orientation controls"] label{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      .vession-player [aria-label="3D orientation controls"] input{flex:1;min-width:80px;max-width:100%;min-height:44px;accent-color:#000}
      .vp-controls>*{min-width:0;max-width:100%}.vp-controls label{display:flex;flex-wrap:wrap;gap:4px}.vp-controls .vp-seek{min-width:80px}
      .vp-controls{display:grid;gap:8px}.vp-timeline,.vp-main,.vp-advanced{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
      .vp-timeline .vp-seek{flex:1 1 200px}.vp-controls{position:relative}.vp-advanced{position:absolute;z-index:20;bottom:100%;right:0;max-width:min(420px,100%);padding:10px;background:#fff;color:#000;border:1px solid #222;border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,.25)}.vp-advanced[hidden]{display:none}
      .vp-icon::before{display:inline-block;margin-right:6px}
      .vp-icon[aria-label="Play lesson"]::before{content:"▶"}.vp-icon[aria-label="Pause lesson"]::before{content:"⏸"}
      .vp-icon[aria-label="Go to previous scene"]::before{content:"⏮"}.vp-icon[aria-label="Go to next scene"]::before{content:"⏭"}
      .vp-icon[aria-label="Toggle full screen"]::before{content:"⛶"}.vp-icon[aria-label="Reset camera view"]::before{content:"⌖"}
      .vp-icon[aria-label="Mute narration"]::before{content:"🔊"}.vp-icon[aria-label="Mute narration"][aria-pressed="true"]::before{content:"🔇"}
      .vp-icon[aria-controls]::before{content:"⚙"}
      .vession-player{border-color:#e4e4e4;border-radius:14px}.vp-stage{border-color:#e4e4e4;border-radius:10px}
      .vession-player button{border:1px solid #d4d4d4;border-radius:999px;padding:6px 14px;cursor:pointer;transition:border-color .15s,background-color .15s}
      .vession-player button:hover:not(:disabled){border-color:#111}.vession-player button:disabled{cursor:default}
      .vp-main button[aria-label="Play lesson"],.vp-main button[aria-label="Pause lesson"]{background:var(--vp-accent);color:var(--vp-on-accent);border-color:var(--vp-accent);min-width:96px}
      .vp-main button[aria-label="Play lesson"]:hover,.vp-main button[aria-label="Pause lesson"]:hover{opacity:.88}
      .vp-timeline .vp-seek{accent-color:var(--vp-accent-line);cursor:pointer}.vp-time{font-size:.9em;color:#333}.vp-controls{margin:10px 0 4px}.vp-status{font-size:.85em;color:#555;margin-top:0}
      .vp-main .vp-icon[aria-controls]{margin-left:auto}.vp-advanced{border-color:#e4e4e4;border-radius:12px}
      @media(prefers-reduced-motion:reduce){.vession-player button{transition:none}}
      .vession-player.vp-pro{position:relative;container-type:inline-size;padding:0;border:1px solid #e4e4e4;border-radius:12px;overflow:hidden;background:#fff;color:#000}
      .vp-pro .vp-body{display:grid;grid-template-columns:minmax(0,1fr);background:#fff}
      .vp-pro .vp-stage{height:clamp(240px,52vh,640px);border:0;border-radius:0;background:#fff}
      .vp-pro .vp-caption{margin:0;padding:6px 16px;text-align:center;font-size:1rem;background:#fff}.vp-pro .vp-caption.vp-has-captions{min-height:3.2em}.vp-pro .vp-caption[hidden]{display:none}
      .vp-pro .vp-interaction{margin:0;padding:8px 16px;border:0;border-top:1px solid #e4e4e4}
      .vp-pro .vp-simulations{margin:0;padding:12px 16px}
      .vp-pro .vp-controls{display:block;margin:0;padding:0 12px 8px;border-top:1px solid #e4e4e4}
      .vp-pro .vp-timeline{display:block}.vp-pro .vp-seek{display:block;width:100%;min-width:0;min-height:32px;margin:6px 0 0;padding:0;accent-color:var(--vp-accent-line)}
      .vp-pro .vp-main{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      .vp-pro .vp-main button{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:44px;min-width:44px;height:44px;min-height:44px;margin:0;padding:0;border:1px solid transparent;border-radius:8px;background:#fff;color:#000}
      .vp-pro .vp-main button:hover{background:#f1f1f1}
      .vp-pro .vp-main button[aria-pressed="true"],.vp-pro .vp-main button[aria-expanded="true"]{background:#eee;border-color:#d4d4d4}
      .vp-pro .vp-main button:disabled{opacity:.4}
      .vp-pro .vp-main .vp-icon::before,.vp-pro .vp-icon[aria-controls]::before{content:none}
      .vp-pro .vp-svg{display:block;width:24px;height:24px}
      .vp-pro .vp-time{display:inline-flex;align-items:center;min-height:44px;padding:0 4px;font-size:.9rem;color:#000;white-space:nowrap}
      .vp-logo{flex:0 1 auto;min-width:0;max-width:120px;max-height:28px;object-fit:contain}@container (max-width:480px){.vp-pro .vp-logo{display:none}}
      .vp-pro .vp-spacer{flex:1 1 0;min-width:0}
      .vp-pro .vp-status:not(.vp-attention){position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
      .vp-pro .vp-status.vp-attention{display:block;margin:0;padding:6px 16px 10px;font-size:.9rem;color:#000}
      .vp-pro .vp-reading{margin:0;padding:0 16px 8px;font-size:.85rem;color:#444}.vp-pro .vp-reading summary{min-height:32px}
      .vp-pro .vp-advanced{right:12px;bottom:calc(100% - 6px);display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:min(240px,calc(100% - 24px));border-color:#e4e4e4}
      .vp-pro .vp-advanced label{display:flex;align-items:center;justify-content:space-between;gap:10px}.vp-pro .vp-advanced button{min-height:44px;padding:6px 12px;border:1px solid #d4d4d4;border-radius:8px;background:#fff;color:#000;font:inherit}
      .vp-pro .vp-advanced select{min-height:44px}.vp-pro .vp-advanced input[type=range]{flex:1 1 auto;min-width:80px}
      .vp-pro .vp-advanced[hidden]{display:none}
      .vp-pro button{transition:background-color .15s}
      .vp-pro:fullscreen{display:flex;flex-direction:column;overflow:auto;border:0;border-radius:0}.vp-pro:fullscreen .vp-body{flex:1 1 auto;min-height:0;grid-template-rows:minmax(0,1fr)}.vp-pro:fullscreen .vp-stage{height:100%;max-height:none}
      @media(prefers-reduced-motion:reduce){.vp-pro *{transition:none!important}}.vp-reduced-motion *{transition:none!important}
      @media(forced-colors:active){.vession-player :focus-visible{outline-color:Highlight}.vp-geometry svg{color:CanvasText}}
    `;
    style.textContent += TUTOR_CSS + QUESTION_CSS;
    return style;
  }

  private dispatch(type: string, detail: unknown): void {
    const CustomEventConstructor = this.host.ownerDocument.defaultView?.CustomEvent;
    if (CustomEventConstructor) this.host.dispatchEvent(new CustomEventConstructor(type, { detail, bubbles: true, composed: true }));
  }

  private reportError(error: unknown): void {
    // The host gets the original message for its logs; the learner gets plain words and a way forward, never exception text.
    this.dispatch('error', { message: errorText(error) });
    this.statusLabel.textContent = 'Something went wrong';
    const again = this.frameFailures < 2;
    this.showNotice('error', 'Something went wrong', again ? 'The lesson stopped for a moment.' : 'The lesson keeps stopping here. Start it again, or tell your teacher.',
      again ? 'Try again' : 'Restart lesson', () => {
        if (!again) { this.frameFailures = 0; this.onRestart(); return; }
        if (this.controller.status === PlayerStatus.PAUSED) this.play(); else this.drawCurrent();
      });
  }

  /** The frame loop has stopped: pause the clock with it, so the time does not run on under a frozen picture. */
  private stopAfterFailure(error: unknown): void {
    this.frameFailures++;
    if (this.isRunning()) { try { this.controller.pause(this.nowMs()); } catch { /* the notice below still offers a way on */ } }
    this.updateControls();
    this.reportError(error);
  }

  private showNotice(kind: string, title: string, message: string, label?: string, run?: () => void, other: { label: string; run?: () => void } = { label: 'Dismiss' }): void {
    if (this.destroyed) return;
    const doc = this.host.ownerDocument;
    this.noticeKind = kind;
    const words = doc.createElement('div');
    words.className = 'vp-notice-words';
    const strong = doc.createElement('strong');
    strong.textContent = title;
    words.append(strong, doc.createTextNode(message));
    const action = (text: string, style: string, then?: () => void): HTMLButtonElement => {
      const button = this.button(text, text);
      button.className = `vq-btn ${style}`;
      button.addEventListener('click', () => { this.hideNotice(); this.focusPlayer(); try { then?.(); } catch (error) { this.reportError(error); } });
      return button;
    };
    this.notice.replaceChildren(words, action(other.label, 'vq-quiet', other.run), ...(label ? [action(label, 'vq-primary', run)] : []));
    this.notice.hidden = false;
  }

  private hideNotice(): void { this.noticeKind = ''; this.notice.hidden = true; this.notice.replaceChildren(); }

  private ensureAlive(): void {
    if (this.destroyed) throw new Error('VessionPlayer has been destroyed');
  }
}

export function mountPlayer(host: HTMLElement, lesson: IrLesson, options?: PlayerOptions): VessionPlayer {
  return new VessionPlayer(host, lesson, options);
}

/**
 * ADR 0070 phase A: loads the optional runtime modules a lesson requires. Await it before `mountPlayer` for any lesson that did
 * not come through `decodePlaybackBytes` or the delivery loader; `mountPlayer` alone throws a clear error for a lesson with
 * simulations whose module is not loaded. A lesson with no simulations loads nothing.
 */
export { prepareLesson, ensureSimulationModule };

function errorText(error: unknown): string { return error instanceof Error ? error.message : 'Player operation failed'; }

function formatTime(tick: number): string {
  const totalSeconds = Math.floor(Math.max(0, tick) / 10);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function statusText(status: string): string {
  switch (status) {
    case PlayerStatus.PLAYING: return 'Playing';
    case PlayerStatus.PAUSED: return 'Paused';
    case PlayerStatus.SEEKING: return 'Seeking';
    case PlayerStatus.ENDED: return 'Lesson complete';
    case PlayerStatus.BUFFERING: return 'Buffering';
    case PlayerStatus.INTERACTION_PAUSED: return 'Paused for interaction';
    case PlayerStatus.BRANCH_PLAYING: return 'Playing explanation';
    case PlayerStatus.ERROR: return 'Player error';
    default: return 'Ready';
  }
}

function isAnswerCorrect(question: IrQuestion, answer: number | number[]): boolean {
  if (question.kind === QuestionKind.MCQ) return Array.isArray(answer) && answer.length === 1 && answer[0] === question.correct;
  if (question.kind === QuestionKind.MULTI_SELECT) {
    const correct = question.correct;
    if (!Array.isArray(answer) || !Array.isArray(correct)) return false;
    return answer.length === correct.length && answer.every((value, i) => value === correct[i]);
  }
  if (typeof answer !== 'number' || !Array.isArray(question.correct) || question.correct.length !== 2) return false;
  const [expected, tolerance] = question.correct;
  return Number.isFinite(answer) && typeof expected === 'number' && typeof tolerance === 'number'
    && Math.abs(Math.round(answer) - expected) <= tolerance;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i]! ^ b[i]!;
  return different === 0;
}

function matchesImageSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === 'image/png') return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  if (mime === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === 'image/webp') return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  if (mime === 'image/gif') return bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...bytes.slice(0, 6)));
  return false;
}
