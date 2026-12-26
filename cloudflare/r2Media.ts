import crypto from 'node:crypto';
import { verifyAccessToken } from '../server/security/crypto.ts';
import type { UniLinkWorkerEnv } from './types.ts';

const ALLOWED_MEDIA_TYPES: Record<string, { ext: string; kind: 'image' | 'video' | 'audio' | 'document' }> = {
  'image/png': { ext: 'png', kind: 'image' },
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'audio/mpeg': { ext: 'mp3', kind: 'audio' },
  'audio/mp3': { ext: 'mp3', kind: 'audio' },
  'audio/mp4': { ext: 'm4a', kind: 'audio' },
  'audio/x-m4a': { ext: 'm4a', kind: 'audio' },
  'audio/wav': { ext: 'wav', kind: 'audio' },
  'audio/x-wav': { ext: 'wav', kind: 'audio' },
  'audio/webm': { ext: 'weba', kind: 'audio' },
  'audio/ogg': { ext: 'ogg', kind: 'audio' },
  'application/pdf': { ext: 'pdf', kind: 'document' },
};

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  weba: 'audio/webm',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
};

const SAFE_UPLOAD_FILENAME = /^med_[a-f0-9-]+\.(png|jpg|webp|mp4|webm|mov|mp3|m4a|wav|weba|ogg|pdf)$/;

function asciiSlice(buf: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end && i < buf.length; i += 1) {
    out += String.fromCharCode(buf[i]);
  }
  return out;
}

function matchesMediaSignature(buf: Uint8Array, mimeType: string): boolean {
  if (buf.length < 12) return false;
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return asciiSlice(buf, 0, 4) === 'RIFF' && asciiSlice(buf, 8, 12) === 'WEBP';
  }
  if (
    mimeType === 'video/mp4' ||
    mimeType === 'video/quicktime' ||
    mimeType === 'audio/mp4' ||
    mimeType === 'audio/x-m4a'
  ) {
    return asciiSlice(buf, 4, 8) === 'ftyp';
  }
  if (mimeType === 'video/webm' || mimeType === 'audio/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (mimeType === 'audio/wav' || mimeType === 'audio/x-wav') {
    return asciiSlice(buf, 0, 4) === 'RIFF' && asciiSlice(buf, 8, 12) === 'WAVE';
  }
  if (mimeType === 'audio/ogg') {
    return asciiSlice(buf, 0, 4) === 'OggS';
  }
  if (mimeType === 'audio/mpeg' || mimeType === 'audio/mp3') {
    const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isFrameSync;
  }
  if (mimeType === 'application/pdf') {
    return asciiSlice(buf, 0, 5) === '%PDF-';
  }
  return false;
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

export async function handleR2MediaUpload(request: Request, env: UniLinkWorkerEnv): Promise<Response> {
  const authHeader = request.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyAccessToken(token);
  if (!payload) {
    return jsonResponse({ error: 'Authentication required. Please sign in.' }, 401);
  }

  const session = await env.DB.prepare(
    'SELECT is_revoked, expires_at FROM unilink_sessions WHERE id = ? AND user_id = ?',
  )
    .bind(payload.sid, payload.sub)
    .first<{ is_revoked: number; expires_at: string }>();

  if (!session || session.is_revoked || new Date(session.expires_at).getTime() <= Date.now()) {
    return jsonResponse({ error: 'Session expired. Please sign in again.' }, 401);
  }

  const user = await env.DB.prepare('SELECT is_suspended FROM unilink_users_index WHERE id = ?')
    .bind(payload.sub)
    .first<{ is_suspended: number }>();

  if (!user || user.is_suspended) {
    return jsonResponse({ error: 'Account unavailable.' }, 403);
  }

  const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const spec = ALLOWED_MEDIA_TYPES[contentType];
  if (!spec) {
    return jsonResponse(
      { error: 'Unsupported media type. Use PNG, JPEG, WebP, MP4, WebM, MOV, MP3, M4A, WAV, OGG, or PDF.' },
      415,
    );
  }

  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0) {
    return jsonResponse({ error: 'Empty media file.' }, 400);
  }

  if (spec.kind === 'image' && bytes.byteLength > 5 * 1024 * 1024) {
    return jsonResponse({ error: 'Images must be 5MB or smaller.' }, 413);
  }
  if (spec.kind === 'video' && bytes.byteLength > 15 * 1024 * 1024) {
    return jsonResponse({ error: 'Videos must be 15MB or smaller.' }, 413);
  }
  if (spec.kind === 'document' && bytes.byteLength > 15 * 1024 * 1024) {
    return jsonResponse({ error: 'PDF documents must be 15MB or smaller.' }, 413);
  }
  if (spec.kind === 'audio' && bytes.byteLength > 25 * 1024 * 1024) {
    return jsonResponse({ error: 'Audio files must be 25MB or smaller.' }, 413);
  }

  if (!matchesMediaSignature(bytes, contentType)) {
    return jsonResponse({ error: 'File contents do not match the declared file format.' }, 400);
  }

  const filename = `med_${crypto.randomUUID()}.${spec.ext}`;
  await env.MEDIA_BUCKET.put(filename, bytes, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
      contentDisposition: 'inline',
    },
  });

  return jsonResponse(
    {
      url: `/uploads/${filename}`,
      type: spec.kind,
      mimeType: contentType,
      sizeBytes: bytes.byteLength,
    },
    201,
  );
}

export async function handleR2MediaGet(
  request: Request,
  env: UniLinkWorkerEnv,
  filename: string,
): Promise<Response> {
  if (!SAFE_UPLOAD_FILENAME.test(filename)) {
    return jsonResponse({ error: 'Invalid media filename.' }, 400);
  }

  const rangeHeader = request.headers.get('range');
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const fallbackMime = EXT_TO_MIME[ext] ?? 'application/octet-stream';

  if (rangeHeader) {
    const head = await env.MEDIA_BUCKET.head(filename);
    if (!head) {
      return jsonResponse({ error: 'Media file not found.' }, 404);
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${head.size}` },
      });
    }

    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(Number(match[2]), head.size - 1) : head.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= head.size) {
      return new Response(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${head.size}` },
      });
    }

    const length = end - start + 1;
    const obj = await env.MEDIA_BUCKET.get(filename, { range: { offset: start, length } });
    if (!obj) {
      return jsonResponse({ error: 'Media file not found.' }, 404);
    }

    return new Response(obj.body, {
      status: 206,
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? fallbackMime,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${head.size}`,
        'Content-Length': String(length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const obj = await env.MEDIA_BUCKET.get(filename);
  if (!obj) {
    return jsonResponse({ error: 'Media file not found.' }, 404);
  }

  return new Response(obj.body, {
    status: 200,
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? fallbackMime,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(obj.size),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
