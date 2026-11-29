import fs from 'node:fs';
import path from 'node:path';
import { isPointInVisionCone } from '../src/engine/Grid';
import { Simulation, STEP_TICKS } from '../src/engine/Simulation';
import { validateLevel } from '../src/systems/LevelValidator';
import type {
  ActionCode,
  CameraConfig,
  DominoConsequence,
  DominoRule,
  DoorConfig,
  GuardConfig,
  LaserConfig,
  LevelData,
  LeverConfig,
  Point,
  PowerCircuitConfig,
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
    const blocked = new Set<string>();
    const hazard = new Set<string>();
    for (let sub = 0; sub < STEP_TICKS; sub++) {
      if (sub === 0) {
        for (const d of sim.state.doors) {
          if (!d.isOpen) blocked.add(`${d.x},${d.y}`);
        }
      }
      for (const l of sim.state.lasers) {
        if (l.isActive && !l.disabled) {
          for (const c of l.cells) hazard.add(`${c.x},${c.y}`);
        }
      }
      sim.step();
    }
    blockedAtStep.push(blocked);
    hazardAtStep.push(hazard);
  }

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
    if (options.collectLootFirst) {
      return { ok: false, endTick: targetEndTick };
    }
    const arrived =
      testSim.state.player.x === goal.x && testSim.state.player.y === goal.y;
    return { ok: arrived, endTick: targetEndTick };
  };

  // BFS in (x, y, step, looted) with parent pointer (zero move-array cloning)
  const visited = new Set<string>();
  const queue: {
    x: number;
    y: number;
    step: number;
    looted: boolean;
    move: ActionCode | null;
    parent: number;
  }[] = [
    {
      x: level.spawn.x,
      y: level.spawn.y,
      step: 0,
      looted: level.spawn.x === level.loot.x && level.spawn.y === level.loot.y,
      move: null,
      parent: -1,
    },
  ];
  visited.add(`${level.spawn.x},${level.spawn.y},0,${queue[0].looted ? 1 : 0}`);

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
  const dirs: { code: ActionCode | null; dx: number; dy: number }[] = [
    { code: 'R', dx: 1, dy: 0 },
    { code: 'D', dx: 0, dy: 1 },
    { code: 'L', dx: -1, dy: 0 },
    { code: 'U', dx: 0, dy: -1 },
    { code: null, dx: 0, dy: 0 },
  ];

  let verifyAttempts = 0;
  while (head < queue.length) {
    const idx = head++;
    const cur = queue[idx];
    const goalMet =
      cur.x === goal.x &&
      cur.y === goal.y &&
      (!options.collectLootFirst || cur.looted);

    if (goalMet && verifyAttempts < 6) {
      verifyAttempts++;
      const moves: (ActionCode | null)[] = [];
      let p = idx;
      while (p > 0) {
        moves.push(queue[p].move);
        p = queue[p].parent;
      }
      moves.reverse();

      const actions: RecordedAction[] = [];
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i];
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
        move: d.code,
        parent: idx,
      });
    }
  }

  return null;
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
    // L2: Single lever opens door via Power Network
    drawVWall(grid, 6, 1, h - 2, [4]);
    setWall(grid, 3, 2);
    setWall(grid, 3, 6);
    spawn = { x: 1, y: 4 };
    const node1 = { x: 2, y: 4 };
    setFloor(grid, node1.x, node1.y);
    levers.push({ id: 'L1', x: 4, y: 2, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 6, y: 4, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 8, y: 2 };
    exit = { x: 9, y: 6 };
    hint = 'Press E near the lever to route power through the Vault Bus and open the door.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Main Power Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'VAULT_RELAY', label: 'Bulkhead Relay', initialPowered: false, initialRoute: 'LOCKED' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L2_POWER_CASCADE',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT',
            notification: 'POWER ROUTED → MAIN VAULT',
            emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
          },
        ],
      },
      {
        id: 'L2_RELAY_UNLOCK',
        trigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'VAULT_RELAY',
            operation: 'POWER_ON',
            route: 'ENGAGED',
            notification: 'RELAY ENERGIZED → BULKHEAD',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 1, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 4, y: 2 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 3) {
    // L3: Maze + Lever + Domino Bus
    drawVWall(grid, 3, 1, 5);
    drawVWall(grid, 6, 1, h - 2, [5]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 4);
    spawn = { x: 1, y: 2 };
    const node1 = { x: 2, y: 2 };
    setFloor(grid, node1.x, node1.y);
    levers.push({ id: 'L1', x: 4, y: 1, targetIds: ['D1'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 6, y: 5, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 8, y: 3 };
    exit = { x: 9, y: 7 };
    hint = 'Navigate the drafting corridors, flip the north switch to route power, and extract the core.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Main Power Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'VAULT_RELAY', label: 'Bulkhead Relay', initialPowered: false, initialRoute: 'LOCKED' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L3_POWER_ROUTE',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'NORTH_CORRIDOR',
            notification: 'POWER ROUTED → NORTH CORRIDOR',
            emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
          },
        ],
      },
      {
        id: 'L3_DOOR_CHAIN',
        trigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'VAULT_RELAY',
            operation: 'POWER_ON',
            route: 'UNLOCK_BUS',
            notification: 'VAULT RELAY → ENERGIZED',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 1, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 0, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 4, y: 1 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 4) {
    // L4: First Ghost Pressure Plate puzzle with Domino Bus!
    drawVWall(grid, 5, 1, h - 2, [4]);
    drawHWall(grid, 3, 1, 3);
    spawn = { x: 1, y: 5 };
    const node1 = { x: 2, y: 5 };
    setFloor(grid, node1.x, node1.y);
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    doors.push({ id: 'D1', x: 5, y: 4, requiredIds: ['P1'], logic: 'AND' });
    loot = { x: 8, y: 2 };
    exit = { x: 9, y: 6 };
    hint = 'Stand on the pressure plate, then press R to rewind. Ghost 1 sustains the Domino power bus!';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Vault Power Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'GATE_CIRCUIT', label: 'Gate Relay', initialPowered: false, initialRoute: 'LOCKED' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L4_PLATE_ENGAGE',
        trigger: { type: 'PLATE_PRESSED', sourceId: 'P1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'GATE_HOLD',
            notification: 'POWER ROUTED → GATE CIRCUIT',
          },
          {
            system: 'POWER',
            targetId: 'GATE_CIRCUIT',
            operation: 'POWER_ON',
            route: 'ACTIVE',
            notification: 'GATE RELAY → SUSTAINED',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
        ],
      },
      {
        id: 'L4_PLATE_RELEASE',
        trigger: { type: 'PLATE_RELEASED', sourceId: 'P1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'POWER_OFF',
            route: 'STANDBY',
            notification: 'POWER CUT → GATE CIRCUIT',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'CLOSE',
            notification: 'SECURITY DOOR → SEALED',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 900 });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 5) {
    // L5: Conditional Domino Chain: Ghost holds P1 so Lever L1 unlocks D2 instead of overloading!
    drawVWall(grid, 5, 1, h - 2, [4]);
    drawVWall(grid, 9, 1, h - 2, [6]);
    spawn = { x: 1, y: 4 };
    const node1 = { x: 2, y: 4 };
    setFloor(grid, node1.x, node1.y);
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    levers.push({ id: 'L1', x: 7, y: 1, targetIds: ['D2'], mode: 'toggle' });
    doors.push({ id: 'D1', x: 5, y: 4, requiredIds: ['P1'], logic: 'AND' });
    doors.push({ id: 'D2', x: 9, y: 6, requiredIds: ['L1'], logic: 'AND' });
    loot = { x: 11, y: 2 };
    exit = { x: 11, y: 6 };
    hint = 'Have Ghost 1 hold the entry plate, then flip the inner lever to complete the Domino route.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Main Vault Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'INNER_BUS', label: 'Inner Vault Bus', initialPowered: false, initialRoute: 'STANDBY' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L5_PLATE_ROUTE',
        trigger: { type: 'PLATE_PRESSED', sourceId: 'P1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'BRIDGE_READY',
            notification: 'POWER ROUTED → OUTER GATE',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'OUTER DOOR → UNLOCKED',
          },
        ],
      },
      {
        id: 'L5_LEVER_CASCADE',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [{ kind: 'PLATE_ACTIVE', id: 'P1' }],
        consequences: [
          {
            system: 'POWER',
            targetId: 'INNER_BUS',
            operation: 'SET_ROUTE',
            route: 'INNER_VAULT',
            notification: 'POWER ROUTED → INNER VAULT',
          },
          {
            system: 'DOOR',
            targetId: 'D2',
            operation: 'OPEN',
            notification: 'INNER DOOR → UNLOCKED',
          },
          {
            system: 'MECHANISM',
            targetId: 'L1',
            operation: 'LOCK_LEVER',
            notification: 'CIRCUIT LOCKED → VAULT SECURE',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 2, y: 1 }, { stayUntilTick: 900 });
    const r2 = r1 ? findRunToGoal(level, [r1], { x: 7, y: 1 }, { interactAtGoal: true }) : null;
    const r3 = r1 && r2 ? findRunToGoal(level, [r1, r2], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2 || !r3) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2, r3] };
  }

  if (id === 6) {
    // L6: Two-plate AND-gate with Domino power surge
    drawVWall(grid, 7, 1, h - 2, [4]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 5);
    spawn = { x: 1, y: 4 };
    const node1 = { x: 2, y: 4 };
    setFloor(grid, node1.x, node1.y);
    pressurePlates.push({ id: 'P1', x: 2, y: 1, targetIds: ['D1'] });
    pressurePlates.push({ id: 'P2', x: 2, y: 7, targetIds: ['D1'] });
    doors.push({ id: 'D1', x: 7, y: 4, requiredIds: ['P1', 'P2'], logic: 'AND' });
    loot = { x: 10, y: 2 };
    exit = { x: 11, y: 6 };
    hint = 'Both plates must charge the Dual Bus simultaneously. Layer Ghost 1 and Ghost 2.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Dual Phase Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'PHASE_B', label: 'Secondary Phase', initialPowered: false, initialRoute: 'STANDBY' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L6_PHASE_A',
        trigger: { type: 'PLATE_PRESSED', sourceId: 'P1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'POWER_ON',
            route: 'PHASE_A',
            notification: 'PHASE A → CHARGED',
          },
        ],
      },
      {
        id: 'L6_PHASE_B_DUAL',
        trigger: { type: 'PLATE_PRESSED', sourceId: 'P2' },
        conditions: [{ kind: 'PLATE_ACTIVE', id: 'P1' }],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT',
            notification: 'POWER ROUTED → MAIN VAULT',
          },
          {
            system: 'POWER',
            targetId: 'PHASE_B',
            operation: 'POWER_ON',
            route: 'SYNCHRONIZED',
            notification: 'DUAL PHASE → SYNCHRONIZED',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 2, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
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
    // L8: Guard + Lever Domino Lure (3-system cascade: Power -> Door -> Guard Investigation)
    drawVWall(grid, 8, 1, h - 2, [4]);
    setWall(grid, 4, 3);
    setWall(grid, 4, 5);
    spawn = { x: 1, y: 4 };
    const node1 = { x: 2, y: 4 };
    setFloor(grid, node1.x, node1.y);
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
    hint = 'Send Ghost 1 to pull the north lever: power reroutes, the gate unlocks, and the guard investigates south.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'East Gate Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L8_DOMINO_LURE',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT',
            notification: 'POWER ROUTED → EAST GATE',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 6, y: 7 },
            durationTicks: 180,
            notification: 'GUARD RESPONSE → INVESTIGATING SOUTH',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 5, y: 1 }, { interactAtGoal: true });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 9) {
    // L9: Guard + Pressure Plate (Ghost stays safely in side alcove, triggering 3-system cascade)
    drawVWall(grid, 8, 1, h - 2, [4]);
    drawHWall(grid, 3, 2, 4);
    spawn = { x: 1, y: 4 };
    const node1 = { x: 2, y: 4 };
    setFloor(grid, node1.x, node1.y);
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
    hint = 'Shelter Ghost 1 on the shielded plate to sustain the Domino circuit and open the east gate.';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Vault Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
      { id: 'AUX_BUS', label: 'Sensor Relay', initialPowered: true, initialRoute: 'ACTIVE' },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L9_PLATE_CASCADE',
        trigger: { type: 'PLATE_PRESSED', sourceId: 'P1' },
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT',
            notification: 'POWER ROUTED → MAIN VAULT',
          },
          {
            system: 'POWER',
            targetId: 'AUX_BUS',
            operation: 'POWER_OFF',
            route: 'BYPASSED',
            notification: 'SENSOR RELAY → BYPASSED',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
      maxGhosts, optimalGhosts: 1, timeLimitTicks: 3600, hint,
    };
    const r1 = findRunToGoal(level, [], { x: 3, y: 1 }, { stayUntilTick: 1200 });
    const r2 = r1 ? findRunToGoal(level, [r1], exit, { collectLootFirst: true }) : null;
    if (!r1 || !r2) throw new Error(`Failed L${id}`);
    return { level, solution: [r1, r2] };
  }

  if (id === 10) {
    // L10: World 1 Finale — Conditional Domino Protocol (P1 active vs inactive!)
    drawVWall(grid, 8, 1, h - 2, [4]);
    drawHWall(grid, 3, 1, 3);
    setWall(grid, 5, 5);
    spawn = { x: 1, y: 5 };
    const node1 = { x: 2, y: 5 };
    setFloor(grid, node1.x, node1.y);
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
    hint = 'Ghost 1 must hold P1 before Ghost 2 pulls L1—otherwise the main bus overloads!';
    const powerCircuits: PowerCircuitConfig[] = [
      { id: 'MAIN_BUS', label: 'Training Core Bus', initialPowered: false, initialRoute: 'STANDBY', nodePos: node1 },
    ];
    const dominoRules: DominoRule[] = [
      {
        id: 'L10_CONDITIONAL_SUCCESS',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [
          { kind: 'PLATE_ACTIVE', id: 'P1' },
          { kind: 'CIRCUIT_NOT_OVERLOADED', id: 'MAIN_BUS' },
        ],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'MAIN_VAULT',
            notification: 'POWER ROUTED → TRAINING CORE',
          },
          {
            system: 'DOOR',
            targetId: 'D1',
            operation: 'OPEN',
            notification: 'SECURITY DOOR → UNLOCKED',
          },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 6, y: 2 },
            durationTicks: 180,
            notification: 'GUARD RESPONSE → INVESTIGATING NORTH',
          },
        ],
      },
      {
        id: 'L10_CONDITIONAL_OVERLOAD',
        trigger: { type: 'LEVER_ACTIVATED', sourceId: 'L1' },
        conditions: [{ kind: 'PLATE_INACTIVE', id: 'P1' }],
        consequences: [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'OVERLOAD',
            notification: 'CIRCUIT OVERLOAD → PLATE P1 REQUIRED',
          },
          {
            system: 'GUARD',
            targetId: 'G1',
            operation: 'INVESTIGATE',
            investigatePos: { x: 5, y: 7 },
            durationTicks: 220,
            notification: 'GUARD RESPONSE → ALERT INVESTIGATION',
          },
        ],
      },
    ];
    const level: LevelData = {
      id, name, world, difficulty: 3, width: w, height: h, layout: gridToLayout(grid),
      spawn, loot, exit, guards, cameras, levers, pressurePlates, doors, lasers,
      powerCircuits, dominoRules,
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

  // Add 2-tile stealth baffle next to mid-wing plate alcoves so waiting ghosts aren't sniped diagonally
  if (midSlots[0].x - 1 > midX + 1) {
    setWall(grid, midSlots[0].x - 1, 1);
    setWall(grid, midSlots[0].x - 1, 2);
    setWall(grid, midSlots[1].x - 1, h - 2);
    setWall(grid, midSlots[1].x - 1, h - 3);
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

  // Ensure last switch in World 4+ multi-ghost puzzles is a Domino Power Lever
  // so players and ghosts trigger conditional Scenario A/B/C/D chain reactions!
  if (world >= 4 && switchPlan.length >= 2) {
    const lastIdx = switchPlan.length - 1;
    switchPlan[lastIdx].kind = 'lever';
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
    'Coordinate ghosts and trigger Domino switches while avoiding patrolling guards.',
    'Flip power switches to reconfigure cameras and open gates between sweeps.',
    'Trigger Domino relays to cut laser grids or route power past cycling beams.',
    'Hold prerequisite plates with ghosts before flipping the main Domino lever.',
    'Different plate combinations route power to different vault circuits.',
    'Keep ghosts sheltered on plates while your final Domino lever clears the path.',
    'Watch for circuit overload traps when triggers are fired out of sequence.',
    'Layer multi-circuit Domino cascades across guards, cameras, and lasers.',
    'Synchronize up to four past selves through state-dependent Domino circuits.',
    id === 100
      ? 'Chronos Vault Prime: Hold all relay plates and fire the Master Domino Lever to breach the final vault.'
      : 'Synthesize every stealth, ghost, and Domino Protocol skill to clear the Final Heist.',
  ];
  hint = worldHints[world - 1];

  const powerNodePos = { x: 2, y: spawn.y };
  setFloor(grid, powerNodePos.x, powerNodePos.y);

  const buildDominoData = (): {
    powerCircuits: PowerCircuitConfig[];
    dominoRules: DominoRule[];
  } => {
    const powerCircuits: PowerCircuitConfig[] = [
      {
        id: 'MAIN_BUS',
        label: 'Vault Main Bus',
        initialPowered: false,
        initialRoute: 'STANDBY',
        nodePos: powerNodePos,
      },
    ];
    if (world >= 5) {
      powerCircuits.push({
        id: 'SEC_BUS',
        label: 'Security Sub-Circuit',
        initialPowered: true,
        initialRoute: 'ALERT_GRID',
      });
    }

    const dominoRules: DominoRule[] = [];
    const primaryIdx = switchPlan.length - 1;
    const primaryId = `S${primaryIdx + 1}`;
    const primaryIsLever = switchPlan[primaryIdx]?.kind === 'lever';
    const primaryTriggerType = primaryIsLever ? 'LEVER_ACTIVATED' : 'PLATE_PRESSED';
    const plateIds = switchPlan
      .map((s, i) => ({ s, id: `S${i + 1}`, i }))
      .filter((item) => item.s.kind === 'plate' && item.i < primaryIdx)
      .map((item) => item.id);

    const doorMain = doors[doors.length - 1];
    const camMain = cameras[0];
    const laserMain = lasers[0];
    const guardMain = guards[0];

    // Primary Optimal Chain Reaction (fires when prerequisite plates are active)
    const optimalConsequences: DominoConsequence[] = [
      {
        system: 'POWER',
        targetId: 'MAIN_BUS',
        operation: 'SET_ROUTE',
        route: 'MAIN_VAULT',
        notification: 'POWER ROUTED → MAIN VAULT',
        emitTrigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
      },
    ];
    if (world >= 5) {
      optimalConsequences.push({
        system: 'POWER',
        targetId: 'SEC_BUS',
        operation: 'POWER_OFF',
        route: 'STANDBY',
        notification: 'SECURITY CIRCUIT → STANDBY',
      });
    }
    if (doorMain) {
      optimalConsequences.push({
        system: 'DOOR',
        targetId: doorMain.id,
        operation: 'OPEN',
        notification: 'SECURITY DOOR → UNLOCKED',
      });
    }
    if (laserMain) {
      optimalConsequences.push({
        system: 'LASER',
        targetId: laserMain.id,
        operation: 'DEACTIVATE',
        notification: 'LASER GRID → DEACTIVATED',
      });
    }
    if (camMain) {
      optimalConsequences.push({
        system: 'CAMERA',
        targetId: camMain.id,
        operation: 'ROTATE',
        angleDeg: -20,
        sweepAngleDeg: 30,
        notification: 'CAMERA NETWORK → RECONFIGURED',
      });
    }
    if (guardMain) {
      optimalConsequences.push({
        system: 'GUARD',
        targetId: guardMain.id,
        operation: 'INVESTIGATE',
        investigatePos: { x: guardMain.waypoints[0].x, y: guardMain.waypoints[0].y },
        durationTicks: 180,
        notification: 'GUARD RESPONSE → INVESTIGATING',
      });
    }

    dominoRules.push({
      id: `L${id}_DOMINO_OPTIMAL`,
      trigger: { type: primaryTriggerType, sourceId: primaryId },
      conditions: [
        ...plateIds.map((pid) => ({ kind: 'PLATE_ACTIVE' as const, id: pid })),
        { kind: 'CIRCUIT_NOT_OVERLOADED', id: 'MAIN_BUS' },
      ],
      consequences: optimalConsequences,
    });

    // Conditional Scenario Branches for Worlds 4-10 (when lever fires without all plates active)
    if (world >= 4 && primaryIsLever && plateIds.length >= 1) {
      const pA = plateIds[0];
      const pB = plateIds[1];

      if (pB) {
        // Scenario A: Plate A active, Plate B inactive -> partial route + laser surge + guard lure
        const scenACons: DominoConsequence[] = [
          {
            system: 'POWER',
            targetId: 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'NORTH_CONDUIT',
            notification: 'POWER ROUTED → NORTH CONDUIT',
          },
        ];
        if (laserMain) {
          scenACons.push({
            system: 'LASER',
            targetId: laserMain.id,
            operation: 'ACTIVATE',
            notification: 'LASER GRID → ACTIVATED',
          });
        }
        if (camMain) {
          scenACons.push({
            system: 'CAMERA',
            targetId: camMain.id,
            operation: 'BACKUP_SWEEP',
            notification: 'CAMERA NETWORK → BACKUP SURVEILLANCE',
          });
        }
        if (guardMain) {
          scenACons.push({
            system: 'GUARD',
            targetId: guardMain.id,
            operation: 'INVESTIGATE',
            investigatePos: {
              x: guardMain.waypoints[1]?.x ?? guardMain.waypoints[0].x,
              y: guardMain.waypoints[1]?.y ?? guardMain.waypoints[0].y,
            },
            durationTicks: 210,
            notification: 'GUARD RESPONSE → INVESTIGATING',
          });
        }
        dominoRules.push({
          id: `L${id}_SCENARIO_A`,
          trigger: { type: 'LEVER_ACTIVATED', sourceId: primaryId },
          conditions: [
            { kind: 'PLATE_ACTIVE', id: pA },
            { kind: 'PLATE_INACTIVE', id: pB },
            { kind: 'CIRCUIT_NOT_OVERLOADED', id: 'MAIN_BUS' },
          ],
          consequences: scenACons,
        });

        // Scenario B: Plate B active, Plate A inactive -> secondary circuit + camera rotation
        const scenBCons: DominoConsequence[] = [
          {
            system: 'POWER',
            targetId: world >= 5 ? 'SEC_BUS' : 'MAIN_BUS',
            operation: 'SET_ROUTE',
            route: 'SECONDARY_CIRCUIT',
            notification: 'POWER ROUTED → SECONDARY CIRCUIT',
          },
        ];
        if (laserMain) {
          scenBCons.push({
            system: 'LASER',
            targetId: laserMain.id,
            operation: 'DEACTIVATE',
            notification: 'LASER GRID → DEACTIVATED',
          });
        }
        if (camMain) {
          scenBCons.push({
            system: 'CAMERA',
            targetId: camMain.id,
            operation: 'ROTATE',
            angleDeg: 180,
            notification: 'CAMERA NETWORK → OPPOSITE CORRIDOR',
          });
        }
        if (doors[0]) {
          scenBCons.push({
            system: 'DOOR',
            targetId: doors[0].id,
            operation: 'CLOSE',
            notification: 'OUTER DOOR → SEALED',
          });
        }
        dominoRules.push({
          id: `L${id}_SCENARIO_B`,
          trigger: { type: 'LEVER_ACTIVATED', sourceId: primaryId },
          conditions: [
            { kind: 'PLATE_INACTIVE', id: pA },
            { kind: 'PLATE_ACTIVE', id: pB },
            { kind: 'CIRCUIT_NOT_OVERLOADED', id: 'MAIN_BUS' },
          ],
          consequences: scenBCons,
        });
      }

      // Scenario D: Neither plate active -> Emergency Overload + Security Alert!
      const scenDCons: DominoConsequence[] = [
        {
          system: 'POWER',
          targetId: 'MAIN_BUS',
          operation: 'OVERLOAD',
          notification: 'EMERGENCY POWER → CIRCUIT OVERLOAD',
        },
      ];
      if (laserMain) {
        scenDCons.push({
          system: 'LASER',
          targetId: laserMain.id,
          operation: 'ACTIVATE',
          notification: 'LASER GRID → EMERGENCY ACTIVE',
        });
      }
      if (camMain) {
        scenDCons.push({
          system: 'CAMERA',
          targetId: camMain.id,
          operation: 'BACKUP_SWEEP',
          notification: 'CAMERA NETWORK → ALERT SWEEP',
        });
      }
      if (guardMain) {
        scenDCons.push({
          system: 'GUARD',
          targetId: guardMain.id,
          operation: 'INVESTIGATE',
          investigatePos: {
            x: switchPlan[primaryIdx].pos.x,
            y: switchPlan[primaryIdx].pos.y,
          },
          durationTicks: 240,
          notification: 'GUARD RESPONSE → INVESTIGATING BREACH',
        });
      }
      dominoRules.push({
        id: `L${id}_SCENARIO_D_OVERLOAD`,
        trigger: { type: 'LEVER_ACTIVATED', sourceId: primaryId },
        conditions: pB
          ? [
              { kind: 'PLATE_INACTIVE', id: pA },
              { kind: 'PLATE_INACTIVE', id: pB },
            ]
          : [{ kind: 'PLATE_INACTIVE', id: pA }],
        consequences: scenDCons,
      });
    }

    // Also ensure World 2-3 cascading reaction on secondary entities when MAIN_BUS powers on
    if (world < 4 && (cameras[1] || lasers[0])) {
      const cascadeCons: DominoConsequence[] = [];
      if (cameras[1]) {
        cascadeCons.push({
          system: 'CAMERA',
          targetId: cameras[1].id,
          operation: 'ROTATE',
          angleDeg: 0,
          sweepAngleDeg: 25,
          notification: 'AUX CAMERA → SHIFTED',
        });
      }
      if (lasers[0]) {
        cascadeCons.push({
          system: 'LASER',
          targetId: lasers[0].id,
          operation: 'DEACTIVATE',
          notification: 'LASER GRID → POWER BYPASSED',
        });
      }
      if (cascadeCons.length > 0) {
        dominoRules.push({
          id: `L${id}_BUS_CASCADE`,
          trigger: { type: 'CIRCUIT_POWERED', sourceId: 'MAIN_BUS' },
          consequences: cascadeCons,
        });
      }
    }

    return { powerCircuits, dominoRules };
  };

  const buildCandidateLevel = (): LevelData => {
    const { powerCircuits, dominoRules } = buildDominoData();
    return {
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
      powerCircuits,
      dominoRules,
      maxGhosts,
      optimalGhosts: switchPlan.length,
      timeLimitTicks: 3600,
      hint,
    };
  };

  // Iteratively verify with real 60 Hz BFS solver; relax any conflicting hazard if a switch alcove is overly suppressed
  for (let attempt = 0; attempt < 9; attempt++) {
    const level = buildCandidateLevel();
    const runs: RecordedRun[] = [];
    let solvedAllSwitches = true;

    for (let sIdx = 0; sIdx < switchPlan.length; sIdx++) {
      const sw = switchPlan[sIdx];
      const r = findRunToGoal(level, runs, sw.pos, {
        interactAtGoal: sw.kind === 'lever',
        stayUntilTick: sw.kind === 'plate' ? 1500 : undefined,
        maxTicks: 800,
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
        maxTicks: 800,
      });
      if (finalRun) {
        runs.push(finalRun);
        if (verifySolution(level, runs)) {
          level.optimalGhosts = Math.min(level.maxGhosts, runs.length - 1);
          return { level, solution: runs };
        }
      }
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
  for (let id = 1; id <= 100; id++) {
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
