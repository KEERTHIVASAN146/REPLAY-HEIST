import fs from 'node:fs';
import path from 'node:path';
import { isPointInVisionCone } from '../src/engine/Grid';
import { Simulation, STEP_TICKS } from '../src/engine/Simulation';
import { validateLevel } from '../src/systems/LevelValidator';
import type {
  ActionCode,
  CameraConfig,
  DoorConfig,
  GuardConfig,
  LaserConfig,
  LevelData,
  LeverConfig,
  Point,
  PressurePlateConfig,
  RecordedAction,
  RecordedRun,
} from '../src/types/game';
import { createSeededRng, seededInt } from '../src/utils/random';

type Grid = string[][];

function makeEmptyGrid(w: number, h: number): Grid {
  const g: Grid = [];
  for (let y = 0; y < h; y++) {
    const row: string[] = [];
    for (let x = 0; x < w; x++) {
      row.push(x === 0 || y === 0 || x === w - 1 || y === h - 1 ? '#' : '.');
    }
    g.push(row);
  }
  return g;
}

function setWall(g: Grid, x: number, y: number): void {
  if (y > 0 && y < g.length - 1 && x > 0 && x < g[0].length - 1) {
    g[y][x] = '#';
  }
}

function setFloor(g: Grid, x: number, y: number): void {
  if (y > 0 && y < g.length - 1 && x > 0 && x < g[0].length - 1) {
    g[y][x] = '.';
  }
}

function drawVWall(g: Grid, x: number, y1: number, y2: number, gapYs: number[] = []): void {
  for (let y = y1; y <= y2; y++) {
    if (!gapYs.includes(y)) setWall(g, x, y);
  }
}

function drawHWall(g: Grid, y: number, x1: number, x2: number, gapXs: number[] = []): void {
  for (let x = x1; x <= x2; x++) {
    if (!gapXs.includes(x)) setWall(g, x, y);
  }
}

function gridToLayout(g: Grid): string[] {
  return g.map((r) => r.join(''));
}

/**
 * Deterministic time-expanded BFS solver using the real Simulation engine's rules!
 * Finds a sequence of actions for a single run from spawn to (goalX, goalY),
 * optionally pressing 'E' on arrival or waiting until minStayTick to hold a pressure plate.
 */
