import type { LevelData } from '../types/game';

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLevel(level: LevelData): ValidationResult {
  const errors: string[] = [];

  if (!Number.isInteger(level.id) || level.id < 0) {
    errors.push(`Invalid level id: ${level.id}`);
  }
  if (!level.name || typeof level.name !== 'string') {
    errors.push(`Level ${level.id}: missing name`);
  }
  if (!Number.isInteger(level.world) || level.world < 1 || level.world > 10) {
    errors.push(`Level ${level.id}: world must be 1..10`);
  }
  if (level.width < 5 || level.height < 5) {
    errors.push(`Level ${level.id}: grid too small (${level.width}x${level.height})`);
  }
  if (!Array.isArray(level.layout) || level.layout.length !== level.height) {
    errors.push(`Level ${level.id}: layout height mismatch`);
  } else {
    for (let y = 0; y < level.height; y++) {
      if (typeof level.layout[y] !== 'string' || level.layout[y].length !== level.width) {
        errors.push(`Level ${level.id}: row ${y} width mismatch`);
      }
    }
  }

  const inBoundsFloor = (x: number, y: number, label: string) => {
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) {
      errors.push(`Level ${level.id}: ${label} (${x},${y}) out of bounds`);
      return;
    }
    if (level.layout[y]?.[x] === '#') {
      errors.push(`Level ${level.id}: ${label} (${x},${y}) placed inside wall`);
    }
  };

  inBoundsFloor(level.spawn.x, level.spawn.y, 'spawn');
  inBoundsFloor(level.loot.x, level.loot.y, 'loot');
  inBoundsFloor(level.exit.x, level.exit.y, 'exit');

  const switchIds = new Set<string>();
  for (const l of level.levers) {
    if (switchIds.has(l.id)) {
      errors.push(`Level ${level.id}: duplicate switch id ${l.id}`);
    }
    switchIds.add(l.id);
    inBoundsFloor(l.x, l.y, `lever ${l.id}`);
  }
  for (const p of level.pressurePlates) {
    if (switchIds.has(p.id)) {
      errors.push(`Level ${level.id}: duplicate switch id ${p.id}`);
    }
    switchIds.add(p.id);
    inBoundsFloor(p.x, p.y, `plate ${p.id}`);
  }

  for (const d of level.doors) {
    inBoundsFloor(d.x, d.y, `door ${d.id}`);
    for (const req of d.requiredIds) {
      if (!switchIds.has(req)) {
        errors.push(`Level ${level.id}: door ${d.id} references unknown switch ${req}`);
      }
    }
  }

  for (const laser of level.lasers) {
    for (const cell of laser.cells) {
      inBoundsFloor(cell.x, cell.y, `laser ${laser.id}`);
    }
    if (laser.disableIds) {
      for (const req of laser.disableIds) {
        if (!switchIds.has(req)) {
          errors.push(`Level ${level.id}: laser ${laser.id} references unknown switch ${req}`);
        }
      }
    }
  }

  for (const guard of level.guards) {
    if (!guard.waypoints || guard.waypoints.length === 0) {
      errors.push(`Level ${level.id}: guard ${guard.id} has no waypoints`);
    } else {
      for (const wp of guard.waypoints) {
        inBoundsFloor(wp.x, wp.y, `guard ${guard.id} waypoint`);
      }
    }
  }

  for (const cam of level.cameras) {
    if (cam.x < 0 || cam.y < 0 || cam.x >= level.width || cam.y >= level.height) {
      errors.push(`Level ${level.id}: camera ${cam.id} out of bounds`);
    }
    if (cam.disableIds) {
      for (const req of cam.disableIds) {
        if (!switchIds.has(req)) {
          errors.push(`Level ${level.id}: camera ${cam.id} references unknown switch ${req}`);
        }
      }
    }
  }

  if (level.maxGhosts < 1 || level.maxGhosts > 4) {
    errors.push(`Level ${level.id}: maxGhosts must be 1..4 (got ${level.maxGhosts})`);
  }
  if (level.optimalGhosts < 0 || level.optimalGhosts > level.maxGhosts) {
    errors.push(`Level ${level.id}: invalid optimalGhosts ${level.optimalGhosts}`);
  }
  if (level.timeLimitTicks <= 0) {
    errors.push(`Level ${level.id}: invalid timeLimitTicks`);
  }

  return { valid: errors.length === 0, errors };
}
