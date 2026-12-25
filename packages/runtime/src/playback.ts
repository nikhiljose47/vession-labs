import { Op, OFFER_LABEL_TEXT, VessionError, type IrLesson, type IrScene } from '@vession/protocol';
import { advance, findScene } from './replay.js';
import { createSceneState } from './reducer.js';
import { VisualClock, type PlaybackRate } from './clock.js';
import { PlayerStateMachine, PlayerStatus, type PlayerStatus as Status } from './player-state.js';
import type { SceneState } from './state.js';
import { MainTimelineIndex } from './timeline.js';
import { SeekEngine } from './seek.js';
import { assertLessonReady, hookResetSimulation as resetSimulation, hookSetSimulationValues as setSimulationValues } from './simulation-hooks.js';

/** An optional branch offer that is open at the current main tick (ADR 0130). */
export interface OpenOffer { offerId: number; targetSceneId: number; label: string; visitsLeft: number }

export interface PlaybackFrame {
  status: Status;
  /** Fractional ticks from the start of the main playlist. */
  globalTick: number;
  totalTicks: number;
  sceneId: number;
  sceneIndex: number;
  /** Fractional ticks from the start of the active scene. */
  sceneTick: number;
  state: SceneState;
  /** True while this frame belongs to a remediation branch. */
  branch: boolean;
}

/**
 * Headless B04 playback core. A host calls `frame(performance.now())` from its render loop;
 * this class never schedules timers or touches DOM/audio APIs.
 */
export class PlaybackController {
  readonly clock = new VisualClock();
  readonly machine = new PlayerStateMachine();
  readonly totalTicks: number;
  readonly timeline: MainTimelineIndex;
  readonly seeker: SeekEngine;
  private activeIndex = 0;
  private activeState: SceneState;
  private seekRequest = 0;
  private seekResumeStatus: typeof PlayerStatus.READY | typeof PlayerStatus.PAUSED | typeof PlayerStatus.PLAYING = PlayerStatus.READY;
  private seekOriginTick = 0;
  private frozenMainFrame: PlaybackFrame | null = null;
  private branchScene: IrScene | null = null;
  private branchState: SceneState | null = null;
  private branchClock: VisualClock | null = null;
  private branchQuestionId: number | null = null;
  private readonly branchVisits = new Map<string, number>();
  private readonly blockingKeys = new Set<string>();
  /** Blocking Object-First interactions already triggered in this pass; cleared on seek and restart (ADR 0025). */
  private readonly interactionKeys = new Set<string>();
  private pausedInteractionId: number | null = null;
  private pausedQuestionId: number | null = null;
  private readonly handledSimulationInteractions = new Set<string>();
  /** Learner variable edits are transient for this playback pass, never seek snapshots. */
  private learnerEdited = false;
  private branchReturnStatus: typeof PlayerStatus.PAUSED | typeof PlayerStatus.READY = PlayerStatus.PAUSED;
  private branchCompleted = false;
  /** Set while an optional offer (not a wrong-answer branch) is open: whether main was playing when it was opened (ADR 0130). */
  private offerReturn: 'playing' | 'paused' | null = null;

  constructor(readonly lesson: IrLesson) {
    assertLessonReady(lesson);
    this.machine.transition(PlayerStatus.LOADING);
    this.timeline = new MainTimelineIndex(lesson);
    this.seeker = new SeekEngine(lesson);
    this.totalTicks = this.timeline.totalTicks;
    const first = this.timeline.entries[0]!;
    this.activeState = this.seeker.sceneStartState(first.scene.id);
    this.machine.transition(PlayerStatus.READY);
  }

  get status(): Status { return this.machine.status; }
  get rate(): PlaybackRate { return this.clock.rate; }
  get activeBranchQuestionId(): number | null { return this.branchQuestionId; }
  get canResumeBranch(): boolean {
    return this.status === PlayerStatus.INTERACTION_PAUSED && this.branchScene !== null && !this.branchCompleted;
  }
  /** True while an optional offer scene is open (ADR 0130); false for the wrong-answer remediation branch. */
  get offerActive(): boolean { return this.offerReturn !== null && this.branchScene !== null; }