function findRunToGoal(
  level: LevelData,
  priorRuns: RecordedRun[],
  goal: Point,
  options: {
    interactAtGoal?: boolean;
    stayUntilTick?: number;
    collectLootFirst?: boolean;
    maxTicks?: number;
  } = {}
): RecordedRun | null {
  const maxTicks = options.maxTicks ?? 1800;
  const maxSteps = Math.floor(maxTicks / STEP_TICKS);

  // Pre-simulate world state per step assuming player hasn't interacted yet (for fast pruning),
  // then verify exact Simulation on candidate paths!
  // Actually, to be 100% exact with ghost/door/guard interactions, we run Simulation snapshots at each step!
  const stepDirs: (ActionCode | null)[] = ['U', 'D', 'L', 'R', null];

  interface Node {
    x: number;
    y: number;
    step: number;
    looted: boolean;
    actions: RecordedAction[];
    parent: number;
  }

  // Fast BFS over (x, y, step % 480) or exact step up to maxSteps
  // Since Simulation only changes based on tick (and whether player interacted/stepped on plate),
  // if we're just navigating to a single goal without flipping intermediate switches,
  // environment at tick T is almost entirely determined by priorRuns + tick!
  // Let's precompute environment passability & hazard maps for each step 0..maxSteps from priorRuns!
  const sim = new Simulation(level, priorRuns);
  const blockedAtStep: Set<string>[] = [];
  const hazardAtStep: Set<string>[] = [];

  for (let s = 0; s <= maxSteps; s++) {
    // Record hazards/blocks across the next STEP_TICKS ticks
    const blocked = new Set<string>();
    const hazard = new Set<string>();
    for (let sub = 0; sub < STEP_TICKS; sub++) {
      // Check current state
      for (const d of sim.state.doors) {
        if (!d.isOpen) blocked.add(`${d.x},${d.y}`);
      }
      for (const l of sim.state.lasers) {
        if (l.isActive && !l.disabled) {
          for (const c of l.cells) hazard.add(`${c.x},${c.y}`);
        }
      }
      // Also guard/camera tile detection check via helper on every floor cell?
      // Better: check guard positions & camera cones at midpoint/all ticks
      sim.step(); // advance empty player
    }
    blockedAtStep.push(blocked);
    hazardAtStep.push(hazard);
  }

  // Helper to verify an action sequence directly in a fresh Simulation!
  const verifyActions = (actions: RecordedAction[], targetEndTick: number): { ok: boolean; endTick: number } => {
    const testSim = new Simulation(level, priorRuns);
    const map = new Map<number, ActionCode[]>();
    for (const [t, c] of actions) {
      const list = map.get(t) ?? [];
      list.push(c);
      map.set(t, list);
    }
    for (let t = 0; t <= targetEndTick; t++) {
      const list = map.get(t);
      let moveDir: 'U' | 'D' | 'L' | 'R' | undefined;
      let interactPressed = false;
      if (list) {
        for (const c of list) {
          if (c === 'E') interactPressed = true;
          else moveDir = c;
        }
      }
      testSim.step({ moveDir, interactPressed });
      if (testSim.state.phase === 'FAILED') {
        return { ok: false, endTick: t };
      }
      if (testSim.state.phase === 'WON' && options.collectLootFirst) {
        return { ok: true, endTick: t + 1 };
      }
    }
    return { ok: true, endTick: targetEndTick };
  };

  // BFS in (x, y, step, looted)
  const visited = new Set<string>();
  const queue: {
    x: number;
    y: number;
    step: number;
    looted: boolean;
    moves: (ActionCode | null)[];
  }[] = [
    {
      x: level.spawn.x,
      y: level.spawn.y,
      step: 0,
      looted: level.spawn.x === level.loot.x && level.spawn.y === level.loot.y,
      moves: [],
    },
  ];
  visited.add(`${level.spawn.x},${level.spawn.y},0,${queue[0].looted ? 1 : 0}`);

  // Precompute unsafe tiles at each step using Simulation state + isPointInVisionCone
  const simCheck = new Simulation(level, priorRuns);
  const unsafeAtStep: Set<string>[] = [];

  for (let s = 0; s <= maxSteps; s++) {
    const unsafe = new Set<string>();
    for (let sub = 0; sub < STEP_TICKS; sub++) {
      for (const l of simCheck.state.lasers) {
        if (l.isActive && !l.disabled) {
          for (const c of l.cells) unsafe.add(`${c.x},${c.y}`);
        }
      }
      for (const g of simCheck.state.guards) {
        unsafe.add(`${g.x},${g.y}`);
        for (let y = 1; y < level.height - 1; y++) {
          for (let x = 1; x < level.width - 1; x++) {
            if (level.layout[y][x] === '#') continue;
            if (Math.abs(x - g.x) + Math.abs(y - g.y) > g.visionRange + 1) continue;
            if (
              isPointInVisionCone(
                level,
                simCheck.state.doors,
                g.x,
                g.y,
                g.facingAngleRad,
                g.visionFovRad,
                g.visionRange,
                x,
                y
              )
            ) {
              unsafe.add(`${x},${y}`);
            }
          }
        }
      }
      for (const cam of simCheck.state.cameras) {
        if (cam.disabled) continue;
        for (let y = 1; y < level.height - 1; y++) {
          for (let x = 1; x < level.width - 1; x++) {
            if (level.layout[y][x] === '#') continue;
            if (Math.abs(x - cam.x) + Math.abs(y - cam.y) > cam.range + 1) continue;
            if (
              isPointInVisionCone(
                level,
                simCheck.state.doors,
                cam.x,
                cam.y,
                cam.currentAngleRad,
                cam.fovRad,
                cam.range,
                x,
                y
              )
            ) {
              unsafe.add(`${x},${y}`);
            }
          }
        }
      }
      simCheck.step();
    }
    unsafeAtStep.push(unsafe);
  }

  let head = 0;
  let foundNode: (typeof queue)[0] | null = null;
  const dirs: { code: ActionCode | null; dx: number; dy: number }[] = [
    { code: 'R', dx: 1, dy: 0 },
    { code: 'D', dx: 0, dy: 1 },
    { code: 'L', dx: -1, dy: 0 },
    { code: 'U', dx: 0, dy: -1 },
    { code: null, dx: 0, dy: 0 },
  ];

  while (head < queue.length) {
    const cur = queue[head++];
    const goalMet =
      cur.x === goal.x &&
      cur.y === goal.y &&
      (!options.collectLootFirst || cur.looted);

    if (goalMet) {
      // Build actions & verify!
      const actions: RecordedAction[] = [];
      for (let i = 0; i < cur.moves.length; i++) {
        const m = cur.moves[i];
        if (m) actions.push([i * STEP_TICKS, m]);
      }
      const arriveTick = cur.step * STEP_TICKS;
      if (options.interactAtGoal) {
        actions.push([arriveTick, 'E']);
      }
      const endTick = Math.max(arriveTick + 8, options.stayUntilTick ?? arriveTick + 8);
      const check = verifyActions(actions, endTick);
      if (check.ok) {
        return {
          actions,
          endTick: check.endTick,
          outcome: options.collectLootFirst ? 'COMPLETED' : 'REWIND',
        };
      }
      // Keep searching if staying at goal got spotted
    }

    if (cur.step >= maxSteps) continue;
    const nextStep = cur.step + 1;
    const blocked = blockedAtStep[cur.step] ?? new Set<string>();
    const unsafeNext = unsafeAtStep[nextStep] ?? new Set<string>();
    const unsafeCur = unsafeAtStep[cur.step] ?? new Set<string>();

    for (const d of dirs) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (nx <= 0 || ny <= 0 || nx >= level.width - 1 || ny >= level.height - 1) continue;
      if (level.layout[ny][nx] === '#') continue;
      if (blocked.has(`${nx},${ny}`)) continue;
      if (unsafeNext.has(`${nx},${ny}`) || unsafeCur.has(`${nx},${ny}`)) continue;

      const nextLooted = cur.looted || (nx === level.loot.x && ny === level.loot.y);
      const key = `${nx},${ny},${nextStep},${nextLooted ? 1 : 0}`;
      if (visited.has(key)) continue;
      visited.add(key);

      queue.push({
        x: nx,
        y: ny,
        step: nextStep,
        looted: nextLooted,
        moves: [...cur.moves, d.code],
      });
    }
  }

  return foundNode;
}

/**
 * Verifies a full multi-run solution against the real Simulation engine.
 */
function verifySolution(level: LevelData, runs: RecordedRun[]): boolean {
  if (runs.length === 0) return false;
  const ghostRuns = runs.slice(0, -1);
  if (ghostRuns.length > level.maxGhosts) return false;
  const finalRun = runs[runs.length - 1];
  const sim = new Simulation(level, ghostRuns, {
    replayPlaybackMode: true,
    primaryPlaybackRun: finalRun,
  });
  for (let t = 0; t <= level.timeLimitTicks; t++) {
    sim.step();
    if (sim.state.phase === 'WON') return true;
    if (sim.state.phase === 'FAILED') return false;
  }
  return false;
}

