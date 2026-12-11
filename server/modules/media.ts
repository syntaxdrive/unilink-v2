import express, { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseStore } from '../db/store.ts';
import { createAuthMiddleware, rateLimit, type AuthenticatedRequest } from '../middleware/security.ts';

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

export function resolveUploadsDir(): string {
  const customDir = process.env.UNILINK_DATA_DIR?.trim();
  const baseDir = customDir ? path.resolve(customDir) : path.resolve(process.cwd(), '.data');
  return path.join(baseDir, 'uploads');
}

function matchesMediaSignature(buf: Buffer, mimeType: string): boolean {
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
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime' || mimeType === 'audio/mp4' || mimeType === 'audio/x-m4a') {
    return buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm' || mimeType === 'audio/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  if (mimeType === 'audio/wav' || mimeType === 'audio/x-wav') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE';
  }
  if (mimeType === 'audio/ogg') {
    return buf.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (mimeType === 'audio/mpeg' || mimeType === 'audio/mp3') {
    const isId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33;
    const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
    return isId3 || isFrameSync;
  }
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  return false;
}

export function createMediaRouter(store: DatabaseStore, customUploadsDir?: string): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(store);
  const uploadsDir = path.resolve(customUploadsDir ?? resolveUploadsDir());

  router.post(
    '/api/media/upload',
    requireAuth,
    rateLimit(25, 60_000),
    express.raw({
      type: Object.keys(ALLOWED_MEDIA_TYPES),
      limit: '25mb',
    }),
    async (req: AuthenticatedRequest, res) => {
      const contentType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      const spec = ALLOWED_MEDIA_TYPES[contentType];
      if (!spec) {
        res.status(415).json({ error: 'Unsupported media type. Use PNG, JPEG, WebP, MP4, WebM, MOV, MP3, M4A, WAV, OGG, or PDF.' });
        return;
      }

      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Empty media file.' });
        return;
      }

      if (spec.kind === 'image' && req.body.length > 5 * 1024 * 1024) {
        res.status(413).json({ error: 'Images must be 5MB or smaller.' });
        return;
      }
      if (spec.kind === 'video' && req.body.length > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'Videos must be 15MB or smaller.' });
        return;
      }
      if (spec.kind === 'document' && req.body.length > 15 * 1024 * 1024) {
        res.status(413).json({ error: 'PDF documents must be 15MB or smaller.' });
        return;
      }
      if (spec.kind === 'audio' && req.body.length > 25 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio files must be 25MB or smaller.' });
        return;
      }

      if (!matchesMediaSignature(req.body, contentType)) {
        res.status(400).json({ error: 'File contents do not match the declared file format.' });
        return;
      }

      await fs.promises.mkdir(uploadsDir, { recursive: true });
      const filename = `med_${crypto.randomUUID()}.${spec.ext}`;
      const targetPath = path.resolve(uploadsDir, filename);
      if (!targetPath.startsWith(uploadsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid upload path.' });
        return;
      }

      const tmpPath = `${targetPath}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmpPath, req.body);
      await fs.promises.rename(tmpPath, targetPath);

      res.status(201).json({
        url: `/uploads/${filename}`,
        type: spec.kind,
        mimeType: contentType,
        sizeBytes: req.body.length,
      });
    },
  );

  // Supports HTTP Range (206 Partial Content) required for mobile iOS Safari & Android video/audio playback
  router.get('/uploads/:filename', async (req, res) => {
    const filename = req.params.filename;
    if (!SAFE_UPLOAD_FILENAME.test(filename)) {
      res.status(400).json({ error: 'Invalid media filename.' });
      return;
    }

    const resolvedPath = path.resolve(uploadsDir, filename);
    if (!resolvedPath.startsWith(uploadsDir + path.sep)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(resolvedPath);
    } catch {
      res.status(404).json({ error: 'Media file not found.' });
      return;
    }

    const ext = path.extname(filename).slice(1).toLowerCase();
    const mimeType = EXT_TO_MIME[ext] ?? 'application/octet-stream';
    const fileSize = stat.size;
    const range = req.headers.range;

    res.setHeader('Content-Type', mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= fileSize) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));
      fs.createReadStream(resolvedPath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(resolvedPath).pipe(res);
  });

  return router;
}
