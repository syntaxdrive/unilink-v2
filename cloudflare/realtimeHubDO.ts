import { verifyAccessToken } from '../server/security/crypto.ts';
import type { CloudflareWebSocketPair, DurableObjectState, UniLinkWorkerEnv } from './types.ts';

interface SocketAttachment {
  userId?: string;
  studyRoomId?: string;
}

interface InternalEmitRequest {
  scope: 'user' | 'conversation' | 'study_room';
  targetId: string;
  payload: unknown;
  excludeUserId?: string;
  memberUserIds?: string[];
}

declare const WebSocketPair: {
  new (): CloudflareWebSocketPair;
};

type CloudflareWebSocket = WebSocket & {
  accept?: () => void;
  serializeAttachment?: (attachment: SocketAttachment) => void;
  deserializeAttachment?: () => SocketAttachment | null;
};

function syncEnvToProcess(env: UniLinkWorkerEnv): void {
  const keys: Array<keyof UniLinkWorkerEnv> = [
    'SESSION_SECRET',
    'ALLOWED_ORIGIN',
    'APP_URL',
    'NODE_ENV',
  ];
  for (const key of keys) {
    const val = env[key];
    if (typeof val === 'string' && val.length > 0) {
      process.env[key] = val;
    }
  }
}

function getAttachment(ws: CloudflareWebSocket): SocketAttachment {
  try {
    return ws.deserializeAttachment?.() ?? {};
  } catch {
    return {};
  }
}

function setAttachment(ws: CloudflareWebSocket, next: SocketAttachment): void {
  try {
    ws.serializeAttachment?.(next);
  } catch {
    // Ignore serialization failures on closed sockets
  }
}

function safeSend(ws: CloudflareWebSocket, serialized: string): void {
  try {
    ws.send(serialized);
  } catch {
    // Socket may already be closing
  }
}

export class RealtimeHubDO {
  private state: DurableObjectState;
  private env: UniLinkWorkerEnv;

  constructor(state: DurableObjectState, env: UniLinkWorkerEnv) {
    this.state = state;
    this.env = env;
  }

  public async fetch(request: Request): Promise<Response> {
    syncEnvToProcess(this.env);
    const url = new URL(request.url);

    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket' || url.pathname === '/ws') {
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1] as CloudflareWebSocket;

      this.state.acceptWebSocket(server);
      setAttachment(server, {});

