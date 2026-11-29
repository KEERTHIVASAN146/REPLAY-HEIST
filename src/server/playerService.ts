import crypto from 'node:crypto';
import { and, asc, count, desc, eq, gt, ilike, lt, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  dailyChallenges,
  leaderboard,
  playerCredentials,
  playerProgress,
  playerStatistics,
  players,
  type StoredCheckpointMeta,
  type StoredGameSettings,
  type StoredLevelRecord,
} from '../db/schema.ts';
import { isRankStrictlyBetter } from '../systems/RankingSystem.ts';
import {
  computePlayerRank,
  computePlayerScoreSummary,
  validateUsername,
} from '../systems/ScoreAndRankSystem.ts';
import type {
  DailyCompletionRecord,
  GameSettings,
  LeaderboardEntry,
  LocalPlayerCredentials,
  PlayerProfileSummary,
  PlayerRankTitle,
  ProgressionData,
  Rank,
} from '../types/game.ts';
import {
  generateRecoveryToken,
  hashRecoveryToken,
  verifyRecoveryToken,
} from './auth.ts';
import { computeServerRank, getServerLevelBounds } from './levelCatalog.ts';

const DEFAULT_SETTINGS: StoredGameSettings = {
  masterVolume: 0.75,
  sfxVolume: 0.85,
  muted: false,
  sandboxUnlockAll: false,
};

function sanitizeSettings(input: Partial<GameSettings> | undefined, fallback: StoredGameSettings): StoredGameSettings {
  if (!input || typeof input !== 'object') return fallback;
  return {
    masterVolume:
      typeof input.masterVolume === 'number' && Number.isFinite(input.masterVolume)
        ? Math.min(1, Math.max(0, input.masterVolume))
        : fallback.masterVolume,
    sfxVolume:
      typeof input.sfxVolume === 'number' && Number.isFinite(input.sfxVolume)
        ? Math.min(1, Math.max(0, input.sfxVolume))
        : fallback.sfxVolume,
    muted: typeof input.muted === 'boolean' ? input.muted : fallback.muted,
    sandboxUnlockAll:
      typeof input.sandboxUnlockAll === 'boolean'
        ? input.sandboxUnlockAll
        : fallback.sandboxUnlockAll,
  };
}

function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

async function computeLeaderboardPosition(playerId: string): Promise<{
  position: number | null;
  totalPlayers: number;
}> {
  const [entryRows, totalRows] = await Promise.all([
    db.select().from(leaderboard).where(eq(leaderboard.playerId, playerId)).limit(1),
    db.select({ total: count() }).from(leaderboard),
  ]);

  const totalPlayers = Number(totalRows[0]?.total ?? 0);
  const entry = entryRows[0];
  if (!entry) {
    return { position: null, totalPlayers };
  }

  const aheadRows = await db
    .select({ ahead: count() })
    .from(leaderboard)
    .where(
      or(
        gt(leaderboard.totalScore, entry.totalScore),
        and(
          eq(leaderboard.totalScore, entry.totalScore),
          gt(leaderboard.sRanksCount, entry.sRanksCount)
        ),
        and(
          eq(leaderboard.totalScore, entry.totalScore),
          eq(leaderboard.sRanksCount, entry.sRanksCount),
          gt(leaderboard.completedLevelsCount, entry.completedLevelsCount)
        ),
        and(
          eq(leaderboard.totalScore, entry.totalScore),
          eq(leaderboard.sRanksCount, entry.sRanksCount),
          eq(leaderboard.completedLevelsCount, entry.completedLevelsCount),
          lt(leaderboard.totalBestTimeTicks, entry.totalBestTimeTicks)
        ),
        and(
          eq(leaderboard.totalScore, entry.totalScore),
          eq(leaderboard.sRanksCount, entry.sRanksCount),
          eq(leaderboard.completedLevelsCount, entry.completedLevelsCount),
          eq(leaderboard.totalBestTimeTicks, entry.totalBestTimeTicks),
          lt(leaderboard.playerId, entry.playerId)
        )
      )
    );

  const ahead = Number(aheadRows[0]?.ahead ?? 0);
  return { position: ahead + 1, totalPlayers };
}