  /** The optional offer open in this main frame, or null. Reads the frame only; never changes playback. */
  offerIn(frame: PlaybackFrame): OpenOffer | null {
    if (frame.branch || this.branchScene || (frame.status !== PlayerStatus.PLAYING && frame.status !== PlayerStatus.PAUSED && frame.status !== PlayerStatus.READY)) return null;
    const open = frame.state.offers.find((o) => o.tick <= frame.sceneTick && frame.sceneTick < o.tick + o.windowTicks);
    if (!open) return null;
    const left = open.maxVisits - (this.branchVisits.get(`offer:${frame.sceneId}:${open.offerId}`) ?? 0);
    const label = OFFER_LABEL_TEXT[open.label];
    return left > 0 && label ? { offerId: open.offerId, targetSceneId: open.targetSceneId, label, visitsLeft: left } : null;
  }

  /** Open an optional offer: freeze the exact main frame, then play its scene on a separate clock. Re-checks the window, so a stale or double click returns false. */
  startOffer(offerId: number, nowMs: number): boolean {
    if (this.branchScene || (this.status !== PlayerStatus.PLAYING && this.status !== PlayerStatus.PAUSED && this.status !== PlayerStatus.READY)) return false;
    const was = this.status; // READY (opened or sought but not yet played) behaves like PAUSED
    const frame = this.frame(nowMs);
    if (this.status !== was) return false; // a blocking question or interaction took the clock first
    const open = this.offerIn(frame);
    if (!open || open.offerId !== offerId) return false;
    const scene = this.lesson.scenes.find((s) => s.id === open.targetSceneId);
    if (!scene) return false;
    if (was === PlayerStatus.PLAYING) { this.clock.seek(frame.globalTick, nowMs); this.clock.pause(nowMs); }
    const key = `offer:${frame.sceneId}:${offerId}`;
    this.branchVisits.set(key, (this.branchVisits.get(key) ?? 0) + 1);
    this.frozenMainFrame = { ...frame, state: structuredClone(frame.state) };
    this.branchScene = scene;
    this.branchState = createSceneState(scene);
    this.branchQuestionId = null;
    this.branchClock = new VisualClock();
    this.branchClock.setRate(this.clock.rate, nowMs);
    this.branchClock.start(nowMs);
    this.branchCompleted = false;
    this.offerReturn = was === PlayerStatus.PLAYING ? 'playing' : 'paused';
    this.machine.transition(PlayerStatus.BRANCH_PLAYING);
    return true;
  }

  /** Id of the blocking question that currently holds the clock, or null (also null while its explanation branch plays). */
  get heldQuestionId(): number | null { return this.status === PlayerStatus.INTERACTION_PAUSED && !this.branchScene ? this.pausedQuestionId : null; }

  /** Id of the blocking interaction that currently holds the clock, or null. */
  get activeInteractionId(): number | null { return this.pausedInteractionId; }

  /**
   * End a blocking interaction (completed, skipped or auto-demoed) and resume once.
   * Idempotent: a second call, or a call after a seek cleared the hold, does nothing.
   */
  finishInteraction(nowMs: number): boolean {
    if (this.pausedInteractionId === null) return false;
    this.pausedInteractionId = null;
    if (this.status !== PlayerStatus.INTERACTION_PAUSED) return false;
    this.continueMain(nowMs);
    return true;
  }

  /** Update one live simulation input in the current main or remediation scene. */
  setSimulationVariable(simId: number, varId: number, valueMilli: number, nowMs: number): boolean {
    return this.setSimulationValues(simId, new Map([[varId, valueMilli]]), nowMs);
  }