      return new Response(null, {
        status: 101,
        webSocket: client,
      } as ResponseInit);
    }

    if (url.pathname === '/internal/online' && request.method === 'GET') {
      return new Response(JSON.stringify({ userIds: this.getOnlineUserIds() }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.pathname === '/internal/emit' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as InternalEmitRequest | null;
      if (!body || !body.scope || !body.targetId) {
        return new Response(JSON.stringify({ error: 'Invalid emit payload' }), { status: 400 });
      }
      const serialized = JSON.stringify(body.payload);

      if (body.scope === 'user') {
        this.sendToUser(body.targetId, serialized);
      } else if (body.scope === 'conversation') {
        const recipients = Array.isArray(body.memberUserIds) ? body.memberUserIds : [];
        for (const uid of recipients) {
          if (body.excludeUserId && uid === body.excludeUserId) continue;
          this.sendToUser(uid, serialized);
        }
      } else if (body.scope === 'study_room') {
        for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
          const att = getAttachment(sock);
          if (
            att.studyRoomId === body.targetId &&
            (!body.excludeUserId || att.userId !== body.excludeUserId)
          ) {
            safeSend(sock, serialized);
          }
        }
      }

      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not Found', { status: 404 });
  }

  public async webSocketMessage(ws: CloudflareWebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    syncEnvToProcess(this.env);
    let msg: {
      type?: string;
      token?: string;
      conversationId?: string;
      roomId?: string;
      isTyping?: boolean;
    };

    try {
      const text = typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage);
      msg = JSON.parse(text);
    } catch {
      return;
    }

    if (msg.type === 'auth:init' && typeof msg.token === 'string') {
      const payload = verifyAccessToken(msg.token);
      if (!payload) {
        safeSend(ws, JSON.stringify({ type: 'auth:error', error: 'Invalid or expired token' }));
        return;
      }

      const session = await this.env.DB.prepare(
        'SELECT id, is_revoked, expires_at FROM unilink_sessions WHERE id = ? AND user_id = ?',
      )
        .bind(payload.sid, payload.sub)
        .first<{ id: string; is_revoked: number; expires_at: string }>();

      if (!session || session.is_revoked || new Date(session.expires_at).getTime() <= Date.now()) {
        safeSend(ws, JSON.stringify({ type: 'auth:error', error: 'Session revoked' }));
        return;
      }

      const user = await this.env.DB.prepare('SELECT is_suspended FROM unilink_users_index WHERE id = ?')
        .bind(payload.sub)
        .first<{ is_suspended: number }>();

      if (!user || user.is_suspended) {
        safeSend(ws, JSON.stringify({ type: 'auth:error', error: 'Account unavailable' }));
        return;
      }

      const current = getAttachment(ws);
      setAttachment(ws, { ...current, userId: payload.sub });
      safeSend(ws, JSON.stringify({ type: 'auth:ok', userId: payload.sub }));
      this.broadcastPresence();
      return;
    }

    const att = getAttachment(ws);
    if (!att.userId) {
      safeSend(ws, JSON.stringify({ type: 'error', error: 'Authenticate before sending events' }));
      return;
    }

    if (msg.type === 'room:join' && typeof msg.roomId === 'string') {
      const roomRow = await this.env.DB.prepare(
        'SELECT payload_json FROM unilink_records WHERE collection = ? AND record_id = ?',
      )
        .bind('studyRooms', msg.roomId)
        .first<{ payload_json: string }>();

      if (roomRow?.payload_json) {
        try {
          const room = JSON.parse(roomRow.payload_json) as {
            id: string;
            isPublic?: boolean;
            memberIds?: string[];
            invitedUserIds?: string[];
          };
          const allowed =
            Boolean(room.isPublic) ||
            Boolean(room.memberIds?.includes(att.userId)) ||
            Boolean(room.invitedUserIds?.includes(att.userId));
          if (allowed) {
            const prevRoomId = att.studyRoomId;
            setAttachment(ws, { ...att, studyRoomId: room.id });
            if (prevRoomId && prevRoomId !== room.id) {
              this.broadcastRoomPresence(prevRoomId);
            }
            this.broadcastRoomPresence(room.id);
          }
        } catch {
          // Ignore malformed room payload
        }
      }
      return;
    }

    if (msg.type === 'room:leave') {
      const prevRoomId = att.studyRoomId;
      setAttachment(ws, { ...att, studyRoomId: undefined });
      if (prevRoomId) {
        this.broadcastRoomPresence(prevRoomId);
      }
      return;
    }

    if (msg.type === 'typing:update' && typeof msg.conversationId === 'string') {
      const participantRows = await this.env.DB.prepare(
        'SELECT payload_json FROM unilink_records WHERE collection = ?',
      )
        .bind('conversationParticipants')
        .all<{ payload_json: string }>();

      const memberIds: string[] = [];
      for (const row of participantRows.results ?? []) {
        try {
          const p = JSON.parse(row.payload_json) as { conversationId?: string; userId?: string };
          if (p.conversationId === msg.conversationId && p.userId) {
            memberIds.push(p.userId);
          }
        } catch {
          // Ignore malformed record
        }
      }
      if (!memberIds.includes(att.userId)) return;

      const profileRow = await this.env.DB.prepare(
        'SELECT payload_json FROM unilink_records WHERE collection = ? AND record_id = ?',
      )
        .bind('userProfiles', att.userId)
        .first<{ payload_json: string }>();

      let displayName = 'Student';
      if (profileRow?.payload_json) {
        try {
          const profile = JSON.parse(profileRow.payload_json) as { displayName?: string };
          if (profile.displayName) displayName = profile.displayName;
        } catch {
          // Fallback to default
        }
      }

      const serialized = JSON.stringify({
        type: 'typing:update',
        conversationId: msg.conversationId,
        userId: att.userId,
        displayName,
        isTyping: Boolean(msg.isTyping),
      });

      for (const uid of memberIds) {
        if (uid === att.userId) continue;
        this.sendToUser(uid, serialized);
      }
    }
  }

  public async webSocketClose(ws: CloudflareWebSocket): Promise<void> {
    const att = getAttachment(ws);
    if (att.studyRoomId) {
      this.broadcastRoomPresence(att.studyRoomId, ws);
    }
    if (att.userId) {
      this.broadcastPresence(ws);
    }
  }

  public async webSocketError(ws: CloudflareWebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  private getOnlineUserIds(excludeWs?: CloudflareWebSocket): string[] {
    const ids = new Set<string>();
    for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
      if (excludeWs && sock === excludeWs) continue;
      const att = getAttachment(sock);
      if (att.userId) ids.add(att.userId);
    }
    return Array.from(ids);
  }

  private sendToUser(userId: string, serialized: string): void {
    for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
      const att = getAttachment(sock);
      if (att.userId === userId) {
        safeSend(sock, serialized);
      }
    }
  }

  private broadcastPresence(excludeWs?: CloudflareWebSocket): void {
    const serialized = JSON.stringify({
      type: 'presence:sync',
      onlineUserIds: this.getOnlineUserIds(excludeWs),
    });
    for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
      if (excludeWs && sock === excludeWs) continue;
      const att = getAttachment(sock);
      if (att.userId) safeSend(sock, serialized);
    }
  }

  private broadcastRoomPresence(roomId: string, excludeWs?: CloudflareWebSocket): void {
    const userIds = new Set<string>();
    for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
      if (excludeWs && sock === excludeWs) continue;
      const att = getAttachment(sock);
      if (att.studyRoomId === roomId && att.userId) {
        userIds.add(att.userId);
      }
    }
    const serialized = JSON.stringify({
      type: 'room:presence',
      roomId,
      userIds: Array.from(userIds),
    });
    for (const sock of this.state.getWebSockets() as CloudflareWebSocket[]) {
      if (excludeWs && sock === excludeWs) continue;
      const att = getAttachment(sock);
      if (att.studyRoomId === roomId) {
        safeSend(sock, serialized);
      }
    }
  }
}