const WORLD_LEVEL_NAMES: string[][] = [
  // World 1: Training Vault
  [
    'First Footsteps',
    'Bulkhead Override',
    'Drafting Maze',
    'Echo Threshold',
    'Twin Relay',
    'Split Wing',
    'Night Watch',
    'Watchman Gate',
    'Shadow Plate',
    'Training Graduation',
  ],
  // World 2: Security Facility
  [
    'Optic Sweep',
    'Blind Spot',
    'Dual Airlock',
    'Observation Hall',
    'Crossed Lenses',
    'Sentry Corridor',
    'Twin Locks',
    'Relay Wing',
    'Panopticon Entry',
    'Facility Core',
  ],
  // World 3: Laser Vault
  [
    'Pulse Grid',
    'Breaker Switch',
    'Phase Gate',
    'Redline Hall',
    'Power Siphon',
    'Alternating Beams',
    'Prism Lock',
    'Laser Gauntlet',
    'Capacitor Vault',
    'Photon Citadel',
  ],
  // World 4: The Complex
  [
    'East Annex',
    'Double Patrol',
    'Three-Way Lock',
    'Sublevel Crossing',
    'Command Rotunda',
    'Synchronized Wing',
    'Guardhouse',
    'Vault Intersection',
    'Tri-Switch Hub',
    'Complex Nexus',
  ],
  // World 5: The Deep Vault
  [
    'Subterranean Gate',
    'Pressure Cascade',
    'Deep Corridor',
    'Silent Relay',
    'Locksmith Shaft',
    'Tactical Alcove',
    'Vault Labyrinth',
    'Double Bypass',
    'Chrono Chamber',
    'Abyssal Safe',
  ],
  // World 6: Blacksite
  [
    'Fourfold Echo',
    'Exposure Risk',
    'Crossfire Hall',
    'Covert Alcoves',
    'Sweep Matrix',
    'Blackout Switch',
    'Perimeter Ring',
    'Quad Lock',
    'Ghost Shelter',
    'Blacksite Heart',
  ],
  // World 7: Fractured Realities
  [
    'Nested Threshold',
    'Relay Escort',
    'Temporal Bridge',
    'Mirror Wing',
    'Domino Doors',
    'Phase Paradox',
    'Fractured Hub',
    'Echo Cascade',
    'Timeline Knot',
    'Reality Fold',
  ],
  // World 8: Master Security
  [
    'Grand Archive',
    'Sentinel Plaza',
    'Triple Sweep',
    'Laser Rotunda',
    'Master Key',
    'Iron Bastion',
    'Precision Circuit',
    'Lockdown Wing',
    'Sovereign Vault',
    'Master Security Core',
  ],
  // World 9: The Impossible Heist
  [
    'Four Wings',
    'Deadlock Matrix',
    'Phantom Escort',
    'High Wire',
    'Surveillance Web',
    'Cascade Override',
    'Zero Margin',
    'Vault Gauntlet',
    'Temporal Labyrinth',
    'Impossible Sanctum',
  ],
  // World 10: The Final Heist
  [
    'Chronos Approach',
    'Outer Seal',
    'Timekeeper Hall',
    'Prism Citadel',
    'Four Echoes',
    'Grand Circuit',
    'Omega Patrol',
    'Temporal Spire',
    'Penultimate Vault',
    'Chronos Vault Prime',
  ],
];

/**
 * Constructs 100 unique, progressively harder, architecturally varied levels across 10 worlds.
 * Every level is solved and verified against the real 60 Hz Simulation engine!
 */
