import type {
  CloudSaveStatus,
  GameSettings,
  LeaderboardEntry,
  LocalPlayerCredentials,
  PlayerProfileSummary,
  ProgressionData,
} from '../types/game';
import type {
  SyncDailyVictoryInput,
  SyncLevelVictoryInput,
  SyncProgressInput,
} from '../server/playerService';
import { isRankStrictlyBetter } from './RankingSystem';
import {
  loadPendingSyncQueue,
  savePendingSyncQueue,
  savePlayerCredentials,
  saveProgression,
  saveSettings,
  type QueuedSyncState,
} from '../utils/storage';

function buildAuthHeader(creds: LocalPlayerCredentials): string {
  return `Bearer ${creds.playerId}:${creds.recoveryToken}`;
}

export type StartUsernameResponse =
  | {
      status: 'CREATED';
      credentials: LocalPlayerCredentials;
      profile: PlayerProfileSummary;
    }
  | {
      status: 'EXISTS';
      username: string;
      message: string;
    }
  | {
      status: 'INVALID';
      error: string;
    };

export async function apiStartUsername(username: string): Promise<StartUsernameResponse> {
  const res = await fetch('/api/identity/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  const data = await res.json();
  if (res.status === 201 && data.status === 'CREATED') {
    savePlayerCredentials(data.credentials);
    return data;
  }
  if (res.status === 409 && data.status === 'EXISTS') {
    return data;
  }
  return {
    status: 'INVALID',
    error: data?.error || 'Could not validate username.',
  };
}

export async function apiRestoreProfile(params: {
  playerId?: string;
  username?: string;
  recoveryToken: string;
}): Promise<{ ok: true; credentials: LocalPlayerCredentials; profile: PlayerProfileSummary } | { ok: false; error: string }> {
  const res = await fetch('/api/identity/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (res.ok && data.ok) {
    savePlayerCredentials(data.credentials);
    return data;
  }
  return {
    ok: false,
    error: data?.error || 'Could not restore profile with that recovery key.',
  };
}

export async function apiFetchProfile(
  creds: LocalPlayerCredentials
): Promise<{ ok: true; profile: PlayerProfileSummary } | { ok: false; unauthorized: boolean; error: string }> {
  try {
    const res = await fetch('/api/profile/me', {
      headers: { Authorization: buildAuthHeader(creds) },
    });
    if (res.status === 401 || res.status === 404) {
      return { ok: false, unauthorized: true, error: 'Stored credential is no longer valid.' };
    }
    if (!res.ok) {
      return { ok: false, unauthorized: false, error: 'Server temporarily unavailable.' };
    }
    const data = await res.json();
    return { ok: true, profile: data.profile };
  } catch {
    return { ok: false, unauthorized: false, error: 'Offline or network error.' };
  }
}

export async function apiRotateRecoveryKey(
  creds: LocalPlayerCredentials
): Promise<{ ok: true; credentials: LocalPlayerCredentials } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/identity/rotate-recovery', {
      method: 'POST',
      headers: { Authorization: buildAuthHeader(creds) },
    });
    const data = await res.json();
    if (!res.ok || !data.recoveryToken) {
      return { ok: false, error: data?.error || 'Failed to rotate recovery key.' };
    }
    const nextCreds: LocalPlayerCredentials = {
      ...creds,
      recoveryToken: data.recoveryToken,
    };
    savePlayerCredentials(nextCreds);
    return { ok: true, credentials: nextCreds };
  } catch {
    return { ok: false, error: 'Network error while rotating recovery key.' };
  }
}

export async function apiResetCloudProgress(
  creds: LocalPlayerCredentials
): Promise<{ ok: true; profile: PlayerProfileSummary } | { ok: false; error: string }> {
  try {
    const res = await fetch('/api/progress/reset', {
      method: 'POST',
      headers: { Authorization: buildAuthHeader(creds) },
    });
    const data = await res.json();
    if (!res.ok || !data.profile) {
      return { ok: false, error: data?.error || 'Failed to reset cloud progress.' };
    }
    savePendingSyncQueue(null);
    return { ok: true, profile: data.profile };
  } catch {
    return { ok: false, error: 'Network error while resetting progress.' };
  }
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  totalTopPlayers: number;
  totalRegisteredPlayers: number;
  page: number;
  pageSize: number;
  currentPlayerEntry: LeaderboardEntry | null;
}

