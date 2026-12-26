import type {
  MessageView,
  NotificationView,
  StudyRoomDoc,
  StudyRoomMessage,
  StudyRoomStroke,
  StudyRoomVoiceNote,
} from '../../shared/types.ts';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type RealtimeEvent =
  | { type: 'auth:ok'; userId: string }
  | { type: 'auth:error'; error: string }
  | { type: 'presence:sync'; onlineUserIds: string[] }
  | { type: 'message:new'; conversationId: string; message: MessageView }
  | { type: 'message:read'; conversationId: string; userId: string }
  | { type: 'message:deleted'; conversationId: string; messageId: string }
  | { type: 'typing:update'; conversationId: string; userId: string; displayName: string; isTyping: boolean }
  | { type: 'notification:new'; notification: NotificationView }
  | { type: 'room:presence'; roomId: string; userIds: string[] }
  | { type: 'room:whiteboard:strokes'; roomId: string; strokes: StudyRoomStroke[] }
  | { type: 'room:whiteboard:clear'; roomId: string }
  | { type: 'room:doc:updated'; roomId: string; doc: StudyRoomDoc }
  | { type: 'room:voicenote:added'; roomId: string; voiceNote: StudyRoomVoiceNote }
  | { type: 'room:chat:message'; roomId: string; message: StudyRoomMessage };

type Listener = (event: RealtimeEvent) => void;
type StatusListener = (status: WsConnectionStatus) => void;

class RealtimeClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private statusListeners = new Set<StatusListener>();
  private token: string | null = null;
  private activeRoomId: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private closedManually = false;
  private status: WsConnectionStatus = 'disconnected';
  private lifecycleBound = false;

  public connect(token: string): void {
    this.token = token;
    this.closedManually = false;
    this.bindBrowserLifecycle();
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      // Re-authenticate cleanly if token rotated while socket was open
      this.socket.send(JSON.stringify({ type: 'auth:init', token }));
      return;
    }
    this.openSocket();
  }

  public updateToken(token: string | null): void {
    if (!token) {
      this.disconnect();
      return;
    }
    this.token = token;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'auth:init', token }));
    } else if (!this.closedManually) {
      this.openSocket();
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    this.token = null;
    this.activeRoomId = null;
    this.reconnectAttempt = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.setStatus('disconnected');
  }

  public getStatus(): WsConnectionStatus {
    return this.status;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public sendTyping(conversationId: string, isTyping: boolean): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'typing:update', conversationId, isTyping }));
    }
  }

  public joinStudyRoom(roomId: string): void {
    this.activeRoomId = roomId;
    if (this.socket && this.socket.readyState === WebSocket.OPEN && this.status === 'connected') {
      this.socket.send(JSON.stringify({ type: 'room:join', roomId }));
    }
  }

  public leaveStudyRoom(): void {
    this.activeRoomId = null;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'room:leave' }));
    }
  }

  private setStatus(next: WsConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const fn of this.statusListeners) {
      fn(next);
    }
  }

  private bindBrowserLifecycle(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = true;

    const wakeReconnect = () => {
      if (this.closedManually || !this.token) return;
      if (!navigator.onLine) return;
      if (!this.socket || this.socket.readyState === WebSocket.CLOSED) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.reconnectAttempt = 0;
        this.openSocket();
      }
    };

    window.addEventListener('online', wakeReconnect);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        wakeReconnect();
      }
    });
  }

  private scheduleReconnect(): void {
    if (this.closedManually || !this.token || this.reconnectTimer) return;
    this.setStatus('reconnecting');
    // Jittered exponential backoff: ~1s, 2s, 4s, 8s, capped at 25s
    const baseDelay = Math.min(25_000, 1000 * Math.pow(2, this.reconnectAttempt));
    const jitter = Math.floor(Math.random() * 600);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, baseDelay + jitter);
  }

  private openSocket(): void {
    if (!this.token) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.setStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    this.socket = ws;

    ws.onopen = () => {
      if (this.token) {
        ws.send(JSON.stringify({ type: 'auth:init', token: this.token }));
      }
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data as string) as RealtimeEvent;
        if (parsed.type === 'auth:ok') {
          this.reconnectAttempt = 0;
          this.setStatus('connected');
          // Auto-rejoin active collaborative Study Room after reconnect
          if (this.activeRoomId && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'room:join', roomId: this.activeRoomId }));
          }
        }
        for (const fn of this.listeners) {
          fn(parsed);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onerror = () => {
      // onclose handles backoff reconnect
    };

    ws.onclose = () => {
      this.socket = null;
      if (!this.closedManually && this.token) {
        this.scheduleReconnect();
      } else {
        this.setStatus('disconnected');
      }
    };
  }
}

export const realtimeClient = new RealtimeClient();