function buildLevel(id: number): { level: LevelData; solution: RecordedRun[] } {
  const world = Math.ceil(id / 10);
  const idxInWorld = (id - 1) % 10; // 0..9
  const name = WORLD_LEVEL_NAMES[world - 1][idxInWorld];
  const rng = createSeededRng(`REPLAY_HEIST_LVL_${id}_V1`);

  // Progressive grid dimensions
  let w = 13;
  let h = 9;
  if (world === 1) {
    w = idxInWorld < 4 ? 11 : 13;
    h = 9;
  } else if (world <= 3) {
    w = 13 + (idxInWorld >= 5 ? 2 : 0);
    h = 9 + (idxInWorld >= 6 ? 2 : 0);
  } else if (world <= 5) {
    w = 15 + (idxInWorld >= 5 ? 2 : 0);
    h = 11;
  } else if (world <= 7) {
    w = 17;
    h = 11 + (idxInWorld >= 5 ? 2 : 0);
  } else if (world <= 9) {
    w = 17 + (idxInWorld >= 4 ? 2 : 0);
    h = 13;
  } else {
    w = idxInWorld === 9 ? 21 : 19;
    h = idxInWorld === 9 ? 15 : 13;
  }

  const grid = makeEmptyGrid(w, h);
  const guards: GuardConfig[] = [];
  const cameras: CameraConfig[] = [];
  const levers: LeverConfig[] = [];
  const pressurePlates: PressurePlateConfig[] = [];
  const doors: DoorConfig[] = [];
  const lasers: LaserConfig[] = [];

  let maxGhosts = 2;
  if (world >= 2 && idxInWorld >= 7) maxGhosts = 3;
  if (world >= 3 && idxInWorld >= 4) maxGhosts = 3;
  if (world >= 4) maxGhosts = 3;
  if (world === 6 && idxInWorld >= 2) maxGhosts = 4;
  if (world >= 7) maxGhosts = 4;

  // Determine structural wing columns & vault rooms cleanly so levels vary dramatically!
  // Let's craft distinct architectural templates for levels 1..10 (World 1) and escalating multi-wing vaults for Worlds 2..10.
  let spawn: Point = { x: 1, y: Math.floor(h / 2) };
  let loot: Point = { x: w - 2, y: 1 };
  let exit: Point = { x: w - 2, y: h - 2 };
  let hint = '';

  if (id === 1) {
    // L1: Basic movement
    drawVWall(grid, 4, 1, 5);
    drawVWall(grid, 7, 3, h - 2);
    spawn = { x: 1, y: 4 };
    loot = { x: 5, y: 2 };
    exit = { x: 9, y: 6 };
    maxGhosts = 2;
    hint = 'Move with WASD or Arrow keys. Grab the amber Vault Core, then reach the Exit.';
    const level: LevelData = {
      id, name, world, difficulty: 1, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r = findRunToGoal(level, [], exit, { collectLootFirst: true });
    if (!r) throw new Error(`Failed L${id}`);
    return { level, solution: [r] };
  }

  if (id === 2) {
    // L2: Single lever opens door
    drawVWall(grid, 6, 1, h - 2, [4]);
    setWall(grid, 3, 2);
    setWall(grid, 3, 6);
    spawn = { x: 1, y: 4 };
    levers.push({ id: 'L1', x: 4, y: 2, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 6, y: 4, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 8, y: 2 };
    exit = { x: 9, y: 6 };
    hint = 'Press E near the lever to toggle open the vault door.';
    const level: LevelData = {
      id, name, world, difficulty: 1, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 4, y: 2 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 3) {
    // L3: Maze + Lever
    drawVWall(grid, 3, 1, 5);
    drawVWall(grid, 6, 1, h - 2, [5]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 4);
    spawn = { x: 1, y: 2 };
    levers.push({ id: 'L1', x: 4, y: 1, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 6, y: 5, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 8, y: 3 };
    exit = { x: 9, y: 7 };
    hint = 'Navigate the drafting corridors, flip the north switch, and extract the core.';
    const level: LevelData = {
      id, name, world, difficulty: 1, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 4, y: 1 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 4) {
    // L4: First Ghost Pressure Plate puzzle!
    drawVWall(grid, 5, 1, h - 2, [4]);
    drawHWall(grid, 3, 1, 3);
    spawn = { x: 1, y: 5 };
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    doors.push({ id: 'D1', x: 5, y: 4, requiredIds: ['P1'], logic: 'AND' });
    loot = { x: 8, y: 2 };
    exit = { x: 9, y: 6 };
    hint = 'Stand on the pressure plate, then press R to rewind. Ghost 1 will hold the door open for you!';
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 900 });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 5) {
    // L5: Plate + Lever coordination
    drawVWall(grid, 5, 1, h - 2, [4]);
    drawVWall(grid, 9, 1, h - 2, [6]);
    spawn = { x: 1, y: 4 };
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    levers.push({ id: 'L1', x: 7, y: 1, targetIds: ['D2'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 5, y: 4, requiredIds: ['P1'], logic: 'AND' });
    doors.push({ id: 'D2', x: 9, y: 6, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 11, y: 2 };
    exit = { x: 11, y: 6 };
    hint = 'Have Ghost 1 hold the entry plate, then flip the inner lever yourself.';
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 900 });
    const r2 = r1 ? findRunToGoal(level, [r1], { x: 7, y: 1 }, { interactAtGoal: true }) : null;
    const r3 = r1 && r2 ? findRunToGoal(level, [r1, r2], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2 || !r3) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2, r3] };
  }

  if (id === 6) {
    // L6: Two-plate AND-gate! Requires Ghost 1 + Ghost 2 (or Ghost 1 + Player if player crosses? Wait: door is between them!)
    drawVWall(grid, 7, 1, h - 2, [4]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 5);
    spawn = { x: 1, y: 4 };
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    pressurePlates.push({ id: 'P2', x: 2, y: 7, targetIds: ['D1'] });
    doors.push({ id: 'D1', x: 7, y: 4, requiredIds: ['P1', 'P2'], logic: 'AND' });
    loot = { x: 10, y: 2 };
    exit = { x: 11, y: 6 };
    hint = 'This bulkhead requires two simultaneous plates. Layer Ghost 1 and Ghost 2 before crossing.';
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts: 2, optimalGhosts: 2, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 1100 });
    const r2 = r1 ? findRunToGoal(level, [r1], { x: 2, y: 7 }, { stayUntilTick: 1100 }) : null;
    const r3 = r1 && r2 ? findRunToGoal(level, [r1, r2], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2 || !r3) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2, r3] };
  }

  if (id === 7) {
    // L7: First Guard!
    setWall(grid, 5, 2);
    setWall(grid, 5, 3);
    setWall(grid, 8, 5);
    setWall(grid, 8, 6);
    spawn = { x: 1, y: 4 };
    guards.push({
      id: 'G1',
      waypoints: [
        { x: 6, y: 2, waitTicks: 24 },
        { x: 6, y: 6, waitTicks: 24 },
      ],
      stepTicks: 18,
      visionRange: 4,
      visionFovDeg: 70,
    });
    loot = { x: 10, y: 2 };
    exit = { x: 11, y: 7 };
    hint = 'Watch the guard patrol cycle and slip behind their vision cone.';
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r = findRunToGoal(level, [], exit, { collectLootFirst: true });
    if (!r) throw new Error(`Failed L${id}`);
    return { level, solution: [r] };
  }

  if (id === 8) {
    // L8: Guard + Lever
    drawVWall(grid, 8, 1, h - 2, [4]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 5);
    spawn = { x: 1, y: 4 };
    levers.push({ id: 'L1', x: 5, y: 1, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 8, y: 4, requiredIds: ['L1'], logic: 'AND' });
    guards.push({
      id: 'G1',
      waypoints: [
        { x: 6, y: 2, waitTicks: 20 },
        { x: 6, y: 7, waitTicks: 20 },
      ],
      stepTicks: 18,
      visionRange: 4,
      visionFovDeg: 65,
    });
    loot = { x: 10, y: 2 };
    exit = { x: 11, y: 6 };
    hint = 'Send Ghost 1 to pull the north lever while avoiding the patrol guard.';
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 5, y: 1 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 9) {
    // L9: Guard + Pressure Plate (Ghost stays safely in side alcove)
    drawVWall(grid, 8, 1, h - 2, [4]);
    drawHWall(grid, 3, 2, 4);
    spawn = { x: 1, y: 4 };
    pressurePlates.push({ id: 'P1', x: 3, y: 1, targetIds: ['D1'] });
    doors.push({ id: 'D1', x: 8, y: 4, requiredIds: ['P1'], logic: 'AND' });
    guards.push({
      id: 'G1',
      waypoints: [
        { x: 6, y: 2, waitTicks: 18 },
        { x: 6, y: 7, waitTicks: 18 },
      ],
      stepTicks: 18,
      visionRange: 4,
      visionFovDeg: 70,
    });
    loot = { x: 10, y: 6 };
    exit = { x: 11, y: 2 };
    hint = 'Shelter Ghost 1 on the shielded plate so the guard cannot derez them.';
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 3, y: 1 }, { stayUntilTick: 1200 });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 10) {
    // L10: World 1 Finale — Guard + Plate + Lever + Dual AND-gate
    drawVWall(grid, 8, 1, h - 2, [4]);
    drawHWall(grid, 3, 1, 3);
    setWall(grid, 5, 5);
    spawn = { x: 1, y: 5 };
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    levers.push({ id: 'L1', x: 5, y: 7, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 8, y: 4, requiredIds: ['P1', 'L1'], logic: 'AND' });
    guards.push({
      id: 'G1',
      waypoints: [
        { x: 6, y: 2, waitTicks: 24 },
        { x: 6, y: 6, waitTicks: 24 },
      ],
      stepTicks: 18,
      visionRange: 4,
      visionFovDeg: 65,
    });
    loot = { x: 11, y: 2 };
    exit = { x: 11, y: 7 };
    hint = 'Combine a held plate and a toggled lever past the guard to breach the Training Vault.';
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      maxGhosts: 2, optimalGhosts: 2, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 1200 });
    const r2 = r1 ? findRunToGoal(level, [r1], { x: 5, y: 7 }, { interactAtGoal: true }) : null;
    const r3 = r1 && r2 ? findRunToGoal(level, [r1, r2], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2 || !r3) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2, r3] };
  }

  // Levels 11..100: Systematic architectural generator with deterministic multi-wing layouts,
  // varied room partitions, escalating security (cameras, lasers, multiple guards, AND-gates, cascaded doors),
  // AND guaranteed verification by our real 60 Hz BFS solver!
  const difficulty = Math.min(10, world);

  // Choose an architectural layout motif based on (idxInWorld % 5) + world variance
  const motif = (idxInWorld + world) % 5;

  // Partition walls:
  // Vault Wing wall separates entry/staging from main vault; optional inner chamber wall for loot/exit!
  const midX = Math.floor(w * 0.52);
  const innerX = Math.floor(w * 0.78);
  const doorY1 = 2 + (idxInWorld % (h - 4));
  const doorY2 = h - 3 - (idxInWorld % Math.max(1, h - 5));

  // Build unique interior wall geometry per level
  if (motif === 0) {
    // Twin vertical bulkheads + protective pillars
    drawVWall(grid, midX, 1, h - 2, [doorY1]);
    drawVWall(grid, innerX, 1, h - 2, [doorY2]);
    setWall(grid, 3, Math.floor(h / 2));
    setWall(grid, midX - 2, 2);
    setWall(grid, midX - 2, h - 3);
  } else if (motif === 1) {
    // Central hub box with north/south bypasses + vault walls
    drawVWall(grid, midX, 1, h - 2, [doorY1]);
    drawVWall(grid, innerX, 1, h - 2, [doorY2]);
    drawHWall(grid, 2, 3, midX - 2);
    drawHWall(grid, h - 3, 3, midX - 2);
  } else if (motif === 2) {
    // Staggered security bays
    drawVWall(grid, midX - 1, 1, h - 2, [doorY1]);
    drawVWall(grid, innerX, 1, h - 2, [doorY2]);
    setWall(grid, 3, 3);
    setWall(grid, 3, h - 4);
    setWall(grid, midX + 2, Math.floor(h / 2));
  } else if (motif === 3) {
    // L-shaped wing dividers + stealth pillars
    drawVWall(grid, midX, 1, h - 2, [doorY1]);
    drawHWall(grid, Math.floor(h / 2), midX + 1, w - 2, [innerX]);
    setWall(grid, 3, 2);
    setWall(grid, 3, h - 3);
  } else {
    // Multi-chamber vault with central pillar ring
    drawVWall(grid, midX, 1, h - 2, [doorY1]);
    drawVWall(grid, innerX, 1, h - 2, [doorY2]);
    setWall(grid, midX + 2, 2);
    setWall(grid, midX + 2, h - 3);
    setWall(grid, 4, Math.floor(h / 2));
  }

  // Add subtle deterministic cover pillars in open areas without blocking perimeter lanes
  for (let p = 0; p < 2 + Math.floor(world / 3); p++) {
    const px = seededInt(rng, 2, w - 3);
    const py = seededInt(rng, 2, h - 3);
    if (
      Math.abs(px - midX) > 1 &&
      Math.abs(px - innerX) > 1 &&
      px !== 1 &&
      px !== w - 2 &&
      py !== doorY1 &&
      py !== doorY2
    ) {
      if (grid[py][px] === '.' && (px % 2 === 0 || py % 2 === 0)) {
        setWall(grid, px, py);
      }
    }
  }

  spawn = { x: 1, y: Math.floor(h / 2) };
  setFloor(grid, spawn.x, spawn.y);
  setFloor(grid, 2, spawn.y);

  // Place loot & exit in inner vault wing
  if (motif === 3) {
    loot = { x: w - 2, y: 1 };
    exit = { x: w - 2, y: h - 2 };
  } else {
    loot = { x: w - 2, y: idxInWorld % 2 === 0 ? 1 : h - 2 };
    exit = { x: w - 2, y: idxInWorld % 2 === 0 ? h - 2 : 1 };
  }
  setFloor(grid, loot.x, loot.y);
  setFloor(grid, exit.x, exit.y);

  // Determine how many switches/ghosts this level targets
  const targetGhosts =
    world <= 2
      ? idxInWorld < 6
        ? 1
        : 2
      : world <= 5
        ? idxInWorld < 4
          ? 2
          : 3
        : world === 6
          ? idxInWorld < 4
            ? 3
            : 4
          : idxInWorld < 3
            ? 3
            : 4;

  maxGhosts = Math.max(targetGhosts, world <= 2 ? 2 : world <= 5 ? 3 : 4);
  if (world === 2 && idxInWorld >= 8) maxGhosts = 3;

  // Place Door D1 on midX at doorY1, and Door D2 on innerX (or mid-horizontal gap in motif 3)
  const door1Pos = { x: motif === 2 ? midX - 1 : midX, y: doorY1 };
  setFloor(grid, door1Pos.x, door1Pos.y);
  setFloor(grid, door1Pos.x - 1, door1Pos.y);
  setFloor(grid, door1Pos.x + 1, door1Pos.y);

  const door2Pos =
    motif === 3
      ? { x: innerX, y: Math.floor(h / 2) }
      : { x: innerX, y: doorY2 };
  setFloor(grid, door2Pos.x, door2Pos.y);
  setFloor(grid, door2Pos.x - 1, door2Pos.y);
  setFloor(grid, door2Pos.x + 1, door2Pos.y);
  if (motif === 3) {
    setFloor(grid, door2Pos.x, door2Pos.y - 1);
    setFloor(grid, door2Pos.x, door2Pos.y + 1);
  }

  // Place switches in safe reachable alcoves!
  const westSlots: Point[] = [
    { x: 2, y: 1 },
    { x: 2, y: h - 2 },
    { x: midX - 3, y: 1 },
    { x: midX - 3, y: h - 2 },
  ];
  const midSlots: Point[] = [
    { x: innerX - 1, y: 1 },
    { x: innerX - 1, y: h - 2 },
    { x: midX + 2, y: 1 },
    { x: midX + 2, y: h - 2 },
  ];

  for (const pt of [...westSlots, ...midSlots]) {
    setFloor(grid, pt.x, pt.y);
    setFloor(grid, pt.x, pt.y === 1 ? 2 : pt.y - 1);
  }

  // Add subtle stealth baffle next to mid-wing plate alcoves so waiting ghosts aren't sniped from afar
  if (midSlots[0].x - 1 > midX + 1) {
    setWall(grid, midSlots[0].x - 1, 1);
    setWall(grid, midSlots[1].x - 1, h - 2);
  }

  // Assign switches based on targetGhosts and World mechanics
  const switchPlan: {
    kind: 'plate' | 'lever';
    pos: Point;
    targets: string[];
    zone: 'west' | 'mid';
  }[] = [];

  if (targetGhosts === 1) {
    switchPlan.push({
      kind: 'plate',
      pos: westSlots[idxInWorld % 2],
      targets: ['D1'],
      zone: 'west',
    });
    doors.push({ id: 'D1', x: door1Pos.x, y: door1Pos.y, requiredIds: ['S1'], logic: 'AND' });
    if (world >= 2 && idxInWorld % 2 === 1) {
      switchPlan.push({
        kind: 'lever',
        pos: midSlots[0],
        targets: ['D2'],
        zone: 'mid',
      });
      doors.push({ id: 'D2', x: door2Pos.x, y: door2Pos.y, requiredIds: ['S2'], logic: 'AND' });
    }
  } else if (targetGhosts === 2) {
    const cascade = world >= 4 || idxInWorld % 2 === 1;
    if (cascade) {
      switchPlan.push({ kind: 'plate', pos: westSlots[0], targets: ['D1'], zone: 'west' });
      switchPlan.push({
        kind: idxInWorld % 3 === 0 ? 'lever' : 'plate',
        pos: midSlots[1],
        targets: ['D2'],
        zone: 'mid',
      });
      doors.push({ id: 'D1', x: door1Pos.x, y: door1Pos.y, requiredIds: ['S1'], logic: 'AND' });
      doors.push({ id: 'D2', x: door2Pos.x, y: door2Pos.y, requiredIds: ['S2'], logic: 'AND' });
    } else {
      switchPlan.push({ kind: 'plate', pos: westSlots[0], targets: ['D1'], zone: 'west' });
      switchPlan.push({ kind: 'plate', pos: westSlots[1], targets: ['D1'], zone: 'west' });
      doors.push({
        id: 'D1',
        x: door1Pos.x,
        y: door1Pos.y,
        requiredIds: ['S1', 'S2'],
        logic: 'AND',
      });
    }
  } else if (targetGhosts === 3) {
    if (world >= 7 || idxInWorld % 2 === 0) {
      switchPlan.push({ kind: 'plate', pos: westSlots[0], targets: ['D1'], zone: 'west' });
      switchPlan.push({ kind: 'plate', pos: midSlots[0], targets: ['D2'], zone: 'mid' });
      switchPlan.push({ kind: 'plate', pos: midSlots[1], targets: ['D2'], zone: 'mid' });
      doors.push({ id: 'D1', x: door1Pos.x, y: door1Pos.y, requiredIds: ['S1'], logic: 'AND' });
      doors.push({
        id: 'D2',
        x: door2Pos.x,
        y: door2Pos.y,
        requiredIds: ['S2', 'S3'],
        logic: 'AND',
      });
    } else {
      switchPlan.push({ kind: 'plate', pos: westSlots[0], targets: ['D1'], zone: 'west' });
      switchPlan.push({ kind: 'plate', pos: westSlots[1], targets: ['D1'], zone: 'west' });
      switchPlan.push({
        kind: idxInWorld % 3 === 1 ? 'lever' : 'plate',
        pos: midSlots[0],
        targets: ['D2'],
        zone: 'mid',
      });
      doors.push({
        id: 'D1',
        x: door1Pos.x,
        y: door1Pos.y,
        requiredIds: ['S1', 'S2'],
        logic: 'AND',
      });
      doors.push({ id: 'D2', x: door2Pos.x, y: door2Pos.y, requiredIds: ['S3'], logic: 'AND' });
    }
  } else {
    switchPlan.push({ kind: 'plate', pos: westSlots[0], targets: ['D1'], zone: 'west' });
    switchPlan.push({ kind: 'plate', pos: westSlots[1], targets: ['D1'], zone: 'west' });
    switchPlan.push({ kind: 'plate', pos: midSlots[0], targets: ['D2'], zone: 'mid' });
    switchPlan.push({ kind: 'plate', pos: midSlots[1], targets: ['D2'], zone: 'mid' });
    doors.push({
      id: 'D1',
      x: door1Pos.x,
      y: door1Pos.y,
      requiredIds: ['S1', 'S2'],
      logic: 'AND',
    });
    doors.push({
      id: 'D2',
      x: door2Pos.x,
      y: door2Pos.y,
      requiredIds: ['S3', 'S4'],
      logic: 'AND',
    });
  }

  switchPlan.forEach((sw, i) => {
    const sid = `S${i + 1}`;
    if (sw.kind === 'plate') {
      pressurePlates.push({ id: sid, x: sw.pos.x, y: sw.pos.y, targetIds: sw.targets });
    } else {
      levers.push({ id: sid, x: sw.pos.x, y: sw.pos.y, targetIds: sw.targets, mode: 'toggle' });
    }
  });

  // Add Security Cameras (World 2+)
  const numCameras =
    world === 2
      ? 1 + (idxInWorld >= 5 ? 1 : 0)
      : world <= 4
        ? 1 + (idxInWorld % 2)
        : world <= 7
          ? 2
          : 2 + (idxInWorld >= 6 ? 1 : 0);

  if (world >= 2) {
    const camCandidates: CameraConfig[] = [
      {
        id: 'C1',
        x: midX + 1,
        y: 1,
        baseAngleDeg: 105,
        sweepAngleDeg: 60,
        sweepPeriodTicks: 240,
        fovDeg: 45,
        range: 4,
      },
      {
        id: 'C2',
        x: w - 3,
        y: Math.floor(h / 2),
        baseAngleDeg: 180,
        sweepAngleDeg: 70,
        sweepPeriodTicks: 260,
        fovDeg: 45,
        range: 4,
      },
      {
        id: 'C3',
        x: 4,
        y: 1,
        baseAngleDeg: 85,
        sweepAngleDeg: 55,
        sweepPeriodTicks: 220,
        fovDeg: 42,
        range: 3,
      },
    ];
    for (let c = 0; c < Math.min(numCameras, camCandidates.length); c++) {
      const cam = camCandidates[c];
      if (
        !switchPlan.some((s) => s.pos.x === cam.x && s.pos.y === cam.y) &&
        !(cam.x === spawn.x && cam.y === spawn.y)
      ) {
        cameras.push(cam);
      }
    }
  }

  // Add Cycling & Switchable Lasers (World 3+)
  if (world >= 3) {
    const laserX = midX + 1;
    const laserY = Math.floor(h / 2);
    if (
      grid[laserY]?.[laserX] === '.' &&
      !doors.some((d) => d.x === laserX && d.y === laserY)
    ) {
      const disableByS1 = idxInWorld % 2 === 0 && switchPlan.length > 0;
      lasers.push({
        id: 'LZ1',
        cells: [{ x: laserX, y: laserY }],
        cycleOnTicks: Math.min(160, 90 + world * 6),
        cycleOffTicks: Math.max(75, 120 - world * 4),
        phaseOffsetTicks: (idxInWorld * 37) % 180,
        ...(disableByS1 ? { disableIds: ['S1'], disableLogic: 'OR' } : {}),
      });
    }
    if (world >= 5) {
      const lx2 = w - 2;
      const ly2 = Math.floor(h / 2);
      if (
        grid[ly2]?.[lx2] === '.' &&
        !(loot.x === lx2 && loot.y === ly2) &&
        !(exit.x === lx2 && exit.y === ly2) &&
        !doors.some((d) => d.x === lx2 && d.y === ly2)
      ) {
        lasers.push({
          id: 'LZ2',
          cells: [{ x: lx2, y: ly2 }],
          cycleOnTicks: 105,
          cycleOffTicks: 95,
          phaseOffsetTicks: 60,
        });
      }
    }
  }

  // Add Guards (1 in early worlds, 2-3 in later worlds)
  const numGuards = world <= 3 ? 1 : world <= 7 ? 2 : 2 + (idxInWorld >= 5 ? 1 : 0);
  const guardSpeed = Math.max(12, 20 - world);

  const guardTemplates: GuardConfig[] = [
    {
      id: 'G1',
      waypoints: [
        { x: midX + 1, y: 2, waitTicks: 18 },
        { x: midX + 1, y: h - 3, waitTicks: 18 },
      ],
      stepTicks: guardSpeed,
      visionRange: 4,
      visionFovDeg: 65,
    },
    {
      id: 'G2',
      waypoints: [
        { x: 4, y: 2, waitTicks: 18 },
        { x: 4, y: h - 3, waitTicks: 18 },
      ],
      stepTicks: guardSpeed + 2,
      visionRange: 4,
      visionFovDeg: 60,
    },
    {
      id: 'G3',
      waypoints: [
        { x: innerX + 1, y: 2, waitTicks: 18 },
        { x: innerX + 1, y: h - 3, waitTicks: 18 },
      ],
      stepTicks: guardSpeed,
      visionRange: 4,
      visionFovDeg: 65,
    },
  ];

  for (let g = 0; g < Math.min(numGuards, guardTemplates.length); g++) {
    const gt = guardTemplates[g];
    const minY = Math.min(gt.waypoints[0].y, gt.waypoints[1].y);
    const maxY = Math.max(gt.waypoints[0].y, gt.waypoints[1].y);
    const gx = gt.waypoints[0].x;
    if (gx > 0 && gx < w - 1 && !doors.some((d) => d.x === gx)) {
      for (let y = minY; y <= maxY; y++) {
        setFloor(grid, gx, y);
      }
      guards.push(gt);
    }
  }

  const worldHints = [
    'Coordinate ghosts and avoid patrolling guards.',
    'Time your movement between camera sweeps and hold plates safely.',
    'Wait for laser cycles or trigger switch bypasses before crossing.',
    'Plan all three runs before executing multi-wing switches.',
    'Layer ghost timelines to clear interconnected locks.',
    'Keep ghosts sheltered out of camera and guard sightlines.',
    'Hold entry doors open for later ghosts to reach deeper switches.',
    'Navigate multi-guard crossfire across large vault corridors.',
    'Synchronize up to four past selves under heavy surveillance.',
    id === 100
      ? 'Chronos Vault Prime: Coordinate all four ghosts to unlock the final vault.'
      : 'Synthesize every stealth and time-loop skill to breach the Final Heist.',
  ];
  hint = worldHints[world - 1];

  const buildCandidateLevel = (): LevelData => ({
    id,
    name,
    world,
    difficulty,
    width: w,
    height: h,
    layout: gridToLayout(grid),
    spawn,
    loot,
    exit,
    guards,
    cameras,
    levers,
    pressurePlates,
    doors,
    lasers,
    maxGhosts,
    optimalGhosts: switchPlan.length,
    timeLimitTicks: 3600,
    hint,
  });

  // Iteratively verify with real 60 Hz BFS solver; relax any conflicting hazard if a switch alcove is overly suppressed
  for (let attempt = 0; attempt < 8; attempt++) {
    const level = buildCandidateLevel();
    const runs: RecordedRun[] = [];
    let solvedAllSwitches = true;

    for (let sIdx = 0; sIdx < switchPlan.length; sIdx++) {
      const sw = switchPlan[sIdx];
      const r = findRunToGoal(level, runs, sw.pos, {
        interactAtGoal: sw.kind === 'lever',
        stayUntilTick: sw.kind === 'plate' ? 1400 : undefined,
        maxTicks: 1400,
      });
      if (!r) {
        solvedAllSwitches = false;
        break;
      }
      runs.push(r);
    }

    if (solvedAllSwitches) {
      const finalRun = findRunToGoal(level, runs, exit, {
        collectLootFirst: true,
        maxTicks: 1400,
      });
      const ts = new Simulation(level, runs); for(let i=0;i<500;i++) ts.step(); console.log("tick 500 doors:", ts.state.doors, "plates:", ts.state.pressurePlates, "ghosts:", ts.state.ghosts.map(g=>({x:g.x,y:g.y,alive:g.alive}))); if (finalRun) {
        runs.push(finalRun);
        if (verifySolution(level, runs)) {
          level.optimalGhosts = Math.min(level.maxGhosts, runs.length - 1);
          return { level, solution: runs };
        }
      }
    }

    if (attempt === 7) {
      console.error(`DEBUG L${id} attempt ${attempt}: solvedAllSwitches=${solvedAllSwitches}, runs=${runs.length}`);
      console.error(level.layout.join('\n'));
      console.error('switches:', JSON.stringify(switchPlan));
      console.error('doors:', JSON.stringify(doors));
    }

    if (attempt === 0 && cameras.length > 1) {
      cameras.pop();
    } else if (attempt === 1 && guards.length > 1) {
      guards.pop();
    } else if (attempt === 2 && lasers.length > 1) {
      lasers.pop();
    } else if (attempt === 3 && cameras.length > 0) {
      cameras[0].range = 3;
      cameras[0].sweepAngleDeg = 40;
    } else if (attempt === 4) {
      for (const sw of switchPlan) {
        setWall(grid, sw.pos.x - 1, sw.pos.y);
      }
    } else if (attempt === 5) {
      for (let x = 2; x < w - 2; x++) {
        if (x !== door1Pos.x && x !== door2Pos.x) {
          setFloor(grid, x, 1);
          setFloor(grid, x, h - 2);
        }
      }
    } else if (attempt === 6) {
      cameras.length = 0;
      lasers.length = 0;
    } else {
      guards.length = 0;
    }
  }

  throw new Error(`Unable to verify solvable layout for level ${id}`);
}

async function main() {
  const outRoot = path.resolve(process.cwd(), 'src/data/levels');
  fs.mkdirSync(outRoot, { recursive: true });

  let verifiedCount = 0;
  for (let id = 45; id <= 45; id++) {
    const { level, solution } = buildLevel(id);
    const val = validateLevel(level);
    if (!val.valid) {
      throw new Error(`Validation failed for level ${id}: ${val.errors.join('; ')}`);
    }
    if (!verifySolution(level, solution)) {
      throw new Error(`Simulation verification failed for level ${id}`);
    }

    const worldFolder = `world-${String(level.world).padStart(2, '0')}`;
    const levelFile = `level-${String(level.id).padStart(3, '0')}.json`;
    const dir = path.join(outRoot, worldFolder);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, levelFile), JSON.stringify(level, null, 2) + '\n', 'utf8');
    verifiedCount++;
  }

  console.log(`Successfully built, validated, and 60Hz-simulated ${verifiedCount}/100 levels!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
