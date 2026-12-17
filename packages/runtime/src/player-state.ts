import { VessionError } from '@vession/protocol';

export const PlayerStatus = {
  IDLE: 'idle', LOADING: 'loading', READY: 'ready', PLAYING: 'playing', PAUSED: 'paused',
  SEEKING: 'seeking', BUFFERING: 'buffering', INTERACTION_PAUSED: 'interaction-paused',
  BRANCH_PLAYING: 'branch-playing', ENDED: 'ended', ERROR: 'error', DESTROYED: 'destroyed',
} as const;
export type PlayerStatus = typeof PlayerStatus[keyof typeof PlayerStatus];

const ALLOWED: Readonly<Record<PlayerStatus, readonly PlayerStatus[]>> = {
  idle: ['loading', 'destroyed'],
  loading: ['ready', 'error', 'destroyed'],
  ready: ['playing', 'branch-playing', 'seeking', 'ended', 'error', 'destroyed'],
  playing: ['paused', 'seeking', 'buffering', 'interaction-paused', 'branch-playing', 'ended', 'error', 'destroyed'],
  paused: ['playing', 'branch-playing', 'seeking', 'ended', 'error', 'destroyed'],
  seeking: ['ready', 'playing', 'paused', 'ended', 'error', 'destroyed'],
  buffering: ['playing', 'branch-playing', 'paused', 'interaction-paused', 'seeking', 'error', 'destroyed'],
  'interaction-paused': ['playing', 'paused', 'seeking', 'branch-playing', 'ended', 'error', 'destroyed'],
  'branch-playing': ['buffering', 'interaction-paused', 'playing', 'paused', 'seeking', 'ended', 'error', 'destroyed'],
  ended: ['ready', 'seeking', 'destroyed'],
  error: ['loading', 'destroyed'],
  destroyed: [],
};

/** Small explicit state machine shared by the B04 clock and later player adapters. */
export class PlayerStateMachine {
  private value: PlayerStatus = PlayerStatus.IDLE;

  get status(): PlayerStatus { return this.value; }

  transition(next: PlayerStatus): PlayerStatus {
    if (next === this.value) return this.value;
    if (!ALLOWED[this.value].includes(next)) {
      throw new VessionError('SEMANTIC_INVALID', '', `invalid player transition ${this.value} -> ${next}`);
    }
    this.value = next;
    return this.value;
  }
}