async function assemblePlayerProfile(playerId: string): Promise<PlayerProfileSummary | null> {
  const [playerRows, progressRows, statsRows, dailyRows, lbPos] = await Promise.all([
    db.select().from(players).where(eq(players.id, playerId)).limit(1),
    db.select().from(playerProgress).where(eq(playerProgress.playerId, playerId)).limit(1),
    db.select().from(playerStatistics).where(eq(playerStatistics.playerId, playerId)).limit(1),
    db.select().from(dailyChallenges).where(eq(dailyChallenges.playerId, playerId)),
    computeLeaderboardPosition(playerId),
  ]);

  const player = playerRows[0];
  const progress = progressRows[0];
  const stats = statsRows[0];
  if (!player || !progress || !stats) {
    return null;
  }

  const completedLevels: ProgressionData['completedLevels'] = {};
  for (const [k, v] of Object.entries(progress.completedLevels || {})) {
    const id = Number(k);
    if (Number.isInteger(id) && id >= 1 && id <= 100 && v) {
      completedLevels[id] = v;
    }
  }

  const dailyCompletions: Record<string, DailyCompletionRecord> = {};
  for (const d of dailyRows) {
    const rank: Rank = d.bestRank === 'S' || d.bestRank === 'A' ? d.bestRank : 'B';
    dailyCompletions[d.dateKey] = {
      dateKey: d.dateKey,
      rank,
      timeTicks: d.bestTimeTicks,
      ghostsUsed: d.bestGhostsUsed,
    };
  }

  const scoreSummary = computePlayerScoreSummary(completedLevels, dailyCompletions);

  return {
    playerId: player.id,
    username: player.username,
    avatarSeed: player.avatarSeed,
    playerRank: (player.playerRank as PlayerRankTitle) || 'Rookie Thief',
    createdAt: player.createdAt.toISOString(),
    lastPlayedAt: player.lastPlayedAt.toISOString(),
    currentWorld: progress.currentWorld,
    currentLevel: progress.currentLevel,
    leaderboardPosition: lbPos.position,
    totalPlayers: lbPos.totalPlayers,
    statistics: {
      totalLevelsCompleted: stats.totalLevelsCompleted,
      totalHeistsAttempted: stats.totalHeistsAttempted,
      totalSuccessfulHeists: stats.totalSuccessfulHeists,
      totalFailedRuns: stats.totalFailedRuns,
      totalGhostsUsed: stats.totalGhostsUsed,
      bestCompletionTimeTicks: stats.bestCompletionTimeTicks,
      totalBestTimeTicks: stats.totalBestTimeTicks,
      totalSRanks: stats.totalSRanks,
      totalARanks: stats.totalARanks,
      totalBRanks: stats.totalBRanks,
      totalNoFailClears: stats.totalNoFailClears,
      dailyChallengesCompleted: stats.dailyChallengesCompleted,
      totalScore: scoreSummary.totalScore,
    },
    progression: {
      unlockedLevel: progress.unlockedLevel,
      completedLevels,
      dailyCompletions,
      lastPlayedLevel: progress.lastPlayedLevel,
      currentWorld: progress.currentWorld,
      currentLevel: progress.currentLevel,
      saveVersion: progress.saveVersion,
    },
    settings: progress.settings,
  };
}

export type StartSessionResult =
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

export async function startPlayerWithUsername(rawUsername: string): Promise<StartSessionResult> {
  const validation = validateUsername(rawUsername);
  if (!validation.valid) {
    return { status: 'INVALID', error: validation.error || 'Invalid username.' };
  }

  try {
    const existing = await db
      .select({ id: players.id, username: players.username })
      .from(players)
      .where(eq(players.usernameNormalized, validation.usernameNormalized))
      .limit(1);

    if (existing[0]) {
      return {
        status: 'EXISTS',
        username: existing[0].username,
        message:
          'This callsign is already registered. Enter your Recovery Key to restore that profile, or choose a different username.',
      };
    }

    const playerId = crypto.randomUUID();
    const recoveryToken = generateRecoveryToken();
    const recoveryTokenHash = hashRecoveryToken(recoveryToken);
    const avatarSeed = crypto.randomBytes(8).toString('hex');

    await db.transaction(async (tx) => {
      await tx.insert(players).values({
        id: playerId,
        username: validation.username,
        usernameNormalized: validation.usernameNormalized,
        avatarSeed,
        playerRank: 'Rookie Thief',
      });

      await tx.insert(playerCredentials).values({
        playerId,
        recoveryTokenHash,
      });

      await tx.insert(playerProgress).values({
        playerId,
        unlockedLevel: 1,
        currentWorld: 1,
        currentLevel: 1,
        lastPlayedLevel: 1,
        completedLevels: {},
        settings: DEFAULT_SETTINGS,
        checkpointMeta: null,
        saveVersion: 1,
      });

      await tx.insert(playerStatistics).values({
        playerId,
      });

      await tx.insert(leaderboard).values({
        playerId,
        username: validation.username,
        usernameNormalized: validation.usernameNormalized,
        playerRank: 'Rookie Thief',
      });
    });

    const profile = await assemblePlayerProfile(playerId);
    if (!profile) {
      throw new Error('Failed to load newly created player profile.');
    }

    return {
      status: 'CREATED',
      credentials: {
        playerId,
        username: validation.username,
        avatarSeed,
        recoveryToken,
      },
      profile,
    };
  } catch (error: unknown) {
    // Handle race condition if two requests register same username simultaneously
    const pgErr = error as { code?: string };
    if (pgErr?.code === '23505') {
      return {
        status: 'EXISTS',
        username: validation.username,
        message:
          'This callsign is already registered. Enter your Recovery Key to restore that profile, or choose a different username.',
      };
    }
    console.error('Error creating player profile:', error);
    throw new Error('Failed to initialize player profile.', { cause: error });
  }
}

