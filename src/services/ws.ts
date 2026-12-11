import type {
  MessageView,
  NotificationView,
  StudyRoomDoc,
  StudyRoomMessage,
  StudyRoomStroke,
  StudyRoomVoiceNote,
} from '../../shared/types.ts';

export type RealtimeEvent =
  | { type: 'auth:ok'; userId: string }
  | { type: 'presence:sync'; onlineUserIds: string[] }
  | { type: 'message:new'; conversationId: string; message: MessageView }
  | { type: 'message:read'; conversationId: string; userId: string }
  | { type: 'message:deleted'; conversationId: string; messageId: string }
  | { type: 'typing:update'; conversationId: string; userId: string; displayName: string; isTyping: boolean }
  | { type: 'notification:new'; notification: NotificationView }
  | { type: 'room:whiteboard:strokes'; roomId: string; strokes: StudyRoomStroke[] }
  | { type: 'room:whiteboard:clear'; roomId: string }
  | { type: 'room:doc:updated'; roomId: string; doc: StudyRoomDoc }
  | { type: 'room:voicenote:added'; roomId: string; voiceNote: StudyRoomVoiceNote }
  | { type: 'room:chat:message'; roomId: string; message: StudyRoomMessage };

type Listener = (event: RealtimeEvent) => void;

class RealtimeClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private token: string | null = null;
  private activeRoomId: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedManually = false;

  public connect(token: string): void {
    this.token = token;
    this.closedManually = false;
    this.openSocket();
  }

  public disconnect(): void {
    this.closedManually = true;
    this.token = null;
    this.activeRoomId = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public sendTyping(conversationId: string, isTyping: boolean): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'typing:update', conversationId, isTyping }));
    }
  }

  public joinStudyRoom(roomId: string): void {
    this.activeRoomId = roomId;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'room:join', roomId }));
    }
  }

  public leaveStudyRoom(): void {
    this.activeRoomId = null;
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'room:leave' }));
    }
  }

  private openSocket(): void {
    if (!this.token) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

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
        for (const fn of this.listeners) {
          fn(parsed);
        }
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onclose = () => {
      this.socket = null;
      if (!this.closedManually && this.token) {
        this.reconnectTimer = setTimeout(() => this.openSocket(), 2500);
      }
    };
  }
}

export const realtimeClient = new RealtimeClient();