  setSimulationValues(simId: number, values: ReadonlyMap<number, number>, nowMs: number): boolean {
    const state = this.branchState ?? this.activeState;
    const simulation = state.simulations.get(simId);
    if (!simulation || simulation.policy === 0) return false;
    const key = `${simId}:${simulation.startTick}`;
    const shouldPause = (this.status === PlayerStatus.PLAYING || this.status === PlayerStatus.BRANCH_PLAYING) && simulation?.policy === 2
      && !this.handledSimulationInteractions.has(key);
    const changed = setSimulationValues(state, this.lesson, simId, values);
    if (changed && !this.branchState) {
      this.learnerEdited = true;
      this.seeker.snapshots.clear();
      if (this.frozenMainFrame) this.frozenMainFrame.state = structuredClone(state);
    }
    if (changed && shouldPause) {
      this.handledSimulationInteractions.add(key);
      if (this.status === PlayerStatus.BRANCH_PLAYING) this.branchClock?.pause(nowMs);
      else this.clock.pause(nowMs);
      this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
    }
    return changed;
  }

  resetSimulation(simId: number): boolean {
    const state = this.branchState ?? this.activeState;
    const changed = resetSimulation(state, this.lesson, simId);
    if (changed && !this.branchState) {
      this.learnerEdited = true;
      this.seeker.snapshots.clear();
      if (this.frozenMainFrame) this.frozenMainFrame.state = structuredClone(state);
    }
    return changed;
  }

  play(nowMs: number): void {
    if (this.status === PlayerStatus.PLAYING) return;
    if (this.status !== PlayerStatus.READY && this.status !== PlayerStatus.PAUSED) {
      throw new VessionError('SEMANTIC_INVALID', '', `cannot play while player is ${this.status}`);
    }
    this.clock.start(nowMs);
    this.machine.transition(PlayerStatus.PLAYING);
  }

  setBuffering(active: boolean, nowMs: number): void {
    if (active && (this.status === PlayerStatus.PLAYING || this.status === PlayerStatus.BRANCH_PLAYING)) {
      (this.branchClock ?? this.clock).pause(nowMs);
      this.machine.transition(PlayerStatus.BUFFERING);
    } else if (!active && this.status === PlayerStatus.BUFFERING) {
      (this.branchClock ?? this.clock).start(nowMs);
      this.machine.transition(this.branchClock ? PlayerStatus.BRANCH_PLAYING : PlayerStatus.PLAYING);
    }
  }

  pause(nowMs: number): void {
    if (this.status === PlayerStatus.BUFFERING || this.status === PlayerStatus.BRANCH_PLAYING) {
      (this.branchClock ?? this.clock).pause(nowMs);
      this.machine.transition(this.branchClock ? PlayerStatus.INTERACTION_PAUSED : PlayerStatus.PAUSED);
      return;
    }
    if (this.status === PlayerStatus.PAUSED) return;
    if (this.status !== PlayerStatus.PLAYING) {
      throw new VessionError('SEMANTIC_INVALID', '', `cannot pause while player is ${this.status}`);
    }
    this.clock.pause(nowMs);
    this.machine.transition(PlayerStatus.PAUSED);
  }

  /** Whether `startWrongBranch` would open in this main frame: the scene offers an explanation and visits are left. */
  canStartWrongBranch(questionId: number, frame: PlaybackFrame): boolean {
    if ((this.status !== PlayerStatus.INTERACTION_PAUSED && this.status !== PlayerStatus.PAUSED) || this.branchScene || frame.branch) return false;
    const point = [...frame.state.branchPoints].reverse().find((item) => item.questionId === questionId);
    return point !== undefined && (this.branchVisits.get(`${frame.sceneId}:${questionId}:${point.wrongSceneId}`) ?? 0) < point.maxVisits;
  }

