import type { LevelData, ProgressionData, Rank } from '../types/game';
import { computeRank, isRankStrictlyBetter } from './RankingSystem';
import { saveProgression } from '../utils/storage';

export function isLevelUnlocked(
  levelId: number,
  progression: ProgressionData,
  sandboxUnlockAll: boolean
): boolean {
  if (sandboxUnlockAll) {
    return true;
  }
  return levelId <= progression.unlockedLevel;
}

export function recordLevelVictory(
  progression: ProgressionData,
  level: LevelData,
  ghostsUsed: number,
  timeTicks: number,
  runsTaken: number,
  failedRunsInAttempt = 0
): { updated: ProgressionData; rank: Rank; isNewBest: boolean; noFailCleared: boolean } {
  const rank = computeRank(level, ghostsUsed);
  const prev = progression.completedLevels[level.id];
  const noFailCleared = failedRunsInAttempt === 0 && runsTaken >= ghostsUsed + 1;

  let isNewBest = false;
  if (!prev) {
    isNewBest = true;
  } else if (isRankStrictlyBetter(rank, prev.bestRank)) {
    isNewBest = true;
  } else if (rank === prev.bestRank && timeTicks < prev.bestTimeTicks) {
    isNewBest = true;
  }

  const nextBestRank =
    prev && !isRankStrictlyBetter(rank, prev.bestRank) ? prev.bestRank : rank;
  const nextBestTime = prev ? Math.min(prev.bestTimeTicks, timeTicks) : timeTicks;
  const nextBestGhosts = prev ? Math.min(prev.bestGhostsUsed, ghostsUsed) : ghostsUsed;
  const nextBestRuns = prev ? Math.min(prev.bestRunsTaken, runsTaken) : runsTaken;
  const nextNoFail = Boolean(prev?.noFailCleared) || noFailCleared;

  const unlockedLevel =
    level.id >= 1 && level.id < 100
      ? Math.max(progression.unlockedLevel, level.id + 1)
      : progression.unlockedLevel;

  const nextTargetLevel = level.id < 100 ? level.id + 1 : 100;
  const updated: ProgressionData = {
    ...progression,
    unlockedLevel,
    lastPlayedLevel: nextTargetLevel,
    currentLevel: nextTargetLevel,
    currentWorld: Math.ceil(nextTargetLevel / 10),
    saveVersion: (progression.saveVersion ?? 0) + 1,
    completedLevels: {
      ...progression.completedLevels,
      [level.id]: {
        bestRank: nextBestRank,
        bestTimeTicks: nextBestTime,
        bestGhostsUsed: nextBestGhosts,
        bestRunsTaken: nextBestRuns,
        noFailCleared: nextNoFail,
        completedAt: new Date().toISOString(),
      },
    },
  };

  saveProgression(updated);
  return { updated, rank, isNewBest, noFailCleared };
}
