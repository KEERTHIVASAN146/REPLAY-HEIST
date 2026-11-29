import type { LevelData } from '../types/game';
import { validateLevel } from './LevelValidator';

const levelModules = import.meta.glob<{ default: LevelData } | LevelData>(
  '../data/levels/world-*/*.json',
  { eager: true }
);

let cachedLevels: LevelData[] | null = null;
let cachedMap: Map<number, LevelData> | null = null;

function initLevels(): void {
  if (cachedLevels && cachedMap) {
    return;
  }

  const levels: LevelData[] = [];
  const map = new Map<number, LevelData>();

  for (const [filePath, mod] of Object.entries(levelModules)) {
    const raw = (mod as { default?: LevelData }).default ?? (mod as LevelData);
    const validation = validateLevel(raw);
    if (!validation.valid) {
      throw new Error(
        `Invalid level JSON at ${filePath}: ${validation.errors.join(' | ')}`
      );
    }
    if (map.has(raw.id)) {
      throw new Error(`Duplicate level ID ${raw.id} detected at ${filePath}`);
    }
    map.set(raw.id, raw);
    levels.push(raw);
  }

  levels.sort((a, b) => a.id - b.id);

  if (levels.length !== 100) {
    throw new Error(`Expected 100 campaign levels, found ${levels.length}`);
  }

  cachedLevels = levels;
  cachedMap = map;
}

export function getAllLevels(): LevelData[] {
  initLevels();
  return cachedLevels!;
}

export function getLevelById(id: number): LevelData | null {
  initLevels();
  return cachedMap!.get(id) ?? null;
}

export function getLevelsForWorld(worldId: number): LevelData[] {
  return getAllLevels().filter((l) => l.world === worldId);
}
