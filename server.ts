import express from 'express';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { DatabaseStore } from './server/db/store.ts';
import { securityHeaders } from './server/middleware/security.ts';
import { createAuthRouter } from './server/modules/auth.ts';
import { createSocialRouter } from './server/modules/social.ts';
import { createMessagingRouter } from './server/modules/messaging.ts';
import { createEcosystemRouter } from './server/modules/ecosystem.ts';
import { createEngagementRouter } from './server/modules/engagement.ts';
import { createAdminRouter } from './server/modules/admin.ts';
import { createMediaRouter } from './server/modules/media.ts';
import { createNewsRouter } from './server/modules/news.ts';
import { createCommunitiesRouter } from './server/modules/communities.ts';
import { createStudyRoomsRouter } from './server/modules/studyRooms.ts';
import { getActiveEmailProvider } from './server/services/email.ts';
import { RealtimeHub } from './server/ws/hub.ts';

dotenv.config();

export function createUniLinkApp(dbPath?: string) {
  const app = express();
  const httpServer = http.createServer(app);
  const store = new DatabaseStore(dbPath);
  const hub = new RealtimeHub(httpServer, store);

  const trustProxyRaw = process.env.TRUST_PROXY?.trim();
  const trustProxyValue =
    trustProxyRaw === 'true'
      ? true
      : trustProxyRaw === 'false'
      ? false
      : trustProxyRaw && /^\d+$/.test(trustProxyRaw)
      ? Number(trustProxyRaw)
      : 1;
  app.set('trust proxy', trustProxyValue);
  app.use(securityHeaders);
  app.use(createMediaRouter(store));
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'unilink-api',
      schemaVersion: store.data.schemaVersion,
      emailProvider: getActiveEmailProvider(),
    });
  });

  app.use('/api/auth', createAuthRouter(store));
  app.use('/api', createSocialRouter(store, hub));
  app.use('/api', createMessagingRouter(store, hub));
  app.use('/api', createEcosystemRouter(store));
  app.use('/api', createEngagementRouter(store, hub));
  app.use('/api', createNewsRouter(store));
  app.use('/api', createCommunitiesRouter(store));
  app.use('/api', createStudyRoomsRouter(store, hub));
  app.use('/api/admin', createAdminRouter(store, hub));

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  return { app, httpServer, store, hub };
}

async function startServer() {
  const { app, httpServer, hub } = createUniLinkApp();
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`UniLink 2.0 server listening on http://0.0.0.0:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down UniLink server cleanly...`);
    hub.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Start HTTP server only when executed directly (not when imported by integration tests)
const isDirectExecution = process.argv[1]?.endsWith('server.ts');
if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start UniLink server:', err);
    process.exit(1);
  });
}