export async function restorePlayerSession(params: {
  playerId?: string;
  username?: string;
  recoveryToken: string;
}): Promise<{ ok: true; credentials: LocalPlayerCredentials; profile: PlayerProfileSummary } | { ok: false; error: string }> {
  const token = typeof params.recoveryToken === 'string' ? params.recoveryToken.trim() : '';
  if (!token || token.length < 16) {
    return { ok: false, error: 'Invalid recovery key format.' };
  }

  try {
    let targetPlayer:
      | { id: string; username: string; avatarSeed: string }
      | undefined;

    if (params.playerId && typeof params.playerId === 'string') {
      const rows = await db
        .select({
          id: players.id,
          username: players.username,
          avatarSeed: players.avatarSeed,
        })
        .from(players)
        .where(eq(players.id, params.playerId.trim()))
        .limit(1);
      targetPlayer = rows[0];
    } else if (params.username && typeof params.username === 'string') {
      const normalized = params.username.trim().toLowerCase();
      const rows = await db
        .select({
          id: players.id,
          username: players.username,
          avatarSeed: players.avatarSeed,
        })
        .from(players)
        .where(eq(players.usernameNormalized, normalized))
        .limit(1);
      targetPlayer = rows[0];
    }

    if (!targetPlayer) {
      return { ok: false, error: 'Profile not found for that username or player ID.' };
    }

    const credRows = await db
      .select({ recoveryTokenHash: playerCredentials.recoveryTokenHash })
      .from(playerCredentials)
      .where(eq(playerCredentials.playerId, targetPlayer.id))
      .limit(1);

    const cred = credRows[0];
    if (!cred || !verifyRecoveryToken(token, cred.recoveryTokenHash)) {
      return {
        ok: false,
        error: 'Recovery key does not match this profile.',
      };
    }

    await db
      .update(players)
      .set({ lastPlayedAt: new Date() })
      .where(eq(players.id, targetPlayer.id));

    const profile = await assemblePlayerProfile(targetPlayer.id);
    if (!profile) {
      return { ok: false, error: 'Profile data could not be loaded.' };
    }

    return {
      ok: true,
      credentials: {
        playerId: targetPlayer.id,
        username: targetPlayer.username,
        avatarSeed: targetPlayer.avatarSeed,
        recoveryToken: token,
      },
      profile,
    };
  } catch (error) {
    console.error('Error restoring player session:', error);
    throw new Error('Failed to restore player profile.', { cause: error });
  }
}

export async function rotatePlayerRecoveryToken(playerId: string): Promise<string> {
  try {
    const newToken = generateRecoveryToken();
    const newHash = hashRecoveryToken(newToken);
    await db
      .update(playerCredentials)
      .set({
        recoveryTokenHash: newHash,
        rotatedAt: new Date(),
      })
      .where(eq(playerCredentials.playerId, playerId));
    return newToken;
  } catch (error) {
    console.error('Error rotating recovery key:', error);
    throw new Error('Failed to rotate recovery key.', { cause: error });
  }
}

export async function fetchPlayerProfile(playerId: string): Promise<PlayerProfileSummary | null> {
  try {
    return await assemblePlayerProfile(playerId);
  } catch (error) {
    console.error('Error fetching player profile:', error);
    throw new Error('Failed to load player profile.', { cause: error });
  }
}

