import type { RecordedAction, RecordedRun, ReplayPayload } from '../types/game';
import { hashString } from '../utils/random';

const CODE_PREFIX = 'RH1.';
const VALID_ACTIONS = new Set(['U', 'D', 'L', 'R', 'E']);

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

interface CompactPayload {
  v: 1;
  l: number;
  d?: string;
  r: { e: number; o: 'R' | 'F' | 'C'; a: string }[];
}

function encodeActions(actions: RecordedAction[]): string {
  return actions.map(([tick, code]) => `${tick.toString(36)}${code}`).join(',');
}

function decodeActions(str: string): RecordedAction[] | null {
  if (!str) return [];
  const parts = str.split(',');
  const result: RecordedAction[] = [];
  for (const part of parts) {
    if (part.length < 2) return null;
    const code = part[part.length - 1];
    if (!VALID_ACTIONS.has(code)) return null;
    const tick = parseInt(part.slice(0, -1), 36);
    if (!Number.isInteger(tick) || tick < 0) return null;
    result.push([tick, code as RecordedAction[1]]);
  }
  return result;
}

export function generateReplayCode(payload: ReplayPayload): string {
  const compact: CompactPayload = {
    v: 1,
    l: payload.levelId,
    ...(payload.dailyDateKey ? { d: payload.dailyDateKey } : {}),
    r: payload.runs.map((run) => ({
      e: run.endTick,
      o: run.outcome === 'COMPLETED' ? 'C' : run.outcome === 'FAILED' ? 'F' : 'R',
      a: encodeActions(run.actions),
    })),
  };

  const json = JSON.stringify(compact);
  const checksum = hashString(json).toString(36);
  const body = toBase64Url(json);
  return `${CODE_PREFIX}${body}.${checksum}`;
}

export function parseReplayCode(
  code: string
): { valid: true; payload: ReplayPayload } | { valid: false; error: string } {
  const trimmed = code.trim();
  if (!trimmed.startsWith(CODE_PREFIX)) {
    return { valid: false, error: 'Invalid replay code header (expected RH1.).' };
  }

  const rest = trimmed.slice(CODE_PREFIX.length);
  const dotIdx = rest.lastIndexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, error: 'Malformed replay code structure.' };
  }

  const body = rest.slice(0, dotIdx);
  const checksum = rest.slice(dotIdx + 1);

  try {
    const json = fromBase64Url(body);
    const expected = hashString(json).toString(36);
    if (checksum !== expected) {
      return { valid: false, error: 'Replay code checksum mismatch — code may be corrupted.' };
    }

    const parsed = JSON.parse(json) as CompactPayload;
    if (parsed.v !== 1 || typeof parsed.l !== 'number' || !Array.isArray(parsed.r)) {
      return { valid: false, error: 'Unsupported replay version or missing runs.' };
    }

    const runs: RecordedRun[] = [];
    for (const r of parsed.r) {
      const actions = decodeActions(r.a);
      if (!actions) {
        return { valid: false, error: 'Corrupted input stream inside replay code.' };
      }
      runs.push({
        actions,
        endTick: typeof r.e === 'number' ? r.e : 3600,
        outcome: r.o === 'C' ? 'COMPLETED' : r.o === 'F' ? 'FAILED' : 'REWIND',
      });
    }

    if (runs.length === 0) {
      return { valid: false, error: 'Replay code contains no recorded runs.' };
    }

    return {
      valid: true,
      payload: {
        v: 1,
        levelId: parsed.l,
        isDaily: Boolean(parsed.d),
        dailyDateKey: parsed.d,
        runs,
      },
    };
  } catch {
    return { valid: false, error: 'Unable to decode replay code.' };
  }
}
