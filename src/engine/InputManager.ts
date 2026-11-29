import type { ActionCode } from '../types/game';

export interface InputEvents {
  moveDir: 'U' | 'D' | 'L' | 'R' | null;
  interactPressed: boolean;
  rewindPressed: boolean;
  pausePressed: boolean;
}

const KEY_TO_DIR: Record<string, 'U' | 'D' | 'L' | 'R'> = {
  KeyW: 'U',
  ArrowUp: 'U',
  KeyS: 'D',
  ArrowDown: 'D',
  KeyA: 'L',
  ArrowLeft: 'L',
  KeyD: 'R',
  ArrowRight: 'R',
};

export class InputManager {
  private heldOrder: ('U' | 'D' | 'L' | 'R')[] = [];
  private bufferedDir: 'U' | 'D' | 'L' | 'R' | null = null;
  private interactQueued = false;
  private rewindQueued = false;
  private pauseQueued = false;
  private attached = false;

  attach(): void {
    if (this.attached || typeof window === 'undefined') {
      return;
    }
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.attached = true;
  }

  detach(): void {
    if (!this.attached || typeof window === 'undefined') {
      return;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.attached = false;
    this.clear();
  }

  clear(): void {
    this.heldOrder = [];
    this.bufferedDir = null;
    this.interactQueued = false;
    this.rewindQueued = false;
    this.pauseQueued = false;
  }

  /**
   * Injects virtual button input (for accessible on-screen controls if needed).
   */
  triggerVirtualAction(code: ActionCode | 'REWIND' | 'PAUSE'): void {
    if (code === 'U' || code === 'D' || code === 'L' || code === 'R') {
      this.bufferedDir = code;
    } else if (code === 'E') {
      this.interactQueued = true;
    } else if (code === 'REWIND') {
      this.rewindQueued = true;
    } else if (code === 'PAUSE') {
      this.pauseQueued = true;
    }
  }

  consumeForTick(): InputEvents {
    const activeHeld =
      this.heldOrder.length > 0 ? this.heldOrder[this.heldOrder.length - 1] : null;
    const moveDir = this.bufferedDir ?? activeHeld;
    this.bufferedDir = null;

    const interactPressed = this.interactQueued;
    this.interactQueued = false;

    const rewindPressed = this.rewindQueued;
    this.rewindQueued = false;

    const pausePressed = this.pauseQueued;
    this.pauseQueued = false;

    return {
      moveDir,
      interactPressed,
      rewindPressed,
      pausePressed,
    };
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    const dir = KEY_TO_DIR[e.code];
    if (dir) {
      e.preventDefault();
      if (!this.heldOrder.includes(dir)) {
        this.heldOrder.push(dir);
      }
      if (!e.repeat) {
        this.bufferedDir = dir;
      }
      return;
    }

    if (e.code === 'KeyE' && !e.repeat) {
      e.preventDefault();
      this.interactQueued = true;
      return;
    }

    if (e.code === 'KeyR' && !e.repeat) {
      e.preventDefault();
      this.rewindQueued = true;
      return;
    }

    if (e.code === 'Escape' && !e.repeat) {
      e.preventDefault();
      this.pauseQueued = true;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    const dir = KEY_TO_DIR[e.code];
    if (dir) {
      this.heldOrder = this.heldOrder.filter((d) => d !== dir);
    }
  };

  private handleBlur = (): void => {
    this.heldOrder = [];
    this.bufferedDir = null;
  };
}
