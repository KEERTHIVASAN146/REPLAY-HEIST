import type {
  DailyCompletionRecord,
  LevelCompletionRecord,
  PlayerRankTitle,
  ProgressionData,
  Rank,
} from '../types/game';

export const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'null',
  'undefined',
  'guest',
  'moderator',
  'mod',
  'support',
  'staff',
  'official',
  'replayheist',
  'replay_heist',
  'domino',
  'server',
  'api',
  'bot',
  'anonymous',
  'unknown',
  'owner',
  'superuser',
  'operator',
  'security',
  'vault',
]);

export interface UsernameValidationResult {
  valid: boolean;
  username: string;
  usernameNormalized: string;
  error?: string;
}

export function validateUsername(raw: string): UsernameValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, username: '', usernameNormalized: '', error: 'Enter a username.' };
  }

  if (/\s/.test(raw)) {
    return {
      valid: false,
      username: raw,
      usernameNormalized: '',
      error: 'Username cannot contain spaces.',
    };
  }

  if (raw.length < 3 || raw.length > 16) {
    return {
      valid: false,
      username: raw,
      usernameNormalized: '',
      error: 'Username must be between 3 and 16 characters.',
    };
  }

  if (!/^[A-Za-z0-9_]+$/.test(raw)) {
    return {
      valid: false,
      username: raw,
      usernameNormalized: '',
      error: 'Use only letters, numbers, and underscores.',
    };
  }

  const normalized = raw.toLowerCase();
  if (RESERVED_USERNAMES.has(normalized)) {
    return {
      valid: false,
      username: raw,
      usernameNormalized: normalized,
      error: 'That username is reserved. Choose another callsign.',
    };
  }

  return {
    valid: true,
    username: raw,
    usernameNormalized: normalized,
  };
}

const RANK_BONUS: Record<Rank, number> = {
  S: 100,
  A: 60,
  B: 30,
};

export interface ComputedScoreSummary {
  totalScore: number;
  completedLevelsCount: number;
  sRanksCount: number;
  aRanksCount: number;
  bRanksCount: number;
  totalNoFailClears: number;
  bestCompletionTimeTicks: number | null;
  totalBestTimeTicks: number;
  dailyChallengesCompleted: number;
}

export function computePlayerScoreSummary(
  completedLevels: Record<string | number, LevelCompletionRecord>,
  dailyCompletions: Record<string, DailyCompletionRecord>
): ComputedScoreSummary {
  let totalScore = 0;
  let completedLevelsCount = 0;
  let sRanksCount = 0;
  let aRanksCount = 0;
  let bRanksCount = 0;
  let totalNoFailClears = 0;
  let bestCompletionTimeTicks: number | null = null;
  let totalBestTimeTicks = 0;

  const seenLevels = new Set<number>();
  for (const [key, rec] of Object.entries(completedLevels || {})) {
    const id = Number(key);
    if (!Number.isInteger(id) || id < 1 || id > 100 || seenLevels.has(id) || !rec) {
      continue;
    }
    seenLevels.add(id);
    completedLevelsCount++;

    // Base completion reward: 100 points per unique completed level
    totalScore += 100;

    // Rank bonus: S = +100, A = +60, B = +30
    if (rec.bestRank === 'S') {
      sRanksCount++;
      totalScore += RANK_BONUS.S;
    } else if (rec.bestRank === 'A') {
      aRanksCount++;
      totalScore += RANK_BONUS.A;
    } else {
      bRanksCount++;
      totalScore += RANK_BONUS.B;
    }

    // No-failed-run bonus: +25 points per level cleared cleanly
    if (rec.noFailCleared) {
      totalNoFailClears++;
      totalScore += 25;
    }

    if (typeof rec.bestTimeTicks === 'number' && rec.bestTimeTicks > 0) {
      totalBestTimeTicks += rec.bestTimeTicks;
      if (bestCompletionTimeTicks === null || rec.bestTimeTicks < bestCompletionTimeTicks) {
        bestCompletionTimeTicks = rec.bestTimeTicks;
      }
    }
  }

  const seenDates = new Set<string>();
  for (const [dateKey, daily] of Object.entries(dailyCompletions || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || seenDates.has(dateKey) || !daily) {
      continue;
    }
    seenDates.add(dateKey);
    totalScore += 50;
  }

  return {
    totalScore,
    completedLevelsCount,
    sRanksCount,
    aRanksCount,
    bRanksCount,
    totalNoFailClears,
    bestCompletionTimeTicks,
    totalBestTimeTicks,
    dailyChallengesCompleted: seenDates.size,
  };
}

export interface PlayerRankProgress {
  rank: PlayerRankTitle;
  tierIndex: number;
  nextRank: PlayerRankTitle | null;
  requirementHint: string;
}

