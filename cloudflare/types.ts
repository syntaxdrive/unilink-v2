// Lightweight ambient interfaces for Cloudflare Workers bindings so TypeScript
// checks cleanly without adding extra runtime/dev dependencies to package.json.

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
}

export interface R2ObjectBody {
  body: ReadableStream<Uint8Array>;
  size: number;
  etag: string;
  httpEtag: string;
  httpMetadata?: {
    contentType?: string;
    cacheControl?: string;
    contentDisposition?: string;
  };
  range?: { offset: number; length: number };
}

export interface R2Object {
  size: number;
  etag: string;
  httpEtag: string;
  httpMetadata?: {
    contentType?: string;
  };
}

export interface R2Bucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | ReadableStream<Uint8Array> | string,
    options?: {
      httpMetadata?: {
        contentType?: string;
        cacheControl?: string;
        contentDisposition?: string;
      };
    },
  ): Promise<R2Object>;
  get(
    key: string,
    options?: {
      range?: { offset: number; length?: number } | Headers;
    },
  ): Promise<R2ObjectBody | null>;
  head(key: string): Promise<R2Object | null>;
  delete(key: string): Promise<void>;
}

export interface DurableObjectId {
  toString(): string;
}

export interface DurableObjectStub {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

export interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface CloudflareWebSocketPair {
  0: WebSocket;
  1: WebSocket;
}

export interface UniLinkWorkerEnv {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  REALTIME_HUB: DurableObjectNamespace;
  ASSETS: Fetcher;

  // Vars (wrangler.toml)
  NODE_ENV?: string;
  ALLOWED_ORIGIN?: string;
  APP_URL?: string;
  EMAIL_FROM?: string;
  ASSETLINKS_JSON?: string;

  // Secrets (wrangler secret put ...)
  SESSION_SECRET?: string;
  ADMIN_PASSCODE?: string;
  RESEND_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

export interface RealtimeHubEmitter {
  emitToUser(userId: string, payload: unknown): void;
  emitToConversation(conversationId: string, payload: unknown, excludeUserId?: string): void;
  emitToStudyRoom(roomId: string, payload: unknown, excludeUserId?: string): void;
}