  /** Begin the validated wrong-answer remediation scene and freeze the main frame. PAUSED is the state after an earlier visit returned to the question. */
  startWrongBranch(questionId: number, nowMs: number): boolean {
    if ((this.status !== PlayerStatus.INTERACTION_PAUSED && this.status !== PlayerStatus.PAUSED) || this.branchScene) return false;
    const mainFrame = this.frozenMainFrame ?? this.frame(nowMs);
    const point = [...mainFrame.state.branchPoints].reverse().find((item) => item.questionId === questionId);
    if (!point) return false;
    const key = `${mainFrame.sceneId}:${questionId}:${point.wrongSceneId}`;
    const visits = this.branchVisits.get(key) ?? 0;
    if (visits >= point.maxVisits) return false;
    this.pausedQuestionId = null;
    const scene = findScene(this.lesson, point.wrongSceneId);
    this.branchVisits.set(key, visits + 1);
    this.frozenMainFrame = { ...mainFrame, state: structuredClone(mainFrame.state) };
    this.branchScene = scene;
    this.branchState = createSceneState(scene);
    this.branchQuestionId = questionId;
    this.branchClock = new VisualClock();
    this.branchClock.setRate(this.clock.rate, nowMs);
    this.branchClock.start(nowMs);
    this.branchReturnStatus = PlayerStatus.PAUSED;
    this.branchCompleted = false;
    this.machine.transition(PlayerStatus.BRANCH_PLAYING);
    return true;
  }

  /** Leave a branch, discard its local state, and restore the unchanged main frame. */
  exitBranch(nowMs: number): PlaybackFrame {
    if (!this.frozenMainFrame || !this.branchClock || !this.branchScene || !this.branchState) {
      throw new VessionError('SEMANTIC_INVALID', '', 'no remediation branch is active');
    }
    if (this.branchClock.running) this.branchClock.pause(nowMs);
    const back = this.offerReturn;
    const returnStatus = back === 'playing' ? PlayerStatus.PLAYING : this.branchReturnStatus;
    const restored = { ...this.frozenMainFrame, status: returnStatus, state: structuredClone(this.frozenMainFrame.state) };
    this.branchScene = null; this.branchState = null; this.branchClock = null;
    this.branchQuestionId = null; this.frozenMainFrame = null;
    this.branchCompleted = false; this.offerReturn = null;
    if (back === 'playing') this.clock.start(nowMs); // the main clock was paused at the frozen tick, so main resumes from exactly there
    this.machine.transition(returnStatus);
    return restored;
  }

  /** Resume main playback after the blocking question or branch. */
  continueMain(nowMs: number): void {
    if (this.status === PlayerStatus.INTERACTION_PAUSED && this.branchScene && this.branchState && this.branchClock && !this.branchCompleted) {
      this.branchClock.start(nowMs);
      this.machine.transition(PlayerStatus.BRANCH_PLAYING);
      return;
    }
    if (this.status === PlayerStatus.INTERACTION_PAUSED) {
      if (this.frozenMainFrame) this.frozenMainFrame = null;
      this.pausedQuestionId = null;
      this.machine.transition(PlayerStatus.PAUSED);
    } else if (this.status !== PlayerStatus.PAUSED) return;
    this.clock.start(nowMs);
    this.machine.transition(PlayerStatus.PLAYING);
  }

  setRate(rate: number, nowMs: number): void {
    if (this.status === PlayerStatus.DESTROYED || this.status === PlayerStatus.ERROR) {
      throw new VessionError('SEMANTIC_INVALID', '', `cannot change speed while player is ${this.status}`);
    }
    this.clock.setRate(rate, nowMs);
    this.branchClock?.setRate(rate, nowMs);
  }