export function computePlayerRank(summary: {
  completedLevelsCount: number;
  sRanksCount: number;
  totalScore: number;
}): PlayerRankProgress {
  const { completedLevelsCount, sRanksCount, totalScore } = summary;

  if ((completedLevelsCount >= 100 && sRanksCount >= 75) || totalScore >= 20000) {
    return {
      rank: 'Legendary Phantom',
      tierIndex: 6,
      nextRank: null,
      requirementHint: 'Maximum tactical mastery achieved.',
    };
  }
  if (completedLevelsCount >= 85 || (completedLevelsCount >= 70 && sRanksCount >= 55)) {
    return {
      rank: 'Domino Architect',
      tierIndex: 5,
      nextRank: 'Legendary Phantom',
      requirementHint: 'Complete all 100 levels with 75+ S-Ranks (or 20,000 pts).',
    };
  }
  if (completedLevelsCount >= 60 || sRanksCount >= 40) {
    return {
      rank: 'Master Heister',
      tierIndex: 4,
      nextRank: 'Domino Architect',
      requirementHint: 'Clear 85 levels (or 70 levels + 55 S-Ranks).',
    };
  }
  if (completedLevelsCount >= 35 || sRanksCount >= 20) {
    return {
      rank: 'Vault Specialist',
      tierIndex: 3,
      nextRank: 'Master Heister',
      requirementHint: 'Clear 60 levels (or earn 40 S-Ranks).',
    };
  }
  if (completedLevelsCount >= 15 || sRanksCount >= 8) {
    return {
      rank: 'Ghost Coordinator',
      tierIndex: 2,
      nextRank: 'Vault Specialist',
      requirementHint: 'Clear 35 levels (or earn 20 S-Ranks).',
    };
  }
  if (completedLevelsCount >= 5 || totalScore >= 700) {
    return {
      rank: 'Shadow Operative',
      tierIndex: 1,
      nextRank: 'Ghost Coordinator',
      requirementHint: 'Clear 15 levels (or earn 8 S-Ranks).',
    };
  }
  return {
    rank: 'Rookie Thief',
    tierIndex: 0,
    nextRank: 'Shadow Operative',
    requirementHint: 'Clear 5 levels (or reach 700 pts).',
  };
}

export interface ContinueTarget {
  levelId: number;
  world: number;
  allCompleted: boolean;
}

/**
 * Identifies the most recent unlocked and incomplete level for the Continue button.
 * Example: completing levels 1-15 unlocks 16 -> returns World 2, Level 16.
 * If all 100 levels are completed, returns allCompleted: true.
 */
export function getContinueTargetLevel(progression: ProgressionData): ContinueTarget {
  const completed = progression.completedLevels || {};
  let completedTotal = 0;
  for (let id = 1; id <= 100; id++) {
    if (completed[id]) completedTotal++;
  }
  if (completedTotal >= 100) {
    return { levelId: 100, world: 10, allCompleted: true };
  }

  const maxUnlocked = Math.min(100, Math.max(1, progression.unlockedLevel || 1));

  // Prefer the unlocked frontier level if it hasn't been cleared yet
  if (!completed[maxUnlocked]) {
    return {
      levelId: maxUnlocked,
      world: Math.ceil(maxUnlocked / 10),
      allCompleted: false,
    };
  }

  // Otherwise check if there is an unlocked next level or any incomplete unlocked level
  if (maxUnlocked < 100 && !completed[maxUnlocked + 1]) {
    const nextId = maxUnlocked + 1;
    return {
      levelId: nextId,
      world: Math.ceil(nextId / 10),
      allCompleted: false,
    };
  }

  for (let id = maxUnlocked; id >= 1; id--) {
    if (!completed[id]) {
      return {
        levelId: id,
        world: Math.ceil(id / 10),
        allCompleted: false,
      };
    }
  }

  for (let id = 1; id <= 100; id++) {
    if (!completed[id]) {
      return {
        levelId: id,
        world: Math.ceil(id / 10),
        allCompleted: false,
      };
    }
  }

  return { levelId: 100, world: 10, allCompleted: true };
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressText: string;
}

export function computeAchievements(stats: {
  completedLevelsCount: number;
  sRanksCount: number;
  totalNoFailClears: number;
  dailyChallengesCompleted: number;
  totalGhostsUsed: number;
  totalSuccessfulHeists: number;
}): AchievementItem[] {
  return [
    {
      id: 'first_breach',
      title: 'First Breach',
      description: 'Complete your first vault sector.',
      unlocked: stats.completedLevelsCount >= 1,
      progressText: `${Math.min(1, stats.completedLevelsCount)}/1`,
    },
    {
      id: 'ghost_crew',
      title: 'Temporal Crew',
      description: 'Deploy at least 10 ghost timelines across heists.',
      unlocked: stats.totalGhostsUsed >= 10,
      progressText: `${Math.min(10, stats.totalGhostsUsed)}/10`,
    },
    {
      id: 'clean_sweep',
      title: 'Zero Trace',
      description: 'Clear 5 vaults with zero failed runs.',
      unlocked: stats.totalNoFailClears >= 5,
      progressText: `${Math.min(5, stats.totalNoFailClears)}/5`,
    },
    {
      id: 's_rank_tactician',
      title: 'Optimal Execution',
      description: 'Earn 10 S-Ranks across the campaign.',
      unlocked: stats.sRanksCount >= 10,
      progressText: `${Math.min(10, stats.sRanksCount)}/10`,
    },
    {
      id: 'daily_operative',
      title: 'Daily Specialist',
      description: 'Complete at least 1 Daily Seeded Heist.',
      unlocked: stats.dailyChallengesCompleted >= 1,
      progressText: `${Math.min(1, stats.dailyChallengesCompleted)}/1`,
    },
    {
      id: 'half_campaign',
      title: 'Mid-Vault Clearance',
      description: 'Complete 50 campaign levels.',
      unlocked: stats.completedLevelsCount >= 50,
      progressText: `${Math.min(50, stats.completedLevelsCount)}/50`,
    },
    {
      id: 'centurion',
      title: 'Vault Centurion',
      description: 'Complete all 100 campaign levels.',
      unlocked: stats.completedLevelsCount >= 100,
      progressText: `${Math.min(100, stats.completedLevelsCount)}/100`,
    },
    {
      id: 'phantom_master',
      title: 'Legendary Phantom',
      description: 'Complete all 100 levels with 75+ S-Ranks.',
      unlocked: stats.completedLevelsCount >= 100 && stats.sRanksCount >= 75,
      progressText: `${Math.min(75, stats.sRanksCount)}/75 S`,
    },
  ];
}
