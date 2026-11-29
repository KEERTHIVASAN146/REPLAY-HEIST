import 'dotenv/config';
import assert from 'node:assert/strict';
import http from 'node:http';
import { inArray } from 'drizzle-orm';
import { createApp } from '../server.ts';
import { db } from '../src/db/index.ts';
import { playerCredentials, players } from '../src/db/schema.ts';
import {
  computePlayerRank,
  getContinueTargetLevel,
  validateUsername,
} from '../src/systems/ScoreAndRankSystem.ts';
import type { ProgressionData } from '../src/types/game.ts';

async function main() {
  // 1. Unit checks: username validation & continue target
  assert.equal(validateUsername('ab').valid, false, 'Too short username must fail');
  assert.equal(validateUsername('bad name').valid, false, 'Space in username must fail');
  assert.equal(validateUsername('bad!name').valid, false, 'Special chars must fail');
  assert.equal(validateUsername('Admin').valid, false, 'Reserved username must fail');
  assert.equal(validateUsername('Phantom_01').valid, true, 'Valid username should pass');

  const prog15: ProgressionData = {
    unlockedLevel: 16,
    lastPlayedLevel: 3,
    completedLevels: Object.fromEntries(
      Array.from({ length: 15 }, (_, i) => [
        i + 1,
        {
          bestRank: 'S' as const,
          bestTimeTicks: 300,
          bestGhostsUsed: 1,
          bestRunsTaken: 2,
          completedAt: new Date().toISOString(),
        },
      ])
    ),
    dailyCompletions: {},
  };
  const cont16 = getContinueTargetLevel(prog15);
  assert.equal(cont16.levelId, 16);
  assert.equal(cont16.world, 2);
  assert.equal(cont16.allCompleted, false);

  const prog100: ProgressionData = {
    unlockedLevel: 100,
    lastPlayedLevel: 100,
    completedLevels: Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [
        i + 1,
        {
          bestRank: 'S' as const,
          bestTimeTicks: 300,
          bestGhostsUsed: 1,
          bestRunsTaken: 2,
          completedAt: new Date().toISOString(),
        },
      ])
    ),
    dailyCompletions: {},
  };
  const cont100 = getContinueTargetLevel(prog100);
  assert.equal(cont100.allCompleted, true);

  assert.equal(
    computePlayerRank({ completedLevelsCount: 100, sRanksCount: 80, totalScore: 21000 }).rank,
    'Legendary Phantom'
  );

  // 2. Integration tests against live Express + Cloud SQL
  // Force production mode in createApp so Vite dev watcher isn't spawned during CLI test
  process.env.NODE_ENV = 'production';
  const app = await createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const createdIds: string[] = [];
  const suffix = String(Date.now()).slice(-5);
  const userA = `TestOpA_${suffix}`;
  const userB = `TestOpB_${suffix}`;

  try {
    // Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    // Reject reserved username on server
    const reservedRes = await fetch(`${baseUrl}/api/identity/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin' }),
    });
    assert.equal(reservedRes.status, 400);

    // Create operative A
    const createARes = await fetch(`${baseUrl}/api/identity/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: userA }),
    });
    assert.equal(createARes.status, 201);
    const dataA = await createARes.json();
    assert.equal(dataA.status, 'CREATED');
    assert.equal(dataA.credentials.username, userA);
    assert(typeof dataA.credentials.recoveryToken === 'string' && dataA.credentials.recoveryToken.length >= 16);
    createdIds.push(dataA.credentials.playerId);

    // Verify recovery token is hashed in DB, not plaintext
    const credRow = await db
      .select()
      .from(playerCredentials)
      .where(inArray(playerCredentials.playerId, [dataA.credentials.playerId]));
    assert.equal(credRow.length, 1);
    assert.notEqual(credRow[0].recoveryTokenHash, dataA.credentials.recoveryToken);
    assert(credRow[0].recoveryTokenHash.includes(':'));

    // Case-insensitive duplicate prevention without overwrite
    const dupRes = await fetch(`${baseUrl}/api/identity/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: userA.toLowerCase() }),
    });
    assert.equal(dupRes.status, 409);
    const dupData = await dupRes.json();
    assert.equal(dupData.status, 'EXISTS');

    // Wrong recovery key rejected
    const badRestore = await fetch(`${baseUrl}/api/identity/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userA,
        recoveryToken: 'invalid_wrong_recovery_key_123456',
      }),
    });
    assert.equal(badRestore.status, 401);

    // Unauthenticated save rejected
    const unauthSave = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attemptDelta: 1 }),
    });
    assert.equal(unauthSave.status, 401);

    const authHeaderA = `Bearer ${dataA.credentials.playerId}:${dataA.credentials.recoveryToken}`;

    // Reject spoofed/impossible level score submission (99 ghosts)
    const invalidSync = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeaderA },
      body: JSON.stringify({
        levelVictories: [
          { levelId: 1, ghostsUsed: 99, timeTicks: 120, runsTaken: 1, failedRunsInAttempt: 0 },
        ],
      }),
    });
    assert.equal(invalidSync.status, 400);

    // Legitimate level 1 completion (0 ghosts, no failed run -> S rank +100 +100 +25 = 225)
    const sync1 = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeaderA },
      body: JSON.stringify({
        clientSaveVersion: 1,
        currentLevel: 2,
        lastPlayedLevel: 2,
        attemptDelta: 1,
        successDelta: 1,
        levelVictories: [
          { levelId: 1, ghostsUsed: 0, timeTicks: 240, runsTaken: 1, failedRunsInAttempt: 0 },
        ],
      }),
    });
    assert.equal(sync1.status, 200);
    const sync1Data = await sync1.json();
    assert.equal(sync1Data.profile.statistics.totalScore, 225);
    assert.equal(sync1Data.profile.statistics.totalSRanks, 1);
    assert.equal(sync1Data.profile.progression.unlockedLevel, 2);

    // Replaying level 1 must NOT award duplicate +100 base score
    const syncRepeat = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeaderA },
      body: JSON.stringify({
        clientSaveVersion: sync1Data.profile.progression.saveVersion,
        attemptDelta: 1,
        successDelta: 1,
        levelVictories: [
          { levelId: 1, ghostsUsed: 0, timeTicks: 210, runsTaken: 1, failedRunsInAttempt: 0 },
        ],
      }),
    });
    assert.equal(syncRepeat.status, 200);
    const repeatData = await syncRepeat.json();
    assert.equal(repeatData.profile.statistics.totalScore, 225);

    // Daily challenge completion adds +50 once per unique date
    const syncDaily = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeaderA },
      body: JSON.stringify({
        clientSaveVersion: repeatData.profile.progression.saveVersion,
        dailyVictories: [{ dateKey: '2026-11-29', ghostsUsed: 2, timeTicks: 480 }],
      }),
    });
    assert.equal(syncDaily.status, 200);
    const dailyData = await syncDaily.json();
    assert.equal(dailyData.profile.statistics.totalScore, 275);

    // Stale saveVersion without mutations returns 409 conflict without overwriting
    const staleSync = await fetch(`${baseUrl}/api/save/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeaderA },
      body: JSON.stringify({
        clientSaveVersion: 1,
        currentLevel: 1,
      }),
    });
    assert.equal(staleSync.status, 409);

    // Create operative B with lower score (1 level B/A rank) and verify leaderboard search & order
    const createBRes = await fetch(`${baseUrl}/api/identity/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: userB }),
    });
    assert.equal(createBRes.status, 201);
    const dataB = await createBRes.json();
    createdIds.push(dataB.credentials.playerId);

    const lbRes = await fetch(
      `${baseUrl}/api/leaderboard?search=${encodeURIComponent(`TestOp`)}&playerId=${encodeURIComponent(dataA.credentials.playerId)}`
    );
    assert.equal(lbRes.status, 200);
    const lbData = await lbRes.json();
    assert(lbData.entries.length >= 2);
    const rowA = lbData.entries.find((e: { playerId: string }) => e.playerId === dataA.credentials.playerId);
    const rowB = lbData.entries.find((e: { playerId: string }) => e.playerId === dataB.credentials.playerId);
    assert(rowA && rowB);
    assert(rowA.rank < rowB.rank, 'Higher-score operative A must rank ahead of operative B');
    assert.equal((rowA as Record<string, unknown>).recoveryToken, undefined);
    assert.equal((rowA as Record<string, unknown>).recoveryTokenHash, undefined);

    // Rotate recovery key & verify old key invalid, new key valid
    const rotRes = await fetch(`${baseUrl}/api/identity/rotate-recovery`, {
      method: 'POST',
      headers: { Authorization: authHeaderA },
    });
    assert.equal(rotRes.status, 200);
    const rotData = await rotRes.json();
    assert.notEqual(rotData.recoveryToken, dataA.credentials.recoveryToken);

    const oldAuthMe = await fetch(`${baseUrl}/api/profile/me`, {
      headers: { Authorization: authHeaderA },
    });
    assert.equal(oldAuthMe.status, 401);

    const newRestore = await fetch(`${baseUrl}/api/identity/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: userA,
        recoveryToken: rotData.recoveryToken,
      }),
    });
    assert.equal(newRestore.status, 200);

    console.log('ALL CLOUD SAVE, IDENTITY, RECOVERY & LEADERBOARD TESTS PASSED');
  } finally {
    if (createdIds.length > 0) {
      await db.delete(players).where(inArray(players.id, createdIds));
    }
    server.close();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('TEST FAILED:', err);
    process.exit(1);
  });
