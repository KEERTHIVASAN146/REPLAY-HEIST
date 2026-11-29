import type { Direction, DoorState, LevelData } from '../types/game';

export function isWall(level: LevelData, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= level.width || y >= level.height) {
    return true;
  }
  const row = level.layout[y];
  if (!row) {
    return true;
  }
  return row[x] === '#';
}

export function isBlockedForMove(
  level: LevelData,
  doors: DoorState[],
  x: number,
  y: number
): boolean {
  if (isWall(level, x, y)) {
    return true;
  }
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.x === x && d.y === y && !d.isOpen) {
      return true;
    }
  }
  return false;
}

export function isOpaqueTile(
  level: LevelData,
  doors: DoorState[],
  x: number,
  y: number
): boolean {
  if (isWall(level, x, y)) {
    return true;
  }
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    if (d.x === x && d.y === y && !d.isOpen) {
      return true;
    }
  }
  return false;
}

export function directionToDelta(dir: Direction): { dx: number; dy: number } {
  switch (dir) {
    case 'UP':
      return { dx: 0, dy: -1 };
    case 'DOWN':
      return { dx: 0, dy: 1 };
    case 'LEFT':
      return { dx: -1, dy: 0 };
    case 'RIGHT':
      return { dx: 1, dy: 0 };
  }
}

export function directionToAngleRad(dir: Direction): number {
  switch (dir) {
    case 'RIGHT':
      return 0;
    case 'DOWN':
      return Math.PI / 2;
    case 'LEFT':
      return Math.PI;
    case 'UP':
      return -Math.PI / 2;
  }
}

export function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(a: number, b: number): number {
  return Math.abs(normalizeAngle(a - b));
}

/**
 * Deterministic grid-raycast line of sight between (x0, y0) and (x1, y1) in tile coordinates.
 * Samples points along the segment between tile centers so walls and closed doors cleanly block sight.
 */
export function hasLineOfSight(
  level: LevelData,
  doors: DoorState[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) {
    return true;
  }
  const steps = Math.ceil(dist * 6);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const sx = Math.floor(x0 + 0.5 + dx * t);
    const sy = Math.floor(y0 + 0.5 + dy * t);
    if (sx === x1 && sy === y1) {
      continue;
    }
    if (sx === x0 && sy === y0) {
      continue;
    }
    if (isOpaqueTile(level, doors, sx, sy)) {
      return false;
    }
  }
  return true;
}

export function isPointInVisionCone(
  level: LevelData,
  doors: DoorState[],
  originX: number,
  originY: number,
  facingAngleRad: number,
  fovRad: number,
  range: number,
  targetX: number,
  targetY: number
): boolean {
  const dx = targetX - originX;
  const dy = targetY - originY;
  const dist = Math.hypot(dx, dy);
  if (dist > range + 0.25) {
    return false;
  }
  if (dist > 0.01) {
    const angleToTarget = Math.atan2(dy, dx);
    if (angleDiff(angleToTarget, facingAngleRad) > fovRad * 0.5 + 0.04) {
      return false;
    }
  }
  return hasLineOfSight(level, doors, originX, originY, targetX, targetY);
}

/**
 * Casts a single ray from tile center (x0+0.5, y0+0.5) for canvas cone rendering.
 */
export function castRayDistance(
  level: LevelData,
  doors: DoorState[],
  originX: number,
  originY: number,
  angleRad: number,
  maxRange: number
): number {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const stepSize = 0.08;
  const startX = originX + 0.5;
  const startY = originY + 0.5;
  let dist = 0;

  while (dist < maxRange) {
    dist += stepSize;
    const px = startX + cos * dist;
    const py = startY + sin * dist;
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    if (tx !== originX || ty !== originY) {
      if (isOpaqueTile(level, doors, tx, ty)) {
        return Math.max(0, dist - stepSize * 0.5);
      }
    }
  }
  return maxRange;
}
