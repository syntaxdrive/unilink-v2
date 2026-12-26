import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { DatabaseStore } from '../db/store.ts';
import { verifyAccessToken } from '../security/crypto.ts';

interface ClientSocket extends WebSocket {
  userId?: string;
  studyRoomId?: string;
  isAlive?: boolean;
}

export class RealtimeHub {
  private wss: WebSocketServer;
  private clientsByUser = new Map<string, Set<ClientSocket>>();
  private store: DatabaseStore;

  constructor(httpServer: HttpServer, store: DatabaseStore) {
    this.store = store;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.setup();
  }

  private setup(): void {
    this.wss.on('connection', (ws: ClientSocket) => {
      ws.isAlive = true;

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            token?: string;
            conversationId?: string;
            roomId?: string;
            isTyping?: boolean;
          };
          if (msg.type === 'auth:init' && typeof msg.token === 'string') {
            const payload = verifyAccessToken(msg.token);
            if (!payload) {
              ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid or expired token' }));
              return;
            }
            const session = this.store.data.sessions.find(
              (s) => s.id === payload.sid && s.userId === payload.sub && !s.isRevoked,
            );
            if (!session) {
              ws.send(JSON.stringify({ type: 'auth:error', error: 'Session revoked' }));
              return;
            }
            ws.userId = payload.sub;
            let set = this.clientsByUser.get(payload.sub);
            if (!set) {
              set = new Set();
              this.clientsByUser.set(payload.sub, set);
            }
            set.add(ws);
            this.store.setUserOnline(payload.sub, true);
            ws.send(JSON.stringify({ type: 'auth:ok', userId: payload.sub }));
            this.broadcastPresence();
            return;
          }

          if (!ws.userId) {
            ws.send(JSON.stringify({ type: 'error', error: 'Authenticate before sending events' }));
            return;
          }

          if (msg.type === 'room:join' && typeof msg.roomId === 'string') {
            const room = this.store.data.studyRooms.find((r) => r.id === msg.roomId);
            if (room && (room.isPublic || room.memberIds.includes(ws.userId) || room.invitedUserIds.includes(ws.userId))) {
              const prevRoomId = ws.studyRoomId;
              ws.studyRoomId = room.id;
              if (prevRoomId && prevRoomId !== room.id) {
                this.broadcastRoomPresence(prevRoomId);
              }
              this.broadcastRoomPresence(room.id);
            }
            return;
          }

          if (msg.type === 'room:leave') {
            const prevRoomId = ws.studyRoomId;
            ws.studyRoomId = undefined;
            if (prevRoomId) {
              this.broadcastRoomPresence(prevRoomId);
            }
            return;
          }

          if (msg.type === 'typing:update' && typeof msg.conversationId === 'string') {
            const isMember = this.store.data.conversationParticipants.some(
              (p) => p.conversationId === msg.conversationId && p.userId === ws.userId,
            );
            if (!isMember) return;
            const profile = this.store.data.userProfiles.find((p) => p.userId === ws.userId);
            this.emitToConversation(
              msg.conversationId,
              {
                type: 'typing:update',
                conversationId: msg.conversationId,
                userId: ws.userId,
                displayName: profile?.displayName ?? 'Student',
                isTyping: Boolean(msg.isTyping),
              },
              ws.userId,
            );
          }
        } catch {
          // Ignore malformed JSON frames
        }
      });

      ws.on('close', () => {
        const prevRoomId = ws.studyRoomId;
        ws.studyRoomId = undefined;
        if (ws.userId) {
          const set = this.clientsByUser.get(ws.userId);
          if (set) {
            set.delete(ws);
            if (set.size === 0) {
              this.clientsByUser.delete(ws.userId);
              this.store.setUserOnline(ws.userId, false);
              this.broadcastPresence();
            }
          }
        }
        if (prevRoomId) {
          this.broadcastRoomPresence(prevRoomId);
        }
      });
    });

    const interval = setInterval(() => {
      for (const client of this.wss.clients as Set<ClientSocket>) {
        if (!client.isAlive) {
          client.terminate();
          continue;
        }
        client.isAlive = false;
        client.ping();
      }
    }, 30000);

    this.wss.on('close', () => clearInterval(interval));
  }

  public emitToUser(userId: string, payload: unknown): void {
    const sockets = this.clientsByUser.get(userId);
    if (!sockets) return;
    const serialized = JSON.stringify(payload);
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(serialized);
      }
    }
  }

  public emitToConversation(conversationId: string, payload: unknown, excludeUserId?: string): void {
    const participants = this.store.data.conversationParticipants.filter(
      (p) => p.conversationId === conversationId,
    );
    for (const p of participants) {
      if (excludeUserId && p.userId === excludeUserId) continue;
      this.emitToUser(p.userId, payload);
    }
  }

  public emitToStudyRoom(roomId: string, payload: unknown, excludeUserId?: string): void {
    const serialized = JSON.stringify(payload);
    for (const client of this.wss.clients as Set<ClientSocket>) {
      if (
        client.readyState === WebSocket.OPEN &&
        client.studyRoomId === roomId &&
        (!excludeUserId || client.userId !== excludeUserId)
      ) {
        client.send(serialized);
      }
    }
  }

  private broadcastRoomPresence(roomId: string): void {
    const activeIds = new Set<string>();
    for (const client of this.wss.clients as Set<ClientSocket>) {
      if (client.readyState === WebSocket.OPEN && client.studyRoomId === roomId && client.userId) {
        activeIds.add(client.userId);
      }
    }
    this.emitToStudyRoom(roomId, {
      type: 'room:presence',
      roomId,
      userIds: Array.from(activeIds),
    });
  }

  private broadcastPresence(): void {
    const onlineUserIds = Array.from(this.clientsByUser.keys());
    const payload = JSON.stringify({ type: 'presence:sync', onlineUserIds });
    for (const sockets of this.clientsByUser.values()) {
      for (const sock of sockets) {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(payload);
        }
      }
    }
  }

  public close(): void {
    this.wss.close();
  }
}
