import type { DatabaseStore } from '../server/db/store.ts';
import type { RealtimeHub } from '../server/ws/hub.ts';
import { securityHeaders } from '../server/middleware/security.ts';
import { createAuthRouter } from '../server/modules/auth.ts';
import { createSocialRouter } from '../server/modules/social.ts';
import { createMessagingRouter } from '../server/modules/messaging.ts';
import { createEcosystemRouter } from '../server/modules/ecosystem.ts';
import { createEngagementRouter } from '../server/modules/engagement.ts';
import { createAdminRouter } from '../server/modules/admin.ts';
import { createNewsRouter } from '../server/modules/news.ts';
import { createCommunitiesRouter } from '../server/modules/communities.ts';
import { createStudyRoomsRouter } from '../server/modules/studyRooms.ts';
import { getActiveEmailProvider } from '../server/services/email.ts';
import { D1DatabaseStore } from './d1Store.ts';
import { Router, createShimRequest, createShimResponse } from './expressShim.ts';
import { handleR2MediaGet, handleR2MediaUpload } from './r2Media.ts';
import { RealtimeHubDO } from './realtimeHubDO.ts';
import type { ExecutionContext, RealtimeHubEmitter, UniLinkWorkerEnv } from './types.ts';

// Export Durable Object class for Wrangler binding registration
export { RealtimeHubDO };

const GLOBAL_HUB_NAME = 'unilink-global-hub';

function syncEnvToProcess(env: UniLinkWorkerEnv): void {
  const keys: Array<keyof UniLinkWorkerEnv> = [
    'NODE_ENV',
    'ALLOWED_ORIGIN',
    'APP_URL',
    'EMAIL_FROM',
    'SESSION_SECRET',
    'ADMIN_PASSCODE',
    'RESEND_API_KEY',
    'GEMINI_API_KEY',
  ];
  for (const key of keys) {
    const val = env[key];
    if (typeof val === 'string' && val.length > 0) {
      process.env[key] = val;
    }
  }
}

function createHubBridge(
  env: UniLinkWorkerEnv,
  store: D1DatabaseStore,
  ctx: ExecutionContext,
): RealtimeHubEmitter {
  const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(GLOBAL_HUB_NAME));

  const dispatch = (body: unknown) => {
    const task = stub
      .fetch('https://realtime-hub.internal/internal/emit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      .catch((err) => {
        console.error('Durable Object emit error:', err);
      });
    ctx.waitUntil(task);
  };

  return {
    emitToUser(userId, payload) {
      dispatch({ scope: 'user', targetId: userId, payload });
    },
    emitToConversation(conversationId, payload, excludeUserId) {
      const memberUserIds = store.data.conversationParticipants
        .filter((p) => p.conversationId === conversationId)
        .map((p) => p.userId);
      dispatch({
        scope: 'conversation',
        targetId: conversationId,
        payload,
        excludeUserId,
        memberUserIds,
      });
    },
    emitToStudyRoom(roomId, payload, excludeUserId) {
      dispatch({ scope: 'study_room', targetId: roomId, payload, excludeUserId });
    },
  };
}

function mountApiRouter(store: D1DatabaseStore, hubBridge: RealtimeHubEmitter) {
  const root = Router();
  const s = store as unknown as DatabaseStore;
  const h = hubBridge as unknown as RealtimeHub;

  root.use(securityHeaders as unknown as Parameters<typeof root.use>[0]);
  root.use('/api/auth', createAuthRouter(s));
  root.use('/api', createSocialRouter(s, h));
  root.use('/api', createMessagingRouter(s, h));
  root.use('/api', createEcosystemRouter(s));
  root.use('/api', createEngagementRouter(s, h));
  root.use('/api', createNewsRouter(s));
  root.use('/api', createCommunitiesRouter(s));
  root.use('/api', createStudyRoomsRouter(s, h));
  root.use('/api/admin', createAdminRouter(s, h));
  return root;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export default {
  async fetch(request: Request, env: UniLinkWorkerEnv, ctx: ExecutionContext): Promise<Response> {
    syncEnvToProcess(env);
    const url = new URL(request.url);

    // 1. Android Digital Asset Links for PWABuilder TWA APK (hides browser bar)
    if (url.pathname === '/.well-known/assetlinks.json' && request.method === 'GET') {
      const configured = env.ASSETLINKS_JSON?.trim() || '[]';
      return new Response(configured, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // 2. WebSocket Realtime Hub (Cloudflare Durable Object)
    if (url.pathname === '/ws') {
      const hubStub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(GLOBAL_HUB_NAME));
      return hubStub.fetch(request);
    }

    // 3. R2 Media Upload & HTTP Range Streaming
    if (url.pathname === '/api/media/upload' && request.method === 'POST') {
      try {
        return await handleR2MediaUpload(request, env);
      } catch (err) {
        console.error('R2 upload error:', err);
        return jsonResponse({ error: 'Media upload failed.' }, 500);
      }
    }

    if (url.pathname.startsWith('/uploads/') && request.method === 'GET') {
      const filename = url.pathname.slice('/uploads/'.length);
      try {
        return await handleR2MediaGet(request, env, filename);
      } catch (err) {
        console.error('R2 read error:', err);
        return jsonResponse({ error: 'Failed to read media file.' }, 500);
      }
    }

    // 4. Health Check
    if (url.pathname === '/api/health' && request.method === 'GET') {
      try {
        const meta = await env.DB.prepare('SELECT value FROM unilink_meta WHERE key = ?')
          .bind('schema_version')
          .first<{ value: string }>();
        return jsonResponse({
          ok: true,
          service: 'unilink-api',
          runtime: 'cloudflare-workers',
          storage: 'd1+r2',
          realtime: 'durable-objects',
          schemaVersion: meta ? Number(meta.value) : 2,
          emailProvider: getActiveEmailProvider(),
        });
      } catch (err) {
        console.error('Health check D1 error:', err);
        return jsonResponse({ ok: false, error: 'Database unavailable.' }, 503);
      }
    }

    // 5. All REST API Routes backed by D1 + Durable Object Realtime Hub
    if (url.pathname.startsWith('/api/')) {
      try {
        const store = await D1DatabaseStore.loadOrInitialize(env.DB);
        const hubStub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName(GLOBAL_HUB_NAME));
        try {
          const onlineRes = await hubStub.fetch('https://realtime-hub.internal/internal/online');
          if (onlineRes.ok) {
            const onlineData = (await onlineRes.json()) as { userIds?: string[] };
            if (Array.isArray(onlineData.userIds)) {
              store.setOnlineUsers(onlineData.userIds);
            }
          }
        } catch {
          // Presence lookup is non-fatal
        }

        let shimReq;
        try {
          shimReq = await createShimRequest(request);
        } catch {
          return jsonResponse({ error: 'Invalid JSON request body.' }, 400);
        }

        const shimRes = createShimResponse();
        const apiRouter = mountApiRouter(store, createHubBridge(env, store, ctx));
        const matched = await apiRouter.handle(shimReq, shimRes);

        if (shimRes.headersSent) {
          return shimRes.toWebResponse();
        }
        if (!matched) {
          return jsonResponse({ error: 'API route not found.' }, 404);
        }
        return shimRes.toWebResponse();
      } catch (err) {
        console.error('Unhandled Worker API error:', err);
        return jsonResponse({ error: 'An internal server error occurred.' }, 500);
      }
    }

    // 6. Serve compiled Vite React PWA static assets from ./dist
    return env.ASSETS.fetch(request);
  },
};