  /** Restart playback at tick zero, preserving the controller and lesson instance. */
  restart(nowMs: number): void {
    if (this.status === PlayerStatus.DESTROYED || this.status === PlayerStatus.ERROR) {
      throw new VessionError('SEMANTIC_INVALID', '', `cannot restart while player is ${this.status}`);
    }
    if (this.status === PlayerStatus.PLAYING) this.pause(nowMs);
    if (this.branchClock?.running) this.branchClock.pause(nowMs);
    this.branchScene = null; this.branchState = null; this.branchClock = null;
    this.branchQuestionId = null; this.frozenMainFrame = null; this.offerReturn = null;
    this.blockingKeys.clear(); this.branchVisits.clear();
    this.interactionKeys.clear(); this.pausedInteractionId = null; this.pausedQuestionId = null;
    this.handledSimulationInteractions.clear();
    this.seeker.cancel();
    this.seekRequest++;
    if (this.status !== PlayerStatus.READY) this.machine.transition(PlayerStatus.SEEKING);
    this.clock.reset(nowMs);
    this.learnerEdited = false;
    this.activeIndex = 0;
    const first = this.timeline.entries[0]!;
    this.activeState = this.seeker.sceneStartState(first.scene.id);
    if (this.status === PlayerStatus.SEEKING) this.machine.transition(PlayerStatus.READY);
  }

  /** Seek to a main-playlist tick, canceling any earlier pending seek. */
  async seek(globalTick: number, now: () => number, signal?: AbortSignal): Promise<PlaybackFrame> {
    if (this.branchScene) this.exitBranch(now());
    if (this.status === PlayerStatus.DESTROYED || this.status === PlayerStatus.ERROR || this.status === PlayerStatus.LOADING) {
      throw new VessionError('SEMANTIC_INVALID', '', `cannot seek while player is ${this.status}`);
    }
    const requestNow = now();
    const request = ++this.seekRequest;
    if (this.status !== PlayerStatus.SEEKING) {
      const previous = this.status;
      this.seekResumeStatus = previous === PlayerStatus.PLAYING ? PlayerStatus.PLAYING
        : previous === PlayerStatus.READY ? PlayerStatus.READY : PlayerStatus.PAUSED;
      this.seekOriginTick = Math.max(0, Math.min(this.totalTicks, this.clock.elapsedTicks(requestNow)));
      const origin = this.timeline.locate(this.seekOriginTick);
      if (origin.entry.index !== this.activeIndex) {
        this.activeIndex = origin.entry.index;
        this.activeState = this.seeker.sceneStartState(origin.entry.scene.id);
      }
      advance(this.activeState, origin.entry.scene, origin.sceneTick, { lesson: this.lesson });
      if (previous === PlayerStatus.PLAYING) this.clock.pause(requestNow);
      this.machine.transition(PlayerStatus.SEEKING);
    }
    try {
      const result = await this.seeker.seek(globalTick, signal);
      if (request !== this.seekRequest) throw abortError();
      const settledNow = now();
      this.activeIndex = result.entry.index;
      this.activeState = result.state;
        this.learnerEdited = false;
      this.handledSimulationInteractions.clear();
      // Cues before the new position count as passed (forward seek leaves no blocking state);
      // cues at or after it re-arm, so seeking backwards offers them again.
      this.interactionKeys.clear(); this.pausedInteractionId = null; this.pausedQuestionId = null; this.frozenMainFrame = null;
      for (const item of result.state.interactions) {
        if (item.tick < result.sceneTick) this.interactionKeys.add(`${result.entry.scene.id}:${item.tick}:${item.id}`);
      }
      this.clock.seek(result.globalTick, settledNow);
      if (result.globalTick >= this.totalTicks) {
        this.machine.transition(PlayerStatus.ENDED);
      } else if (this.seekResumeStatus === PlayerStatus.PLAYING) {
        this.clock.start(settledNow);
        this.machine.transition(PlayerStatus.PLAYING);
      } else {
        this.machine.transition(this.seekResumeStatus);
      }
      return {
        status: this.status, globalTick: result.globalTick, totalTicks: this.totalTicks,
        sceneId: result.entry.scene.id, sceneIndex: result.entry.index,
        sceneTick: result.sceneTick, state: result.state, branch: false,
      };
    } catch (error) {
      if (request === this.seekRequest && this.status === PlayerStatus.SEEKING) {
        const settledNow = now();
        this.clock.seek(this.seekOriginTick, settledNow);
        if (this.seekResumeStatus === PlayerStatus.PLAYING) this.clock.start(settledNow);
        this.machine.transition(this.seekResumeStatus);
      }
      throw error;
    }
  }

