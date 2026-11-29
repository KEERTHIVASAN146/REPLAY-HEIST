import { relations, sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface StoredLevelRecord {
  bestRank: 'S' | 'A' | 'B';
  bestTimeTicks: number;
  bestGhostsUsed: number;
  bestRunsTaken: number;
  noFailCleared?: boolean;
  completedAt: string;
}

export interface StoredGameSettings {
  masterVolume: number;
  sfxVolume: number;
  muted: boolean;
  sandboxUnlockAll: boolean;
}

export interface StoredCheckpointMeta {
  levelId: number;
  world: number;
  savedAt: string;
  reason: 'LEVEL_ENTER' | 'LEVEL_COMPLETE' | 'DAILY_COMPLETE' | 'MENU_RETURN' | 'VISIBILITY_SAVE';
}

export const players = pgTable(
  'players',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    usernameNormalized: text('username_normalized').notNull().unique(),
    avatarSeed: text('avatar_seed').notNull(),
    playerRank: text('player_rank').notNull().default('Rookie Thief'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    lastPlayedAt: timestamp('last_played_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('players_username_normalized_idx').on(table.usernameNormalized),
  ]
);

export const playerCredentials = pgTable('player_credentials', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  recoveryTokenHash: text('recovery_token_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  rotatedAt: timestamp('rotated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const playerProgress = pgTable('player_progress', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  unlockedLevel: integer('unlocked_level').notNull().default(1),
  currentWorld: integer('current_world').notNull().default(1),
  currentLevel: integer('current_level').notNull().default(1),
  lastPlayedLevel: integer('last_played_level').notNull().default(1),
  completedLevels: jsonb('completed_levels')
    .$type<Record<string, StoredLevelRecord>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  settings: jsonb('settings')
    .$type<StoredGameSettings>()
    .notNull()
    .default(
      sql`'{"masterVolume":0.75,"sfxVolume":0.85,"muted":false,"sandboxUnlockAll":false}'::jsonb`
    ),
  checkpointMeta: jsonb('checkpoint_meta').$type<StoredCheckpointMeta | null>(),
  saveVersion: integer('save_version').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const playerStatistics = pgTable('player_statistics', {
  playerId: text('player_id')
    .primaryKey()
    .references(() => players.id, { onDelete: 'cascade' }),
  totalLevelsCompleted: integer('total_levels_completed').notNull().default(0),
  totalHeistsAttempted: integer('total_heists_attempted').notNull().default(0),
  totalSuccessfulHeists: integer('total_successful_heists').notNull().default(0),
  totalFailedRuns: integer('total_failed_runs').notNull().default(0),
  totalGhostsUsed: integer('total_ghosts_used').notNull().default(0),
  bestCompletionTimeTicks: integer('best_completion_time_ticks'),
  totalBestTimeTicks: integer('total_best_time_ticks').notNull().default(0),
  totalSRanks: integer('total_s_ranks').notNull().default(0),
  totalARanks: integer('total_a_ranks').notNull().default(0),
  totalBRanks: integer('total_b_ranks').notNull().default(0),
  totalNoFailClears: integer('total_no_fail_clears').notNull().default(0),
  dailyChallengesCompleted: integer('daily_challenges_completed').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const leaderboard = pgTable(
  'leaderboard',
  {
    playerId: text('player_id')
      .primaryKey()
      .references(() => players.id, { onDelete: 'cascade' }),
    username: text('username').notNull(),
    usernameNormalized: text('username_normalized').notNull(),
    playerRank: text('player_rank').notNull().default('Rookie Thief'),
    completedLevelsCount: integer('completed_levels_count').notNull().default(0),
    sRanksCount: integer('s_ranks_count').notNull().default(0),
    totalScore: integer('total_score').notNull().default(0),
    successfulHeists: integer('successful_heists').notNull().default(0),
    totalBestTimeTicks: integer('total_best_time_ticks').notNull().default(0),
    dailyChallengesCount: integer('daily_challenges_count').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('leaderboard_ranking_idx').on(
      table.totalScore,
      table.sRanksCount,
      table.completedLevelsCount,
      table.totalBestTimeTicks
    ),
    index('leaderboard_username_norm_idx').on(table.usernameNormalized),
  ]
);

export const dailyChallenges = pgTable(
  'daily_challenges',
  {
    id: serial('id').primaryKey(),
    playerId: text('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'cascade' }),
    dateKey: text('date_key').notNull(),
    bestRank: text('best_rank').notNull(),
    bestTimeTicks: integer('best_time_ticks').notNull(),
    bestGhostsUsed: integer('best_ghosts_used').notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('daily_challenges_player_date_idx').on(table.playerId, table.dateKey),
  ]
);

export const playersRelations = relations(players, ({ one, many }) => ({
  credential: one(playerCredentials, {
    fields: [players.id],
    references: [playerCredentials.playerId],
  }),
  progress: one(playerProgress, {
    fields: [players.id],
    references: [playerProgress.playerId],
  }),
  statistics: one(playerStatistics, {
    fields: [players.id],
    references: [playerStatistics.playerId],
  }),
  leaderboardEntry: one(leaderboard, {
    fields: [players.id],
    references: [leaderboard.playerId],
  }),
  dailyChallenges: many(dailyChallenges),
}));

export const dailyChallengesRelations = relations(dailyChallenges, ({ one }) => ({
  player: one(players, {
    fields: [dailyChallenges.playerId],
    references: [players.id],
  }),
}));