export interface SyncLevelVictoryInput {
  levelId: number;
  ghostsUsed: number;
  timeTicks: number;
  runsTaken: number;
  failedRunsInAttempt: number;
  completedAt?: string;
}

export interface SyncDailyVictoryInput {
  dateKey: string;
  ghostsUsed: number;
  timeTicks: number;
}

export interface SyncProgressInput {
  clientSaveVersion?: number;
  currentLevel?: number;
  lastPlayedLevel?: number;
  settings?: Partial<GameSettings>;
  attemptDelta?: number;
  successDelta?: number;
  failedDelta?: number;
  ghostsDelta?: number;
  levelVictories?: SyncLevelVictoryInput[];
  dailyVictories?: SyncDailyVictoryInput[];
  checkpointReason?: StoredCheckpointMeta['reason'];
}

export type SyncProgressOutcome =
  | { status: 'SAVED'; profile: PlayerProfileSummary }
  | { status: 'CONFLICT'; profile: PlayerProfileSummary }
  | { status: 'INVALID'; error: string };

export async function syncPlayerProgress(
  playerId: string,
  input: SyncProgressInput
): Promise<SyncProgressOutcome> {
  const levelVictories = Array.isArray(input.levelVictories) ? input.levelVictories : [];
  const dailyVictories = Array.isArray(input.dailyVictories) ? input.dailyVictories : [];

  // Validate level victories strictly against server-side level catalog
  const validatedLevels: Array<{
    levelId: number;
    rank: Rank;
    ghostsUsed: number;
    timeTicks: number;
    runsTaken: number;
    noFailCleared: boolean;
    completedAt: string;
  }> = [];

  for (const v of levelVictories) {
    if (!v || typeof v !== 'object') {
      return { status: 'INVALID', error: 'Malformed level completion entry.' };
    }
    const bounds = getServerLevelBounds(v.levelId);
    if (!bounds) {
      return { status: 'INVALID', error: `Invalid level ID: ${v.levelId}` };
    }
    if (
      !Number.isInteger(v.ghostsUsed) ||
      v.ghostsUsed < 0 ||
      v.ghostsUsed > bounds.maxGhosts
    ) {
      return { status: 'INVALID', error: 'Invalid ghost count for level completion.' };
    }
    if (
      !Number.isInteger(v.timeTicks) ||
      v.timeTicks < 1 ||
      v.timeTicks > bounds.timeLimitTicks
    ) {
      return { status: 'INVALID', error: 'Invalid completion time for level.' };
    }
    if (
      !Number.isInteger(v.runsTaken) ||
      v.runsTaken < v.ghostsUsed + 1 ||
      v.runsTaken > 999
    ) {
      return { status: 'INVALID', error: 'Invalid run count for level completion.' };
    }
    const failedInAttempt = Number.isInteger(v.failedRunsInAttempt)
      ? Math.max(0, v.failedRunsInAttempt)
      : 0;
    const rank = computeServerRank(bounds, v.ghostsUsed);
    const noFailCleared = failedInAttempt === 0 && v.runsTaken >= v.ghostsUsed + 1;
    validatedLevels.push({
      levelId: v.levelId,
      rank,
      ghostsUsed: v.ghostsUsed,
      timeTicks: v.timeTicks,
      runsTaken: v.runsTaken,
      noFailCleared,
      completedAt:
        typeof v.completedAt === 'string' && !Number.isNaN(Date.parse(v.completedAt))
          ? v.completedAt
          : new Date().toISOString(),
    });
  }

  // Validate daily challenge victories strictly
  const validatedDailies: Array<{
    dateKey: string;
    rank: Rank;
    ghostsUsed: number;
    timeTicks: number;
  }> = [];

  for (const d of dailyVictories) {
    if (
      !d ||
      typeof d.dateKey !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(d.dateKey) ||
      !Number.isInteger(d.ghostsUsed) ||
      d.ghostsUsed < 0 ||
      d.ghostsUsed > 3 ||
      !Number.isInteger(d.timeTicks) ||
      d.timeTicks < 1 ||
      d.timeTicks > 3600
    ) {
      return { status: 'INVALID', error: 'Invalid daily challenge completion payload.' };
    }
    const rank: Rank = d.ghostsUsed <= 2 ? 'S' : d.ghostsUsed <= 3 ? 'A' : 'B';
    validatedDailies.push({
      dateKey: d.dateKey,
      rank,
      ghostsUsed: d.ghostsUsed,
      timeTicks: d.timeTicks,
    });
  }

  const attemptDelta =
    Number.isInteger(input.attemptDelta) && (input.attemptDelta ?? 0) >= 0
      ? Math.min(50, input.attemptDelta ?? 0)
      : 0;
  const successDelta =
    Number.isInteger(input.successDelta) && (input.successDelta ?? 0) >= 0
      ? Math.min(50, input.successDelta ?? 0)
      : 0;
  const failedDelta =
    Number.isInteger(input.failedDelta) && (input.failedDelta ?? 0) >= 0
      ? Math.min(50, input.failedDelta ?? 0)
      : 0;
  const ghostsDelta =
    Number.isInteger(input.ghostsDelta) && (input.ghostsDelta ?? 0) >= 0
      ? Math.min(200, input.ghostsDelta ?? 0)
      : 0;

  try {
    let conflicted = false;

    await db.transaction(async (tx) => {
      const playerRows = await tx.select().from(players).where(eq(players.id, playerId)).limit(1);
      const progressRows = await tx
        .select()
        .from(playerProgress)
        .where(eq(playerProgress.playerId, playerId))
        .limit(1);
      const statsRows = await tx
        .select()
        .from(playerStatistics)
        .where(eq(playerStatistics.playerId, playerId))
        .limit(1);
      const existingDailies = await tx
        .select()
        .from(dailyChallenges)
        .where(eq(dailyChallenges.playerId, playerId));

      const player = playerRows[0];
      const progress = progressRows[0];
      const stats = statsRows[0];
      if (!player || !progress || !stats) {
        throw new Error('Player records missing.');
      }

      const clientVersion =
        typeof input.clientSaveVersion === 'number' && Number.isInteger(input.clientSaveVersion)
          ? input.clientSaveVersion
          : progress.saveVersion;

      const hasMutation =
        validatedLevels.length > 0 ||
        validatedDailies.length > 0 ||
        attemptDelta > 0 ||
        successDelta > 0 ||
        failedDelta > 0 ||
        ghostsDelta > 0;

      if (clientVersion < progress.saveVersion && !hasMutation) {
        conflicted = true;
        return;
      }

      const mergedCompleted: Record<string, StoredLevelRecord> = {
        ...(progress.completedLevels || {}),
      };

      let highestUnlocked = progress.unlockedLevel;

      for (const v of validatedLevels) {
        const key = String(v.levelId);
        const prev = mergedCompleted[key];
        const nextBestRank: Rank =
          prev && !isRankStrictlyBetter(v.rank, prev.bestRank) ? prev.bestRank : v.rank;
        const nextBestTime = prev ? Math.min(prev.bestTimeTicks, v.timeTicks) : v.timeTicks;
        const nextBestGhosts = prev ? Math.min(prev.bestGhostsUsed, v.ghostsUsed) : v.ghostsUsed;
        const nextBestRuns = prev ? Math.min(prev.bestRunsTaken, v.runsTaken) : v.runsTaken;
        const nextNoFail = Boolean(prev?.noFailCleared) || v.noFailCleared;

        mergedCompleted[key] = {
          bestRank: nextBestRank,
          bestTimeTicks: nextBestTime,
          bestGhostsUsed: nextBestGhosts,
          bestRunsTaken: nextBestRuns,
          noFailCleared: nextNoFail,
          completedAt: prev?.completedAt || v.completedAt,
        };

        if (v.levelId < 100) {
          highestUnlocked = Math.max(highestUnlocked, v.levelId + 1);
        }
      }

      const dailyMap: Record<string, DailyCompletionRecord> = {};
      for (const d of existingDailies) {
        const rank: Rank = d.bestRank === 'S' || d.bestRank === 'A' ? d.bestRank : 'B';
        dailyMap[d.dateKey] = {
          dateKey: d.dateKey,
          rank,
          timeTicks: d.bestTimeTicks,
          ghostsUsed: d.bestGhostsUsed,
        };
      }

      for (const dv of validatedDailies) {
        const prev = dailyMap[dv.dateKey];
        const bestRank: Rank =
          prev && !isRankStrictlyBetter(dv.rank, prev.rank) ? prev.rank : dv.rank;
        const bestTime = prev ? Math.min(prev.timeTicks, dv.timeTicks) : dv.timeTicks;
        const bestGhosts = prev ? Math.min(prev.ghostsUsed, dv.ghostsUsed) : dv.ghostsUsed;

        dailyMap[dv.dateKey] = {
          dateKey: dv.dateKey,
          rank: bestRank,
          timeTicks: bestTime,
          ghostsUsed: bestGhosts,
        };

        await tx
          .insert(dailyChallenges)
          .values({
            playerId,
            dateKey: dv.dateKey,
            bestRank,
            bestTimeTicks: bestTime,
            bestGhostsUsed: bestGhosts,
          })
          .onConflictDoUpdate({
            target: [dailyChallenges.playerId, dailyChallenges.dateKey],
            set: {
              bestRank,
              bestTimeTicks: bestTime,
              bestGhostsUsed: bestGhosts,
              completedAt: new Date(),
            },
          });
      }

      // Server-recomputed authoritative scores and rank
      const scoreSummary = computePlayerScoreSummary(mergedCompleted, dailyMap);
      const rankInfo = computePlayerRank({
        completedLevelsCount: scoreSummary.completedLevelsCount,
        sRanksCount: scoreSummary.sRanksCount,
        totalScore: scoreSummary.totalScore,
      });

      const nextCurrentLevel =
        Number.isInteger(input.currentLevel) &&
        (input.currentLevel ?? 0) >= 1 &&
        (input.currentLevel ?? 0) <= 100
          ? (input.currentLevel as number)
          : progress.currentLevel;

      const nextLastPlayedLevel =
        Number.isInteger(input.lastPlayedLevel) &&
        (input.lastPlayedLevel ?? 0) >= 1 &&
        (input.lastPlayedLevel ?? 0) <= 100
          ? (input.lastPlayedLevel as number)
          : progress.lastPlayedLevel;

      const nextCurrentWorld = Math.ceil(nextCurrentLevel / 10);
      const nextSettings = sanitizeSettings(input.settings, progress.settings);
      const nextSaveVersion = Math.max(progress.saveVersion, clientVersion) + 1;

      const nextCheckpoint: StoredCheckpointMeta | null = input.checkpointReason
        ? {
            levelId: nextCurrentLevel,
            world: nextCurrentWorld,
            savedAt: new Date().toISOString(),
            reason: input.checkpointReason,
          }
        : progress.checkpointMeta;

      const nextTotalSuccessful = stats.totalSuccessfulHeists + successDelta;

      await tx
        .update(players)
        .set({
          playerRank: rankInfo.rank,
          lastPlayedAt: new Date(),
        })
        .where(eq(players.id, playerId));

      await tx
        .update(playerProgress)
        .set({
          unlockedLevel: Math.min(100, highestUnlocked),
          currentWorld: nextCurrentWorld,
          currentLevel: nextCurrentLevel,
          lastPlayedLevel: nextLastPlayedLevel,
          completedLevels: mergedCompleted,
          settings: nextSettings,
          checkpointMeta: nextCheckpoint,
          saveVersion: nextSaveVersion,
          updatedAt: new Date(),
        })
        .where(eq(playerProgress.playerId, playerId));

      await tx
        .update(playerStatistics)
        .set({
          totalLevelsCompleted: scoreSummary.completedLevelsCount,
          totalHeistsAttempted: stats.totalHeistsAttempted + attemptDelta,
          totalSuccessfulHeists: nextTotalSuccessful,
          totalFailedRuns: stats.totalFailedRuns + failedDelta,
          totalGhostsUsed: stats.totalGhostsUsed + ghostsDelta,
          bestCompletionTimeTicks: scoreSummary.bestCompletionTimeTicks,
          totalBestTimeTicks: scoreSummary.totalBestTimeTicks,
          totalSRanks: scoreSummary.sRanksCount,
          totalARanks: scoreSummary.aRanksCount,
          totalBRanks: scoreSummary.bRanksCount,
          totalNoFailClears: scoreSummary.totalNoFailClears,
          dailyChallengesCompleted: scoreSummary.dailyChallengesCompleted,
          updatedAt: new Date(),
        })
        .where(eq(playerStatistics.playerId, playerId));

      await tx
        .update(leaderboard)
        .set({
          playerRank: rankInfo.rank,
          completedLevelsCount: scoreSummary.completedLevelsCount,
          sRanksCount: scoreSummary.sRanksCount,
          totalScore: scoreSummary.totalScore,
          successfulHeists: nextTotalSuccessful,
          totalBestTimeTicks: scoreSummary.totalBestTimeTicks,
          dailyChallengesCount: scoreSummary.dailyChallengesCompleted,
          updatedAt: new Date(),
        })
        .where(eq(leaderboard.playerId, playerId));
    });

    const profile = await assemblePlayerProfile(playerId);
    if (!profile) {
      throw new Error('Failed to load updated player profile.');
    }

    if (conflicted) {
      return { status: 'CONFLICT', profile };
    }

    return { status: 'SAVED', profile };
  } catch (error) {
    console.error('Error syncing cloud save:', error);
    throw new Error('Cloud save synchronization failed.', { cause: error });
  }
}

