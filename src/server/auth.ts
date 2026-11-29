import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { playerCredentials } from '../db/schema.ts';

export function generateRecoveryToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRecoveryToken(token: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(token, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyRecoveryToken(token: string, storedHash: string): boolean {
  if (!token || !storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const derived = crypto.scryptSync(token, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export interface AuthenticatedRequest extends Request {
  playerId?: string;
}

export function parseBearerCredential(
  authHeader: string | undefined
): { playerId: string; recoveryToken: string } | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const raw = authHeader.slice('Bearer '.length).trim();
  const sepIndex = raw.indexOf(':');
  if (sepIndex <= 0) {
    return null;
  }
  const playerId = raw.slice(0, sepIndex).trim();
  const recoveryToken = raw.slice(sepIndex + 1).trim();
  if (!playerId || !recoveryToken || recoveryToken.length < 16) {
    return null;
  }
  return { playerId, recoveryToken };
}

export async function requirePlayerAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const parsed = parseBearerCredential(req.headers.authorization);
  if (!parsed) {
    res.status(401).json({ error: 'Unauthorized: Missing or malformed player credential.' });
    return;
  }

  try {
    const rows = await db
      .select({
        playerId: playerCredentials.playerId,
        recoveryTokenHash: playerCredentials.recoveryTokenHash,
      })
      .from(playerCredentials)
      .where(eq(playerCredentials.playerId, parsed.playerId))
      .limit(1);

    const record = rows[0];
    if (!record || !verifyRecoveryToken(parsed.recoveryToken, record.recoveryTokenHash)) {
      res.status(401).json({ error: 'Unauthorized: Invalid recovery credential.' });
      return;
    }

    req.playerId = record.playerId;
    next();
  } catch (err) {
    console.error('Authentication check failed:', err);
    res.status(500).json({ error: 'Authentication service unavailable.' });
  }
}