  /**
   * Sample the current timeline position and apply all due events. At a scene boundary the
   * following scene is selected at local tick zero; at total duration the player ends.
   */
  frame(nowMs: number): PlaybackFrame {
    if (this.status === PlayerStatus.DESTROYED) throw new VessionError('SEMANTIC_INVALID', '', 'player is destroyed');
    if ((this.status === PlayerStatus.BRANCH_PLAYING || this.status === PlayerStatus.BUFFERING) && this.branchScene && this.branchState && this.branchClock) {
      const sceneTick = Math.min(this.branchScene.durationTicks, this.branchClock.elapsedTicks(nowMs));
      advance(this.branchState, this.branchScene, sceneTick, { lesson: this.lesson });
      const toPause = this.status === PlayerStatus.BRANCH_PLAYING && [...this.branchState.simulations.entries()].find(([id, simulation]) => simulation.policy === 1
        && !this.handledSimulationInteractions.has(`${id}:${simulation.startTick}`));
      if (toPause) {
        this.handledSimulationInteractions.add(`${toPause[0]}:${toPause[1].startTick}`);
        this.branchClock.pause(nowMs);
        this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
      }
      if (sceneTick >= this.branchScene.durationTicks && this.status === PlayerStatus.BRANCH_PLAYING) {
        this.branchClock.pause(nowMs);
        this.branchCompleted = true;
        this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
      }
      return {
        status: this.status, globalTick: this.frozenMainFrame!.globalTick, totalTicks: this.totalTicks,
        sceneId: this.branchScene.id, sceneIndex: -1, sceneTick, state: this.branchState, branch: true,
      };
    }
    if (this.status === PlayerStatus.INTERACTION_PAUSED && this.branchScene && this.branchState && this.branchClock && !this.branchCompleted) {
      return { status: this.status, globalTick: this.frozenMainFrame!.globalTick, totalTicks: this.totalTicks,
        sceneId: this.branchScene.id, sceneIndex: -1, sceneTick: this.branchClock.elapsedTicks(nowMs), state: this.branchState, branch: true };
    }
    if (this.status === PlayerStatus.INTERACTION_PAUSED && this.frozenMainFrame) {
      if (this.branchScene && this.branchState && this.branchCompleted) {
        return { status: this.status, globalTick: this.frozenMainFrame.globalTick, totalTicks: this.totalTicks,
          sceneId: this.branchScene.id, sceneIndex: -1, sceneTick: this.branchScene.durationTicks,
          state: this.branchState, branch: true };
      }
      return { ...this.frozenMainFrame, status: this.status, state: structuredClone(this.frozenMainFrame.state), branch: false };
    }
    if (this.status === PlayerStatus.SEEKING) {
      const position = this.timeline.locate(this.seekOriginTick);
      return {
        status: this.status, globalTick: position.globalTick, totalTicks: this.totalTicks,
        sceneId: position.entry.scene.id, sceneIndex: position.entry.index,
        sceneTick: position.sceneTick, state: this.activeState, branch: false,
      };
    }
    const globalTick = Math.min(this.totalTicks, this.clock.elapsedTicks(nowMs));
    const position = this.timeline.locate(globalTick);
    const entry = position.entry;
    if (entry.index !== this.activeIndex) {
      this.activeIndex = entry.index;
      this.activeState = this.seeker.sceneStartState(entry.scene.id);
    }
    advance(this.activeState, entry.scene, position.sceneTick, { lesson: this.lesson });
    const activeSimulationKeys = new Set([...this.activeState.simulations.entries()].map(([id, simulation]) => `${id}:${simulation.startTick}`));
    for (const key of this.handledSimulationInteractions) if (!activeSimulationKeys.has(key)) this.handledSimulationInteractions.delete(key);
    if (this.status === PlayerStatus.PLAYING) {
      const toPause = [...this.activeState.simulations.entries()].find(([id, simulation]) => simulation.policy === 1
        && !this.handledSimulationInteractions.has(`${id}:${simulation.startTick}`));
      if (toPause) {
        this.handledSimulationInteractions.add(`${toPause[0]}:${toPause[1].startTick}`);
        this.clock.seek(globalTick, nowMs);
        this.clock.pause(nowMs);
        this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
      }
    }
    if (this.status === PlayerStatus.PLAYING) {
      const blocking = [...entry.scene.events].reverse().find((event) => event.opcode === Op.QUESTION_SHOW
        && event.fields[1] === 1 && event.tick <= position.sceneTick);
      const eventKey = blocking ? `${entry.scene.id}:${blocking.tick}:${blocking.fields[0]}` : null;
      if (eventKey && !this.blockingKeys.has(eventKey)) {
        this.blockingKeys.add(eventKey);
        this.pausedQuestionId = blocking!.fields[0] as number;
        const frozen: PlaybackFrame = {
          status: PlayerStatus.INTERACTION_PAUSED, globalTick, totalTicks: this.totalTicks,
          sceneId: entry.scene.id, sceneIndex: entry.index, sceneTick: position.sceneTick,
          state: structuredClone(this.activeState), branch: false,
        };
        this.clock.seek(globalTick, nowMs);
        this.clock.pause(nowMs);
        this.frozenMainFrame = frozen;
        this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
        return frozen;
      }
    }
    if (this.status === PlayerStatus.PLAYING) {
      const due = this.activeState.interactions.find((item) => (item.flags & 1) === 1
        && !this.interactionKeys.has(`${entry.scene.id}:${item.tick}:${item.id}`)
        && this.activeState.objects.has(item.objectId));
      if (due) {
        this.interactionKeys.add(`${entry.scene.id}:${due.tick}:${due.id}`);
        this.pausedInteractionId = due.id;
        const frozen: PlaybackFrame = {
          status: PlayerStatus.INTERACTION_PAUSED, globalTick, totalTicks: this.totalTicks,
          sceneId: entry.scene.id, sceneIndex: entry.index, sceneTick: position.sceneTick,
          state: structuredClone(this.activeState), branch: false,
        };
        this.clock.seek(globalTick, nowMs);
        this.clock.pause(nowMs);
        this.frozenMainFrame = frozen;
        this.machine.transition(PlayerStatus.INTERACTION_PAUSED);
        return frozen;
      }
    }
    if (!this.learnerEdited) this.seeker.recordProgress(this.activeState);
    if (globalTick >= this.totalTicks && this.status !== PlayerStatus.ENDED) {
      if (this.clock.running) this.clock.pause(nowMs);
      this.machine.transition(PlayerStatus.ENDED);
    }
    return {
      status: this.status, globalTick, totalTicks: this.totalTicks,
      sceneId: entry.scene.id, sceneIndex: entry.index, sceneTick: position.sceneTick, state: this.activeState,
      branch: false,
    };
  }

  destroy(nowMs: number): void {
    if (this.status === PlayerStatus.DESTROYED) return;
    this.seeker.cancel();
    this.seekRequest++;
    if (this.clock.running) this.clock.pause(nowMs);
    if (this.branchClock?.running) this.branchClock.pause(nowMs);
    this.machine.transition(PlayerStatus.DESTROYED);
  }

}

function abortError(): Error {
  const error = new Error('seek was cancelled');
  error.name = 'AbortError';
  return error;
}
