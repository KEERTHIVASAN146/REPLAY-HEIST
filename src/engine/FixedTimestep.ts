export const SIM_HZ = 60;
export const FIXED_DT_MS = 1000 / SIM_HZ;
export const MAX_ACCUM_MS = FIXED_DT_MS * 5;

export class FixedTimestepLoop {
  private rafId: number | null = null;
  private lastTimestamp: number | null = null;
  private accumulator = 0;
  private paused = false;
  private readonly onTick: () => void;
  private readonly onRender: (alpha: number) => void;

  constructor(onTick: () => void, onRender: (alpha: number) => void) {
    this.onTick = onTick;
    this.onRender = onRender;
  }

  start(): void {
    if (this.rafId !== null) {
      return;
    }
    this.lastTimestamp = null;
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.frame);
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.lastTimestamp = null;
    this.accumulator = 0;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      this.lastTimestamp = null;
      this.accumulator = 0;
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  private frame = (timestamp: number): void => {
    this.rafId = requestAnimationFrame(this.frame);

    if (this.lastTimestamp === null) {
      this.lastTimestamp = timestamp;
      this.onRender(0);
      return;
    }

    let delta = timestamp - this.lastTimestamp;
    this.lastTimestamp = timestamp;

    if (delta < 0) {
      delta = 0;
    }
    if (delta > MAX_ACCUM_MS) {
      delta = MAX_ACCUM_MS;
    }

    if (!this.paused) {
      this.accumulator += delta;
      while (this.accumulator >= FIXED_DT_MS) {
        this.onTick();
        this.accumulator -= FIXED_DT_MS;
      }
    }

    const alpha = this.paused ? 0 : this.accumulator / FIXED_DT_MS;
    this.onRender(alpha);
  };
}
