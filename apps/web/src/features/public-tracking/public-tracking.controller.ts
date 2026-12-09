import type { PublicTrackingSnapshot } from '@my-project/shared';
import { validateLookup, type LookupPair } from './lookup-input';
import { PublicTrackingError, type TrackingFailureKind } from './public-tracking.api';

export interface TrackingState {
  phase: 'idle' | 'loading' | 'ready' | 'unavailable' | 'invalid' | 'throttled' | 'stale' | 'error';
  snapshot: PublicTrackingSnapshot | null; verifiedCode: string | null; busy: boolean;
  lastSuccessAt: number | null; retryAt: number | null; error: TrackingFailureKind | null; resetEpoch: number;
}
interface Environment {
  request: (pair: LookupPair, signal: AbortSignal) => Promise<PublicTrackingSnapshot>;
  now: () => number;
  later: (work: () => void, delay: number) => ReturnType<typeof setTimeout>;
  cancel: (timer: ReturnType<typeof setTimeout>) => void;
}
const idle = (resetEpoch = 0): TrackingState => ({ phase: 'idle', snapshot: null, verifiedCode: null,
  busy: false, lastSuccessAt: null, retryAt: null, error: null, resetEpoch });

/** One owner for lookup, refresh, retries and visibility. No storage, account, token or routing dependency. */
export class PublicTrackingController {
  private state = idle();
  private listeners = new Set<() => void>();
  private pair: LookupPair | null = null;
  private generation = 0;
  private abort: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private due: number | null = null;
  private failures = 0;
  private alive = true;
  private hidden = false;
  private resumeInitial = false;
  constructor(private readonly env: Environment) {}
  getState = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(next: Partial<TrackingState>) { this.state = { ...this.state, ...next }; this.listeners.forEach(listener => listener()); }
  private stopTimer() { if (this.timer !== null) this.env.cancel(this.timer); this.timer = null; }
  private auto() { return this.state.snapshot?.status === 'IN_TRANSIT' && this.state.snapshot.refresh.enabled; }
  private arm(at: number) {
    this.stopTimer(); this.due = at;
    if (this.hidden || !this.alive || !this.pair) return;
    this.timer = this.env.later(() => {
      this.timer = null;
      if (this.hidden || !this.alive || !this.pair) return;
      const earliest = Math.max(this.due ?? 0, this.state.retryAt ?? 0);
      if (this.env.now() < earliest) { this.arm(earliest); return; }
      this.due = null;
      if (this.state.retryAt !== null) this.publish({ retryAt: null });
      if (this.auto()) void this.execute();
    }, Math.min(2147483647, Math.max(0, at - this.env.now())));
  }
  mount(hidden = false) { this.alive = true; this.hidden = hidden; }
  clear = () => {
    this.generation++; this.stopTimer(); this.abort?.abort(); this.abort = null;
    this.pair = null; this.due = null; this.failures = 0; this.resumeInitial = false;
    this.state = idle(this.state.resetEpoch + 1); this.listeners.forEach(listener => listener());
  };
  dispose() { this.clear(); this.alive = false; }
  submit = (orderCode: string, phoneLast4: string): boolean => {
    const result = validateLookup(orderCode, phoneLast4);
    if (!result.ok || !this.alive) return false;
    if (this.state.busy && this.pair?.orderCode === result.pair.orderCode && this.pair.phoneLast4 === result.pair.phoneLast4) return false;
    const retryAt = this.state.retryAt;
    this.generation++; this.stopTimer(); this.abort?.abort(); this.abort = null;
    this.pair = result.pair; this.due = null; this.failures = 0;
    this.publish({ phase: 'loading', snapshot: null, verifiedCode: null, busy: false, lastSuccessAt: null, error: null });
    if (retryAt !== null && retryAt > this.env.now()) {
      this.publish({ phase: 'throttled', retryAt, error: 'throttled' }); this.arm(retryAt);
    } else if (this.hidden) { this.resumeInitial = true; }
    else { this.publish({ retryAt: null }); void this.execute(); }
    return true;
  };
  refresh = (): boolean => {
    if (!this.pair || this.state.busy || this.hidden || !this.alive || (this.state.retryAt !== null && this.env.now() < this.state.retryAt)) return false;
    this.stopTimer(); this.due = null; void this.execute(); return true;
  };
  setHidden(hidden: boolean) {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    if (hidden) {
      this.stopTimer();
      if (this.state.busy) {
        this.resumeInitial = this.state.snapshot === null;
        this.generation++; this.abort?.abort(); this.abort = null;
        this.publish({ busy: false });
        if (this.auto()) this.due = this.env.now() + 60000;
      }
      return;
    }
    if (!this.alive || !this.pair) return;
    if (this.state.retryAt !== null && this.state.retryAt > this.env.now()) this.arm(this.state.retryAt);
    else if (this.resumeInitial) { this.resumeInitial = false; void this.execute(); }
    else if (this.auto() && this.due !== null) this.arm(Math.max(this.env.now(), this.due));
    else if (this.state.retryAt !== null) this.publish({ retryAt: null });
  }
  private async execute() {
    if (!this.pair || !this.alive || this.hidden || this.state.busy) return;
    if (this.state.retryAt !== null && this.env.now() < this.state.retryAt) { this.arm(this.state.retryAt); return; }
    const pair = this.pair, generation = this.generation, abort = new AbortController();
    this.abort = abort; this.stopTimer();
    this.publish({ busy: true, phase: this.state.snapshot ? this.state.phase : 'loading' });
    const current = () => this.alive && generation === this.generation && !abort.signal.aborted;
    try {
      const snapshot = await this.env.request(pair, abort.signal);
      if (!current()) return;
      this.abort = null; this.failures = 0;
      this.publish({ phase: 'ready', snapshot, verifiedCode: pair.orderCode, busy: false,
        lastSuccessAt: this.env.now(), retryAt: null, error: null });
      if (this.auto()) this.arm(this.env.now() + 60000);
    } catch (caught) {
      if (!current()) return;
      this.abort = null;
      const error = caught instanceof PublicTrackingError ? caught : new PublicTrackingError('network');
      if (error.kind === 'unavailable') {
        this.pair = null; this.due = null;
        this.publish({ phase: 'unavailable', snapshot: null, verifiedCode: null, lastSuccessAt: null, busy: false, retryAt: null, error: 'unavailable' });
      } else if (error.kind === 'invalid') {
        this.due = null; this.publish({ phase: 'invalid', busy: false, error: 'invalid', retryAt: null });
      } else if (error.kind === 'throttled') {
        const retryAt = this.env.now() + Math.max(1000, error.retryAfterMs || 60000);
        this.publish({ phase: 'throttled', busy: false, retryAt, error: 'throttled' }); this.arm(retryAt);
      } else {
        this.failures++;
        const backoff = Math.min(300000, 60000 * 2 ** Math.min(this.failures - 1, 3));
        const retryAt = this.auto() ? this.env.now() + Math.max(backoff, error.retryAfterMs)
          : error.retryAfterMs > 0 ? this.env.now() + error.retryAfterMs : null;
        this.publish({ phase: this.state.snapshot ? 'stale' : 'error', busy: false, error: error.kind, retryAt });
        if (retryAt !== null) this.arm(retryAt);
      }
    }
  }
}
