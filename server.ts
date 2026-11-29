import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { requirePlayerAuth, type AuthenticatedRequest } from './src/server/auth.ts';
import {
  fetchGlobalLeaderboard,
  fetchPlayerProfile,
  resetPlayerCloudProgress,
  restorePlayerSession,
  rotatePlayerRecoveryToken,
  startPlayerWithUsername,
  syncPlayerProgress,
  type SyncProgressInput,
} from './src/server/playerService.ts';

export async function createApp() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/identity/start', async (req, res) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username : '';
      const result = await startPlayerWithUsername(username);
      if (result.status === 'INVALID') {
        res.status(400).json(result);
        return;
      }
      if (result.status === 'EXISTS') {
        res.status(409).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('POST /api/identity/start failed:', err);
      res.status(500).json({ error: 'Unable to register player profile right now.' });
    }
  });

  app.post('/api/identity/restore', async (req, res) => {
    try {
      const playerId = typeof req.body?.playerId === 'string' ? req.body.playerId : undefined;
      const username = typeof req.body?.username === 'string' ? req.body.username : undefined;
      const recoveryToken =
        typeof req.body?.recoveryToken === 'string' ? req.body.recoveryToken : '';

      const result = await restorePlayerSession({ playerId, username, recoveryToken });
      if (!result.ok) {
        res.status(401).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('POST /api/identity/restore failed:', err);
      res.status(500).json({ error: 'Unable to restore player profile right now.' });
    }
  });

  app.post('/api/identity/rotate-recovery', requirePlayerAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.playerId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const recoveryToken = await rotatePlayerRecoveryToken(req.playerId);
      res.json({ recoveryToken });
    } catch (err) {
      console.error('POST /api/identity/rotate-recovery failed:', err);
      res.status(500).json({ error: 'Failed to rotate recovery key.' });
    }
  });

  app.get('/api/profile/me', requirePlayerAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.playerId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const profile = await fetchPlayerProfile(req.playerId);
      if (!profile) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }
      res.json({ profile });
    } catch (err) {
      console.error('GET /api/profile/me failed:', err);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  app.post('/api/save/sync', requirePlayerAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.playerId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const body = (req.body || {}) as SyncProgressInput;
      const outcome = await syncPlayerProgress(req.playerId, body);
      if (outcome.status === 'INVALID') {
        res.status(400).json({ error: outcome.error });
        return;
      }
      if (outcome.status === 'CONFLICT') {
        res.status(409).json(outcome);
        return;
      }
      res.json(outcome);
    } catch (err) {
      console.error('POST /api/save/sync failed:', err);
      res.status(500).json({ error: 'Cloud save synchronization failed.' });
    }
  });

  app.post('/api/progress/reset', requirePlayerAuth, async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.playerId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }
      const profile = await resetPlayerCloudProgress(req.playerId);
      res.json({ profile });
    } catch (err) {
      console.error('POST /api/progress/reset failed:', err);
      res.status(500).json({ error: 'Failed to reset player progression.' });
    }
  });

  app.get('/api/leaderboard', async (req, res) => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const page = req.query.page ? Number(req.query.page) : 1;
      const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 25;
      const currentPlayerId =
        typeof req.query.playerId === 'string' ? req.query.playerId : null;

      const data = await fetchGlobalLeaderboard({
        search,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
        currentPlayerId,
      });
      res.json(data);
    } catch (err) {
      console.error('GET /api/leaderboard failed:', err);
      res.status(500).json({ error: 'Failed to load global leaderboard.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  return app;
}

const isDirectEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectEntry) {
  const PORT = Number(process.env.PORT) || 3000;
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`REPLAY HEIST server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}