export async function apiFetchLeaderboard(options: {
  search?: string;
  page?: number;
  pageSize?: number;
  playerId?: string | null;
}): Promise<LeaderboardResponse> {
  const params = new URLSearchParams();
  if (options.search) params.set('search', options.search);
  if (options.page) params.set('page', String(options.page));
  if (options.pageSize) params.set('pageSize', String(options.pageSize));
  if (options.playerId) params.set('playerId', options.playerId);

  const res = await fetch(`/api/leaderboard?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Failed to load global leaderboard.');
  }
  return res.json();
}

export function mergeProgressionWithCloud(
  local: ProgressionData,
  cloud: ProgressionData
): ProgressionData {
  const mergedCompleted: ProgressionData['completedLevels'] = {
    ...(cloud.completedLevels || {}),
  };

  for (const [k, v] of Object.entries(local.completedLevels || {})) {
    const id = Number(k);
    if (!Number.isInteger(id) || !v) continue;
    const prev = mergedCompleted[id];
    if (!prev) {
      mergedCompleted[id] = v;
    } else {
      mergedCompleted[id] = {
        bestRank: isRankStrictlyBetter(v.bestRank, prev.bestRank) ? v.bestRank : prev.bestRank,
        bestTimeTicks: Math.min(v.bestTimeTicks, prev.bestTimeTicks),
        bestGhostsUsed: Math.min(v.bestGhostsUsed, prev.bestGhostsUsed),
        bestRunsTaken: Math.min(v.bestRunsTaken, prev.bestRunsTaken),
        noFailCleared: Boolean(v.noFailCleared) || Boolean(prev.noFailCleared),
        completedAt: prev.completedAt || v.completedAt,
      };
    }
  }

  const mergedDaily: ProgressionData['dailyCompletions'] = {
    ...(cloud.dailyCompletions || {}),
  };
  for (const [k, v] of Object.entries(local.dailyCompletions || {})) {
    const prev = mergedDaily[k];
    if (!prev) {
      mergedDaily[k] = v;
    } else {
      mergedDaily[k] = {
        dateKey: k,
        rank: isRankStrictlyBetter(v.rank, prev.rank) ? v.rank : prev.rank,
        timeTicks: Math.min(v.timeTicks, prev.timeTicks),
        ghostsUsed: Math.min(v.ghostsUsed, prev.ghostsUsed),
      };
    }
  }

  return {
    unlockedLevel: Math.max(cloud.unlockedLevel || 1, local.unlockedLevel || 1),
    completedLevels: mergedCompleted,
    dailyCompletions: mergedDaily,
    lastPlayedLevel: cloud.lastPlayedLevel || local.lastPlayedLevel || 1,
    currentWorld: cloud.currentWorld || local.currentWorld || 1,
    currentLevel: cloud.currentLevel || local.currentLevel || 1,
    saveVersion: Math.max(cloud.saveVersion ?? 1, local.saveVersion ?? 1),
  };
}

export class CloudSaveManager {
  private creds: LocalPlayerCredentials | null = null;
  private queue: QueuedSyncState | null = null;
  private latestSettings: GameSettings | null = null;
  private latestLevelId = 1;
  private latestSaveVersion = 1;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryCount = 0;
  private inFlight = false;
  private needsResync = false;
  private status: CloudSaveStatus = 'IDLE';

  private onStatusChange: (status: CloudSaveStatus) => void;
  private onProfileSynced: (profile: PlayerProfileSummary) => void;

  constructor(
    onStatusChange: (status: CloudSaveStatus) => void,
    onProfileSynced: (profile: PlayerProfileSummary) => void
  ) {
    this.onStatusChange = onStatusChange;
    this.onProfileSynced = onProfileSynced;
  }

  setCredentials(creds: LocalPlayerCredentials | null, initialVersion = 1, currentLevel = 1): void {
    this.creds = creds;
    this.latestSaveVersion = initialVersion;
    this.latestLevelId = currentLevel;
    this.retryCount = 0;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);

    if (creds) {
      this.queue = loadPendingSyncQueue(creds.playerId);
      if (this.queue) {
        this.scheduleSync(300);
      }
    } else {
      this.queue = null;
    }
  }

  private setStatus(next: CloudSaveStatus): void {
    this.status = next;
    this.onStatusChange(next);
  }

  private ensureQueue(): QueuedSyncState | null {
    if (!this.creds) return null;
    if (!this.queue || this.queue.playerId !== this.creds.playerId) {
      this.queue = {
        playerId: this.creds.playerId,
        pendingAttemptDelta: 0,
        pendingSuccessDelta: 0,
        pendingFailedDelta: 0,
        pendingGhostsDelta: 0,
        pendingLevelVictories: [],
        pendingDailyVictories: [],
        reason: 'MENU_RETURN',
        updatedAt: new Date().toISOString(),
      };
    }
    return this.queue;
  }

  private persistQueue(): void {
    savePendingSyncQueue(this.queue);
  }

  queueLevelAttempt(levelId: number, settings: GameSettings): void {
    const q = this.ensureQueue();
    if (!q) return;
    this.latestLevelId = levelId;
    this.latestSettings = settings;
    q.pendingAttemptDelta += 1;
    q.reason = 'LEVEL_ENTER';
    q.updatedAt = new Date().toISOString();
    this.persistQueue();
    this.scheduleSync(900);
  }

  queueFailedRun(ghostsActive: number, settings: GameSettings): void {
    const q = this.ensureQueue();
    if (!q) return;
    this.latestSettings = settings;
    q.pendingFailedDelta += 1;
    q.pendingGhostsDelta += Math.max(0, ghostsActive);
    q.updatedAt = new Date().toISOString();
    this.persistQueue();
    this.scheduleSync(1200);
  }

  queueLevelVictory(
    victory: SyncLevelVictoryInput,
    settings: GameSettings,
    saveVersion: number
  ): void {
    const q = this.ensureQueue();
    if (!q) return;
    this.latestLevelId = victory.levelId < 100 ? victory.levelId + 1 : 100;
    this.latestSettings = settings;
    this.latestSaveVersion = Math.max(this.latestSaveVersion, saveVersion);
    q.pendingSuccessDelta += 1;
    q.pendingGhostsDelta += Math.max(0, victory.ghostsUsed);
    q.pendingLevelVictories.push({
      ...victory,
      completedAt: victory.completedAt || new Date().toISOString(),
    });
    q.reason = 'LEVEL_COMPLETE';
    q.updatedAt = new Date().toISOString();
    this.persistQueue();
    void this.flushNow('LEVEL_COMPLETE');
  }

  queueDailyVictory(
    daily: SyncDailyVictoryInput,
    settings: GameSettings,
    saveVersion: number
  ): void {
    const q = this.ensureQueue();
    if (!q) return;
    this.latestSettings = settings;
    this.latestSaveVersion = Math.max(this.latestSaveVersion, saveVersion);
    q.pendingSuccessDelta += 1;
    q.pendingGhostsDelta += Math.max(0, daily.ghostsUsed);
    q.pendingDailyVictories.push(daily);
    q.reason = 'DAILY_COMPLETE';
    q.updatedAt = new Date().toISOString();
    this.persistQueue();
    void this.flushNow('DAILY_COMPLETE');
  }

  queueSettingsOrCheckpoint(
    levelId: number,
    settings: GameSettings,
    reason: QueuedSyncState['reason'],
    immediate = false
  ): void {
    const q = this.ensureQueue();
    if (!q) return;
    this.latestLevelId = levelId;
    this.latestSettings = settings;
    q.reason = reason;
    q.updatedAt = new Date().toISOString();
    this.persistQueue();
    if (immediate) {
      void this.flushNow(reason, reason === 'VISIBILITY_SAVE');
    } else {
      this.scheduleSync(800);
    }
  }

  scheduleSync(delayMs = 800): void {
    if (!this.creds) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.flushNow(this.queue?.reason || 'MENU_RETURN');
    }, delayMs);
  }

  async flushNow(
    reason: QueuedSyncState['reason'] = 'MENU_RETURN',
    keepalive = false
  ): Promise<void> {
    if (!this.creds) return;
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus('OFFLINE_QUEUED');
      return;
    }

    if (this.inFlight && !keepalive) {
      this.needsResync = true;
      return;
    }

    const q = this.ensureQueue();
    if (!q) return;

    const snapshot: QueuedSyncState = {
      ...q,
      pendingLevelVictories: [...q.pendingLevelVictories],
      pendingDailyVictories: [...q.pendingDailyVictories],
    };

    const body: SyncProgressInput = {
      clientSaveVersion: this.latestSaveVersion,
      currentLevel: this.latestLevelId,
      lastPlayedLevel: this.latestLevelId,
      settings: this.latestSettings || undefined,
      attemptDelta: snapshot.pendingAttemptDelta,
      successDelta: snapshot.pendingSuccessDelta,
      failedDelta: snapshot.pendingFailedDelta,
      ghostsDelta: snapshot.pendingGhostsDelta,
      levelVictories: snapshot.pendingLevelVictories,
      dailyVictories: snapshot.pendingDailyVictories,
      checkpointReason: reason,
    };

    this.inFlight = true;
    this.setStatus('SAVING');

    try {
      const res = await fetch('/api/save/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: buildAuthHeader(this.creds),
        },
        body: JSON.stringify(body),
        keepalive,
      });

      const data = await res.json().catch(() => null);

      if (res.status === 409 && data?.profile) {
        // Conflict: reconcile latest server version without losing pending new victories
        const cloudProfile = data.profile as PlayerProfileSummary;
        this.latestSaveVersion = cloudProfile.progression.saveVersion ?? this.latestSaveVersion + 1;
        saveProgression(cloudProfile.progression);
        saveSettings(cloudProfile.settings);
        this.onProfileSynced(cloudProfile);
        this.clearConsumedFromQueue(snapshot);
        this.setStatus('SAVED');
        return;
      }

      if (!res.ok || !data?.profile) {
        throw new Error(data?.error || `Sync HTTP ${res.status}`);
      }

      const syncedProfile = data.profile as PlayerProfileSummary;
      this.latestSaveVersion = syncedProfile.progression.saveVersion ?? this.latestSaveVersion;
      saveProgression(syncedProfile.progression);
      saveSettings(syncedProfile.settings);
      this.clearConsumedFromQueue(snapshot);
      this.retryCount = 0;
      this.onProfileSynced(syncedProfile);
      this.setStatus('SAVED');
    } catch {
      this.setStatus(
        typeof navigator !== 'undefined' && navigator.onLine === false
          ? 'OFFLINE_QUEUED'
          : 'ERROR_RETRYING'
      );
      this.scheduleRetry();
    } finally {
      this.inFlight = false;
      if (this.needsResync) {
        this.needsResync = false;
        this.scheduleSync(350);
      }
    }
  }

  private clearConsumedFromQueue(consumed: QueuedSyncState): void {
    if (!this.queue) return;
    this.queue.pendingAttemptDelta = Math.max(
      0,
      this.queue.pendingAttemptDelta - consumed.pendingAttemptDelta
    );
    this.queue.pendingSuccessDelta = Math.max(
      0,
      this.queue.pendingSuccessDelta - consumed.pendingSuccessDelta
    );
    this.queue.pendingFailedDelta = Math.max(
      0,
      this.queue.pendingFailedDelta - consumed.pendingFailedDelta
    );
    this.queue.pendingGhostsDelta = Math.max(
      0,
      this.queue.pendingGhostsDelta - consumed.pendingGhostsDelta
    );
    this.queue.pendingLevelVictories = this.queue.pendingLevelVictories.slice(
      consumed.pendingLevelVictories.length
    );
    this.queue.pendingDailyVictories = this.queue.pendingDailyVictories.slice(
      consumed.pendingDailyVictories.length
    );

    const isEmpty =
      this.queue.pendingAttemptDelta === 0 &&
      this.queue.pendingSuccessDelta === 0 &&
      this.queue.pendingFailedDelta === 0 &&
      this.queue.pendingGhostsDelta === 0 &&
      this.queue.pendingLevelVictories.length === 0 &&
      this.queue.pendingDailyVictories.length === 0;

    if (isEmpty) {
      savePendingSyncQueue(null);
    } else {
      this.persistQueue();
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    const delay = Math.min(15000, 2000 * Math.pow(2, this.retryCount));
    this.retryCount = Math.min(4, this.retryCount + 1);
    this.retryTimer = setTimeout(() => {
      void this.flushNow(this.queue?.reason || 'MENU_RETURN');
    }, delay);
  }

  getStatus(): CloudSaveStatus {
    return this.status;
  }

  destroy(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }
}