export async function resetPlayerCloudProgress(playerId: string): Promise<PlayerProfileSummary> {
  try {
    await db.transaction(async (tx) => {
      await tx.delete(dailyChallenges).where(eq(dailyChallenges.playerId, playerId));

      await tx
        .update(players)
        .set({
          playerRank: 'Rookie Thief',
          lastPlayedAt: new Date(),
        })
        .where(eq(players.id, playerId));

      await tx
        .update(playerProgress)
        .set({
          unlockedLevel: 1,
          currentWorld: 1,
          currentLevel: 1,
          lastPlayedLevel: 1,
          completedLevels: {},
          checkpointMeta: null,
          saveVersion: 1,
          updatedAt: new Date(),
        })
        .where(eq(playerProgress.playerId, playerId));

      await tx
        .update(playerStatistics)
        .set({
          totalLevelsCompleted: 0,
          totalHeistsAttempted: 0,
          totalSuccessfulHeists: 0,
          totalFailedRuns: 0,
          totalGhostsUsed: 0,
          bestCompletionTimeTicks: null,
          totalBestTimeTicks: 0,
          totalSRanks: 0,
          totalARanks: 0,
          totalBRanks: 0,
          totalNoFailClears: 0,
          dailyChallengesCompleted: 0,
          updatedAt: new Date(),
        })
        .where(eq(playerStatistics.playerId, playerId));

      await tx
        .update(leaderboard)
        .set({
          playerRank: 'Rookie Thief',
          completedLevelsCount: 0,
          sRanksCount: 0,
          totalScore: 0,
          successfulHeists: 0,
          totalBestTimeTicks: 0,
          dailyChallengesCount: 0,
          updatedAt: new Date(),
        })
        .where(eq(leaderboard.playerId, playerId));
    });

    const profile = await assemblePlayerProfile(playerId);
    if (!profile) {
      throw new Error('Failed to reload reset player profile.');
    }
    return profile;
  } catch (error) {
    console.error('Error resetting player progress:', error);
    throw new Error('Failed to reset player progression.', { cause: error });
  }
}

