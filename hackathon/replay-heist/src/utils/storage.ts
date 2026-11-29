import type { GameSettings, ProgressionData } from '../types/game';

const PROGRESSION_KEY = 'replay_heist_progression_v1';
const SETTINGS_KEY = 'replay_heist_settings_v1';

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.75,
  sfxVolume: 0.85,
  muted: false,
  sandboxUnlockAll: false,
};

export const DEFAULT_PROGRESSION: ProgressionData = {
  unlockedLevel: 1,
  completedLevels: {},
  dailyCompletions: {},
  lastPlayedLevel: 1,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as T;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota / private-browsing write errors gracefully
  }
}

export function loadSettings(): GameSettings {
  const loaded = safeReadJson<Partial<GameSettings>>(SETTINGS_KEY, {});
  return {
    masterVolume:
      typeof loaded.masterVolume === 'number' && loaded.masterVolume >= 0 && loaded.masterVolume <= 1
        ? loaded.masterVolume
        : DEFAULT_SETTINGS.masterVolume,
    sfxVolume:
      typeof loaded.sfxVolume === 'number' && loaded.sfxVolume >= 0 && loaded.sfxVolume <= 1
        ? loaded.sfxVolume
        : DEFAULT_SETTINGS.sfxVolume,
    muted: typeof loaded.muted === 'boolean' ? loaded.muted : DEFAULT_SETTINGS.muted,
    sandboxUnlockAll:
      typeof loaded.sandboxUnlockAll === 'boolean'
        ? loaded.sandboxUnlockAll
        : DEFAULT_SETTINGS.sandboxUnlockAll,
  };
}

export function saveSettings(settings: GameSettings): void {
  safeWriteJson(SETTINGS_KEY, settings);
}

export function loadProgression(): ProgressionData {
  const loaded = safeReadJson<Partial<ProgressionData>>(PROGRESSION_KEY, {});
  const unlockedLevel =
    typeof loaded.unlockedLevel === 'number' && loaded.unlockedLevel >= 1 && loaded.unlockedLevel <= 100
      ? Math.floor(loaded.unlockedLevel)
      : 1;
  const lastPlayedLevel =
    typeof loaded.lastPlayedLevel === 'number' &&
    loaded.lastPlayedLevel >= 1 &&
    loaded.lastPlayedLevel <= 100
      ? Math.floor(loaded.lastPlayedLevel)
      : unlockedLevel;

  const completedLevels: ProgressionData['completedLevels'] = {};
  if (loaded.completedLevels && typeof loaded.completedLevels === 'object') {
    for (const [k, v] of Object.entries(loaded.completedLevels)) {
      const id = Number(k);
      if (
        Number.isInteger(id) &&
        id >= 1 &&
        id <= 100 &&
        v &&
        typeof v === 'object' &&
        (v.bestRank === 'S' || v.bestRank === 'A' || v.bestRank === 'B') &&
        typeof v.bestTimeTicks === 'number'
      ) {
        completedLevels[id] = v;
      }
    }
  }

  const dailyCompletions: ProgressionData['dailyCompletions'] = {};
  if (loaded.dailyCompletions && typeof loaded.dailyCompletions === 'object') {
    for (const [k, v] of Object.entries(loaded.dailyCompletions)) {
      if (
        typeof k === 'string' &&
        v &&
        typeof v === 'object' &&
        (v.rank === 'S' || v.rank === 'A' || v.rank === 'B') &&
        typeof v.timeTicks === 'number'
      ) {
        dailyCompletions[k] = v;
      }
    }
  }

  return {
    unlockedLevel,
    completedLevels,
    dailyCompletions,
    lastPlayedLevel,
  };
}

export function saveProgression(data: ProgressionData): void {
  safeWriteJson(PROGRESSION_KEY, data);
}

export function resetProgressionStorage(): ProgressionData {
  const fresh: ProgressionData = {
    unlockedLevel: 1,
    completedLevels: {},
    dailyCompletions: {},
    lastPlayedLevel: 1,
  };
  saveProgression(fresh);
  return fresh;
}
