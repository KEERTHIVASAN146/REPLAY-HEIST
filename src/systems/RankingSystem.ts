import type { LevelData, Rank } from '../types/game';

const RANK_ORDER: Record<Rank, number> = {
  S: 3,
  A: 2,
  B: 1,
};

export function computeRank(level: LevelData, ghostsUsed: number): Rank {
  if (ghostsUsed <= level.optimalGhosts) {
    return 'S';
  }
  if (ghostsUsed <= Math.min(level.maxGhosts, level.optimalGhosts + 1)) {
    return 'A';
  }
  return 'B';
}

export function isRankBetterOrEqual(candidate: Rank, existing: Rank): boolean {
  return RANK_ORDER[candidate] >= RANK_ORDER[existing];
}

export function isRankStrictlyBetter(candidate: Rank, existing: Rank): boolean {
  return RANK_ORDER[candidate] > RANK_ORDER[existing];
}
