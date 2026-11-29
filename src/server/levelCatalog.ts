import fs from 'node:fs';
import path from 'node:path';
import type { LevelData, Rank } from '../types/game.ts';

export interface ServerLevelBounds {
  id: number;
  maxGhosts: number;
  optimalGhosts: number;
  timeLimitTicks: number;
}

let cachedCatalog: Map<number, ServerLevelBounds> | null = null;

function loadCatalog(): Map<number, ServerLevelBounds> {
  if (cachedCatalog) {
    return cachedCatalog;
  }

  const map = new Map<number, ServerLevelBounds>();
  const baseDir = path.resolve(process.cwd(), 'src', 'data', 'levels');

  for (let id = 1; id <= 100; id++) {
    const worldNum = Math.ceil(id / 10);
    const worldFolder = `world-${String(worldNum).padStart(2, '0')}`;
    const levelFile = `level-${String(id).padStart(3, '0')}.json`;
    const filePath = path.join(baseDir, worldFolder, levelFile);
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as LevelData;
      map.set(id, {
        id: parsed.id,
        maxGhosts: parsed.maxGhosts,
        optimalGhosts: parsed.optimalGhosts,
        timeLimitTicks: parsed.timeLimitTicks,
      });
    } catch {
      // Fallback conservative bounds if file path differs in bundled environment
      map.set(id, {
        id,
        maxGhosts: 4,
        optimalGhosts: 2,
        timeLimitTicks: 3600,
      });
    }
  }

  cachedCatalog = map;
  return map;
}

export function getServerLevelBounds(levelId: number): ServerLevelBounds | null {
  if (!Number.isInteger(levelId) || levelId < 1 || levelId > 100) {
    return null;
  }
  return loadCatalog().get(levelId) ?? null;
}

export function computeServerRank(bounds: ServerLevelBounds, ghostsUsed: number): Rank {
  if (ghostsUsed <= bounds.optimalGhosts) {
    return 'S';
  }
  if (ghostsUsed <= Math.min(bounds.maxGhosts, bounds.optimalGhosts + 1)) {
    return 'A';
  }
  return 'B';
}
