export interface LongPressOptions {
  thresholdMs: number;
  moveTolerancePx: number;
  progressStartMs: number;
}

const DEFAULTS: LongPressOptions = {
  thresholdMs: 5000,
  moveTolerancePx: 8,
  progressStartMs: 1000
};

/** Tracks a press without owning timers; the renderer samples it on animation frames. */
export class LongPressTracker {
  private readonly options: LongPressOptions;
  private downAt: number | null = null;
  private originX = 0;
  private originY = 0;
  private cancelled = false;

  constructor(options: Partial<LongPressOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
  }

  pointerDown(x: number, y: number, now: number): void {
    this.downAt = now;
    this.originX = x;
    this.originY = y;
    this.cancelled = false;
  }

  pointerMove(x: number, y: number): boolean {
    if (this.downAt === null) return false;
    const distance = Math.hypot(x - this.originX, y - this.originY);
    if (distance > this.options.moveTolerancePx) this.cancelled = true;
    return !this.cancelled;
  }

  get isCancelled(): boolean {
    return this.cancelled;
  }

  get isDown(): boolean {
    return this.downAt !== null;
  }

  elapsed(now: number): number {
    return this.downAt === null ? 0 : Math.max(0, now - this.downAt);
  }

  isArmed(now: number): boolean {
    return this.downAt !== null && !this.cancelled && this.elapsed(now) >= this.options.thresholdMs;
  }

  stop(now: number): boolean {
    return this.isArmed(now);
  }

  progress(now: number): number {
    if (this.downAt === null) return 0;
    const elapsed = this.elapsed(now);
    const span = this.options.thresholdMs - this.options.progressStartMs;
    return Math.max(0, Math.min(1, (elapsed - this.options.progressStartMs) / span));
  }

  reset(): void {
    this.downAt = null;
    this.cancelled = false;
  }
}