export async function fetchGlobalLeaderboard(options: {
  search?: string;
  page?: number;
  pageSize?: number;
  currentPlayerId?: string | null;
}): Promise<{
  entries: LeaderboardEntry[];
  totalTopPlayers: number;
  totalRegisteredPlayers: number;
  page: number;
  pageSize: number;
  currentPlayerEntry: LeaderboardEntry | null;
}> {
  const pageSize = Math.min(50, Math.max(5, options.pageSize || 25));
  const page = Math.max(1, options.page || 1);
  const searchTerm = typeof options.search === 'string' ? options.search.trim().toLowerCase() : '';

  try {
    const orderCols = [
      desc(leaderboard.totalScore),
      desc(leaderboard.sRanksCount),
      desc(leaderboard.completedLevelsCount),
      asc(leaderboard.totalBestTimeTicks),
      asc(leaderboard.playerId),
    ];

    const [top100Rows, totalCountRows] = await Promise.all([
      db
        .select({
          playerId: leaderboard.playerId,
          username: leaderboard.username,
          playerRank: leaderboard.playerRank,
          completedLevelsCount: leaderboard.completedLevelsCount,
          sRanksCount: leaderboard.sRanksCount,
          totalScore: leaderboard.totalScore,
          successfulHeists: leaderboard.successfulHeists,
          totalBestTimeTicks: leaderboard.totalBestTimeTicks,
          avatarSeed: players.avatarSeed,
        })
        .from(leaderboard)
        .innerJoin(players, eq(leaderboard.playerId, players.id))
        .orderBy(...orderCols)
        .limit(100),
      db.select({ total: count() }).from(leaderboard),
    ]);

    const totalRegisteredPlayers = Number(totalCountRows[0]?.total ?? 0);

    const rankedTop100: LeaderboardEntry[] = top100Rows.map((row, idx) => ({
      rank: idx + 1,
      playerId: row.playerId,
      username: row.username,
      avatarSeed: row.avatarSeed,
      playerRank: (row.playerRank as PlayerRankTitle) || 'Rookie Thief',
      completedLevelsCount: row.completedLevelsCount,
      sRanksCount: row.sRanksCount,
      totalScore: row.totalScore,
      successfulHeists: row.successfulHeists,
      totalBestTimeTicks: row.totalBestTimeTicks,
    }));

    let entries: LeaderboardEntry[];
    let totalMatched: number;

    if (searchTerm.length > 0) {
      const escaped = escapeLikePattern(searchTerm);
      const searchRows = await db
        .select({
          playerId: leaderboard.playerId,
          username: leaderboard.username,
          playerRank: leaderboard.playerRank,
          completedLevelsCount: leaderboard.completedLevelsCount,
          sRanksCount: leaderboard.sRanksCount,
          totalScore: leaderboard.totalScore,
          successfulHeists: leaderboard.successfulHeists,
          totalBestTimeTicks: leaderboard.totalBestTimeTicks,
          avatarSeed: players.avatarSeed,
        })
        .from(leaderboard)
        .innerJoin(players, eq(leaderboard.playerId, players.id))
        .where(ilike(leaderboard.usernameNormalized, `%${escaped}%`))
        .orderBy(...orderCols)
        .limit(100);

      totalMatched = searchRows.length;
      const offset = (page - 1) * pageSize;
      const slice = searchRows.slice(offset, offset + pageSize);

      entries = await Promise.all(
        slice.map(async (row) => {
          const topMatch = rankedTop100.find((r) => r.playerId === row.playerId);
          let globalRank = topMatch?.rank;
          if (!globalRank) {
            const pos = await computeLeaderboardPosition(row.playerId);
            globalRank = pos.position ?? 0;
          }
          return {
            rank: globalRank,
            playerId: row.playerId,
            username: row.username,
            avatarSeed: row.avatarSeed,
            playerRank: (row.playerRank as PlayerRankTitle) || 'Rookie Thief',
            completedLevelsCount: row.completedLevelsCount,
            sRanksCount: row.sRanksCount,
            totalScore: row.totalScore,
            successfulHeists: row.successfulHeists,
            totalBestTimeTicks: row.totalBestTimeTicks,
          };
        })
      );
    } else {
      totalMatched = rankedTop100.length;
      const offset = (page - 1) * pageSize;
      entries = rankedTop100.slice(offset, offset + pageSize);
    }

    let currentPlayerEntry: LeaderboardEntry | null = null;
    if (options.currentPlayerId) {
      const inTop = rankedTop100.find((r) => r.playerId === options.currentPlayerId);
      if (inTop) {
        currentPlayerEntry = inTop;
      } else {
        const [selfRow, pos] = await Promise.all([
          db
            .select({
              playerId: leaderboard.playerId,
              username: leaderboard.username,
              playerRank: leaderboard.playerRank,
              completedLevelsCount: leaderboard.completedLevelsCount,
              sRanksCount: leaderboard.sRanksCount,
              totalScore: leaderboard.totalScore,
              successfulHeists: leaderboard.successfulHeists,
              totalBestTimeTicks: leaderboard.totalBestTimeTicks,
              avatarSeed: players.avatarSeed,
            })
            .from(leaderboard)
            .innerJoin(players, eq(leaderboard.playerId, players.id))
            .where(eq(leaderboard.playerId, options.currentPlayerId))
            .limit(1),
          computeLeaderboardPosition(options.currentPlayerId),
        ]);
        const row = selfRow[0];
        if (row && pos.position !== null) {
          currentPlayerEntry = {
            rank: pos.position,
            playerId: row.playerId,
            username: row.username,
            avatarSeed: row.avatarSeed,
            playerRank: (row.playerRank as PlayerRankTitle) || 'Rookie Thief',
            completedLevelsCount: row.completedLevelsCount,
            sRanksCount: row.sRanksCount,
            totalScore: row.totalScore,
            successfulHeists: row.successfulHeists,
            totalBestTimeTicks: row.totalBestTimeTicks,
          };
        }
      }
    }

    return {
      entries,
      totalTopPlayers: totalMatched,
      totalRegisteredPlayers,
      page,
      pageSize,
      currentPlayerEntry,
    };
  } catch (error) {
    console.error('Error fetching leaderboard:', error);
    throw new Error('Failed to load global leaderboard.', { cause: error });
  }
}
