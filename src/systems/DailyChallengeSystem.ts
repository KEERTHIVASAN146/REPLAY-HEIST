import type { LevelData, ProgressionData, Rank } from '../types/game';
import { createSeededRng, getUtcDateKey, seededInt } from '../utils/random';
import { saveProgression } from '../utils/storage';
import { validateLevel } from './LevelValidator';
import { computeRank, isRankStrictlyBetter } from './RankingSystem';

export const DAILY_LEVEL_ID = 0;

/**
 * Generates a deterministic daily heist challenge from the UTC date string.
 * Every player on the same date receives the exact same puzzle layout, patrols, and timings.
 */
export function generateDailyChallenge(dateKey: string = getUtcDateKey()): LevelData {
  const rng = createSeededRng(`REPLAY_HEIST_DAILY_V1_${dateKey}`);
  const width = 17;
  const height = 11;

  const grid: string[][] = [];
  for (let y = 0; y < height; y++) {
    const row: string[] = [];
    for (let x = 0; x < width; x++) {
      row.push(x === 0 || y === 0 || x === width - 1 || y === height - 1 ? '#' : '.');
    }
    grid.push(row);
  }

  const midX = 8;
  const innerX = 13;
  const door1Y = seededInt(rng, 2, 8);
  const door2Y = seededInt(rng, 2, 8);

  for (let y = 1; y < height - 1; y++) {
    if (y !== door1Y) grid[y][midX] = '#';
    if (y !== door2Y) grid[y][innerX] = '#';
  }

  // Add seeded cover pillars in west & mid wings while keeping perimeter lanes clear
  const pillarCandidates = [
    { x: 4, y: 3 },
    { x: 4, y: 7 },
    { x: 10, y: 3 },
    { x: 10, y: 7 },
    { x: 6, y: 5 },
    { x: 11, y: 5 },
  ];
  for (const p of pillarCandidates) {
    if (rng() > 0.35) {
      grid[p.y][p.x] = '#';
    }
  }

  const spawn = { x: 1, y: 5 };
  const lootTop = rng() > 0.5;
  const loot = { x: 15, y: lootTop ? 1 : 9 };
  const exit = { x: 15, y: lootTop ? 9 : 1 };

  // Two west-wing switches (or 1 west + 1 mid) + optional 3rd mid switch
  const plate1 = { x: 2, y: 1 };
  const plate2 = { x: 2, y: 9 };
  const midSwitch = { x: 11, y: rng() > 0.5 ? 1 : 9 };

  // Ensure switch & door adjacencies are walkable
  for (const pt of [spawn, loot, exit, plate1, plate2, midSwitch]) {
    grid[pt.y][pt.x] = '.';
  }
  grid[door1Y][midX - 1] = '.';
  grid[door1Y][midX + 1] = '.';
  grid[door2Y][innerX - 1] = '.';
  grid[door2Y][innerX + 1] = '.';

  const guards = [
    {
      id: 'DG1',
      waypoints: [
        { x: 5, y: 2, waitTicks: seededInt(rng, 16, 28) },
        { x: 5, y: 8, waitTicks: seededInt(rng, 16, 28) },
      ],
      stepTicks: seededInt(rng, 15, 19),
      visionRange: 4,
      visionFovDeg: 65,
    },
    {
      id: 'DG2',
      waypoints: [
        { x: 10, y: 2, waitTicks: seededInt(rng, 16, 28) },
        { x: 10, y: 8, waitTicks: seededInt(rng, 16, 28) },
      ],
      stepTicks: seededInt(rng, 15, 19),
      visionRange: 4,
      visionFovDeg: 65,
    },
  ];
  for (let y = 2; y <= 8; y++) {
    grid[y][5] = '.';
    grid[y][10] = '.';
  }

  const cameras = [
    {
      id: 'DC1',
      x: 12,
      y: midSwitch.y === 1 ? 9 : 1,
      baseAngleDeg: midSwitch.y === 1 ? -135 : 135,
      sweepAngleDeg: 55,
      sweepPeriodTicks: seededInt(rng, 200, 260),
      fovDeg: 48,
      range: 4,
    },
  ];

  const laserY = door1Y === 5 ? 4 : 5;
  const lasers = [
    {
      id: 'DLZ1',
      cells: [{ x: 9, y: laserY }],
      cycleOnTicks: seededInt(rng, 100, 140),
      cycleOffTicks: seededInt(rng, 80, 110),
      phaseOffsetTicks: seededInt(rng, 0, 120),
    },
  ];

  const level: LevelData = {
    id: DAILY_LEVEL_ID,
    name: `Daily Vault · ${dateKey}`,
    world: 6,
    difficulty: 7,
    width,
    height,
    layout: grid.map((r) => r.join('')),
    spawn,
    loot,
    exit,
    guards,
    cameras,
    levers: [
      {
        id: 'S3',
        x: midSwitch.x,
        y: midSwitch.y,
        targetIds: ['D2'],
        mode: 'toggle',
      },
    ],
    pressurePlates: [
      { id: 'S1', x: plate1.x, y: plate1.y, targetIds: ['D1'] },
      { id: 'S2', x: plate2.x, y: plate2.y, targetIds: ['D1'] },
    ],
    doors: [
      { id: 'D1', x: midX, y: door1Y, requiredIds: ['S1', 'S2'], logic: 'AND' },
      { id: 'D2', x: innerX, y: door2Y, requiredIds: ['S3'], logic: 'AND' },
    ],
    lasers,
    maxGhosts: 3,
    optimalGhosts: 2,
    timeLimitTicks: 3600,
    hint: 'Daily Seeded Heist: Hold both entry plates with ghosts, flip the inner lever, and evade surveillance.',
  };

  const validation = validateLevel(level);
  if (!validation.valid) {
    throw new Error(`Daily level validation failed: ${validation.errors.join('; ')}`);
  }
  return level;
}

export function recordDailyVictory(
  progression: ProgressionData,
  level: LevelData,
  dateKey: string,
  ghostsUsed: number,
  timeTicks: number
): { updated: ProgressionData; rank: Rank } {
  const rank = computeRank(level, ghostsUsed);
  const prev = progression.dailyCompletions[dateKey];

  const bestRank = prev && !isRankStrictlyBetter(rank, prev.rank) ? prev.rank : rank;
  const bestTime = prev ? Math.min(prev.timeTicks, timeTicks) : timeTicks;
  const bestGhosts = prev ? Math.min(prev.ghostsUsed, ghostsUsed) : ghostsUsed;

  const updated: ProgressionData = {
    ...progression,
    dailyCompletions: {
      ...progression.dailyCompletions,
      [dateKey]: {
        dateKey,
        rank: bestRank,
        timeTicks: bestTime,
        ghostsUsed: bestGhosts,
      },
    },
  };

  saveProgression(updated);
  return { updated, rank };
}
