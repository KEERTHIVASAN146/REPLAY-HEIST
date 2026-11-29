import type {
  GameSettings,
  LocalPlayerCredentials,
  ProgressionData,
} from '../types/game';

const PROGRESSION_KEY = 'replay_heist_progression_v1';
const SETTINGS_KEY = 'replay_heist_settings_v1';
const CREDENTIALS_KEY = 'replay_heist_player_identity_v1';
const SYNC_QUEUE_KEY = 'replay_heist_pending_sync_v1';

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
  currentWorld: 1,
  currentLevel: 1,
  saveVersion: 1,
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

function safeRemove(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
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
  const currentLevel =
    typeof loaded.currentLevel === 'number' &&
    loaded.currentLevel >= 1 &&
    loaded.currentLevel <= 100
      ? Math.floor(loaded.currentLevel)
      : lastPlayedLevel;
  const currentWorld =
    typeof loaded.currentWorld === 'number' &&
    loaded.currentWorld >= 1 &&
    loaded.currentWorld <= 10
      ? Math.floor(loaded.currentWorld)
      : Math.ceil(currentLevel / 10);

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
    currentWorld,
    currentLevel,
    saveVersion: typeof loaded.saveVersion === 'number' ? loaded.saveVersion : 1,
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
    currentWorld: 1,
    currentLevel: 1,
    saveVersion: 1,
  };
  saveProgression(fresh);
  return fresh;
}

export function loadPlayerCredentials(): LocalPlayerCredentials | null {
  const loaded = safeReadJson<Partial<LocalPlayerCredentials> | null>(CREDENTIALS_KEY, null);
  if (
    loaded &&
    typeof loaded.playerId === 'string' &&
    loaded.playerId.length > 0 &&
    typeof loaded.username === 'string' &&
    loaded.username.length >= 3 &&
    typeof loaded.recoveryToken === 'string' &&
    loaded.recoveryToken.length >= 16
  ) {
    return {
      playerId: loaded.playerId,
      username: loaded.username,
      avatarSeed: typeof loaded.avatarSeed === 'string' ? loaded.avatarSeed : loaded.playerId,
      recoveryToken: loaded.recoveryToken,
    };
  }
  return null;
}

export function savePlayerCredentials(creds: LocalPlayerCredentials): void {
  safeWriteJson(CREDENTIALS_KEY, creds);
}

export function clearPlayerCredentials(): void {
  safeRemove(CREDENTIALS_KEY);
}

export interface QueuedSyncState {
  playerId: string;
  pendingAttemptDelta: number;
  pendingSuccessDelta: number;
  pendingFailedDelta: number;
  pendingGhostsDelta: number;
  pendingLevelVictories: Array<{
    levelId: number;
    ghostsUsed: number;
    timeTicks: number;
    runsTaken: number;
    failedRunsInAttempt: number;
    completedAt: string;
  }>;
  pendingDailyVictories: Array<{
    dateKey: string;
    ghostsUsed: number;
    timeTicks: number;
  }>;
  reason: 'LEVEL_ENTER' | 'LEVEL_COMPLETE' | 'DAILY_COMPLETE' | 'MENU_RETURN' | 'VISIBILITY_SAVE';
  updatedAt: string;
}

export function loadPendingSyncQueue(playerId: string): QueuedSyncState | null {
  const loaded = safeReadJson<QueuedSyncState | null>(SYNC_QUEUE_KEY, null);
  if (!loaded || loaded.playerId !== playerId) return null;
  return loaded;
}

export function savePendingSyncQueue(queue: QueuedSyncState | null): void {
  if (!queue) {
    safeRemove(SYNC_QUEUE_KEY);
    return;
  }
  safeWriteJson(SYNC_QUEUE_KEY, queue);
}
