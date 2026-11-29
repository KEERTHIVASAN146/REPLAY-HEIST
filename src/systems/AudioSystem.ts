import type { GameSettings, SimulationEvent } from '../types/game';

class ProceduralAudioSystem {
  private ctx: AudioContext | null = null;
  private settings: GameSettings = {
    masterVolume: 0.75,
    sfxVolume: 0.85,
    muted: false,
    sandboxUnlockAll: false,
  };
  private lastStepTime = 0;

  public updateSettings(settings: GameSettings): void {
    this.settings = settings;
  }

  private ensureContext(): AudioContext | null {
    if (this.settings.muted || this.settings.masterVolume <= 0 || this.settings.sfxVolume <= 0) {
      return null;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private effectiveGain(base: number): number {
    return base * this.settings.masterVolume * this.settings.sfxVolume;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + durationSec);
    }

    const peak = Math.max(0.001, this.effectiveGain(volume));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  public playFootstep(isGhost = false): void {
    const nowMs = performance.now();
    if (!isGhost && nowMs - this.lastStepTime < 80) return;
    if (!isGhost) this.lastStepTime = nowMs;
    if (isGhost) {
      this.tone(420, 260, 0.035, 'triangle', 0.03);
    } else {
      this.tone(180, 95, 0.055, 'triangle', 0.08);
    }
  }

  public playLever(active: boolean): void {
    if (active) {
      this.tone(360, 680, 0.11, 'square', 0.12);
    } else {
      this.tone(540, 290, 0.11, 'square', 0.1);
    }
  }

  public playPlate(pressed: boolean): void {
    if (pressed) {
      this.tone(240, 320, 0.08, 'sine', 0.12);
    } else {
      this.tone(280, 190, 0.08, 'sine', 0.08);
    }
  }

  public playDoor(open: boolean): void {
    if (open) {
      this.tone(140, 260, 0.16, 'sawtooth', 0.08);
    } else {
      this.tone(220, 110, 0.16, 'sawtooth', 0.08);
    }
  }

  public playLaserWarn(): void {
    this.tone(880, 880, 0.05, 'sine', 0.08, 0);
    this.tone(1040, 1040, 0.05, 'sine', 0.08, 0.07);
  }

  public playGhostDerez(): void {
    this.tone(620, 110, 0.22, 'sawtooth', 0.12);
  }

  public playDetected(): void {
    this.tone(520, 260, 0.14, 'sawtooth', 0.18, 0);
    this.tone(440, 180, 0.22, 'sawtooth', 0.18, 0.12);
  }

  public playRewind(): void {
    this.tone(280, 820, 0.22, 'sine', 0.14, 0);
    this.tone(440, 1120, 0.18, 'triangle', 0.1, 0.08);
  }

  public playGhostSpawn(): void {
    this.tone(523.25, 659.25, 0.14, 'sine', 0.1);
  }

  public playLoot(): void {
    this.tone(587.33, 587.33, 0.09, 'triangle', 0.14, 0);
    this.tone(783.99, 783.99, 0.1, 'triangle', 0.14, 0.07);
    this.tone(1046.5, 1046.5, 0.18, 'triangle', 0.16, 0.14);
  }

  public playExitUnlock(): void {
    this.tone(440, 660, 0.18, 'sine', 0.12, 0.05);
  }

  public playVictory(): void {
    this.tone(523.25, 523.25, 0.12, 'triangle', 0.15, 0);
    this.tone(659.25, 659.25, 0.12, 'triangle', 0.15, 0.1);
    this.tone(783.99, 783.99, 0.14, 'triangle', 0.15, 0.2);
    this.tone(1046.5, 1046.5, 0.28, 'triangle', 0.18, 0.3);
  }

  public playFailure(): void {
    this.tone(300, 140, 0.22, 'sawtooth', 0.14, 0);
    this.tone(210, 90, 0.28, 'triangle', 0.14, 0.16);
  }

  public playDominoCascade(isOverload: boolean): void {
    if (isOverload) {
      this.tone(440, 140, 0.22, 'sawtooth', 0.14, 0);
      this.tone(220, 90, 0.24, 'square', 0.12, 0.1);
    } else {
      this.tone(330, 520, 0.08, 'sine', 0.09, 0);
      this.tone(520, 740, 0.09, 'triangle', 0.08, 0.06);
    }
  }

  public processEvents(
    events: SimulationEvent[],
    dominoEvents?: { newState: string }[]
  ): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'STEP':
          this.playFootstep(false);
          break;
        case 'GHOST_STEP':
          this.playFootstep(true);
          break;
        case 'LEVER_ON':
          this.playLever(true);
          break;
        case 'LEVER_OFF':
          this.playLever(false);
          break;
        case 'PLATE_ON':
          this.playPlate(true);
          break;
        case 'PLATE_OFF':
          this.playPlate(false);
          break;
        case 'DOOR_OPEN':
          this.playDoor(true);
          break;
        case 'DOOR_CLOSE':
          this.playDoor(false);
          break;
        case 'LASER_WARN':
          this.playLaserWarn();
          break;
        case 'GHOST_DEREZ':
          this.playGhostDerez();
          break;
        case 'LOOT_COLLECTED':
          this.playLoot();
          break;
        case 'EXIT_UNLOCKED':
          this.playExitUnlock();
          break;
        case 'PLAYER_DETECTED_GUARD':
        case 'PLAYER_DETECTED_CAMERA':
        case 'PLAYER_DETECTED_LASER':
          this.playDetected();
          break;
        case 'TIME_EXPIRED':
          this.playFailure();
          break;
        case 'WON':
          this.playVictory();
          break;
      }
    }

    if (dominoEvents && dominoEvents.length > 0) {
      const hasOverload = dominoEvents.some((d) => d.newState === 'OVERLOADED');
      this.playDominoCascade(hasOverload);
    }
  }
}

export const AudioSystem = new ProceduralAudioSystem();
