import { Router } from 'express';
import crypto from 'node:crypto';
import type { StudyRoomDoc, StudyRoomStroke, StudyRoomView, StudyTool } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import type { RealtimeHub } from '../ws/hub.ts';

function projectStudyRoom(store: DatabaseStore, id: string, viewerId?: string): StudyRoomView | null {
  const room = store.data.studyRooms.find((r) => r.id === id);
  if (!room) return null;
  const creator = store.buildPublicProfile(room.creatorId, viewerId);
  if (!creator) return null;
  const uni = store.data.universities.find((u) => u.id === room.universityId);
  const members = room.memberIds
    .map((mid) => store.buildPublicProfile(mid, viewerId))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return {
    id: room.id,
    universityId: room.universityId,
    universityShortName: uni?.shortName,
    creator,
    title: room.title,
    courseCode: room.courseCode,
    description: room.description,
    isPublic: room.isPublic,
    members,
    invitedUserIds: room.invitedUserIds,
    whiteboardStrokes: room.whiteboardStrokes,
    documents: room.documents,
    voiceNotes: room.voiceNotes,
    messages: room.messages,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

export function createStudyRoomsRouter(store: DatabaseStore, hub: RealtimeHub): Router {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  router.get('/study-rooms', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const rooms = store.data.studyRooms
      .filter((r) => {
        if (r.isPublic) return true;
        if (!viewerId) return false;
        return r.memberIds.includes(viewerId) || r.invitedUserIds.includes(viewerId) || r.creatorId === viewerId;
      })
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((r) => projectStudyRoom(store, r.id, viewerId))
      .filter((r): r is StudyRoomView => Boolean(r));

    res.json({ rooms });
  });

  router.post('/study-rooms', requireAuth, rateLimit(15, 60_000), async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 100);
    const courseCode = sanitizeString(req.body?.courseCode, 24).toUpperCase() || 'GENERAL';
    const description = sanitizeString(req.body?.description, 400);
    const isPublic = req.body?.isPublic !== false;
    const invitedUserIds: string[] = Array.isArray(req.body?.invitedUserIds)
      ? Array.from(
          new Set(
            req.body.invitedUserIds
              .map((id: unknown) => sanitizeString(id, 64))
              .filter((id: string) => id && id !== req.auth!.sub),
          ),
        )
      : [];

    if (!title) {
      res.status(400).json({ error: 'Study room title is required.' });
      return;
    }

    const id = `room_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);

    store.data.studyRooms.unshift({
      id,
      universityId: req.auth!.universityId,
      creatorId: req.auth!.sub,
      title,
      courseCode,
      description: description || 'Collaborative whiteboard, shared notes, voice recaps, and study group chat.',
      isPublic,
      memberIds: [req.auth!.sub],
      invitedUserIds,
      whiteboardStrokes: [],
      documents: [
        {
          id: `doc_${crypto.randomUUID().slice(0, 8)}`,
          title: `${courseCode} Shared Study Scratchpad`,
          content: 'Write collaborative formulas, exam outlines, and definitions here. Changes sync and persist offline.',
          updatedBy: req.auth!.sub,
          updatedByName: actor?.displayName ?? 'Student',
          updatedAt: nowIso,
        },
      ],
      voiceNotes: [],
      messages: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    for (const targetId of invitedUserIds) {
      const exists = store.data.users.some((u) => u.id === targetId && !u.isSuspended);
      if (!exists) continue;
      const notif = store.createNotification({
        userId: targetId,
        type: 'study_room',
        title: `${actor?.displayName ?? 'A classmate'} invited you to ${title}`,
        body: `Join the ${courseCode} collaborative whiteboard & voice note room.`,
        targetTab: 'study_room',
        targetId: id,
      });
      if (notif) hub.emitToUser(targetId, { type: 'notification:new', notification: notif });
    }

    await store.commit();
    res.status(201).json({ room: projectStudyRoom(store, id, req.auth!.sub) });
  });

  router.get('/study-rooms/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Study room not found.' });
      return;
    }

    const isAllowed =
      room.isPublic ||
      room.creatorId === req.auth!.sub ||
      room.memberIds.includes(req.auth!.sub) ||
      room.invitedUserIds.includes(req.auth!.sub);

    if (!isAllowed) {
      res.status(403).json({ error: 'This study room is private. Ask the creator for an invite.' });
      return;
    }

    // Auto-admit invited or link-joining students cleanly
    if (!room.memberIds.includes(req.auth!.sub)) {
      room.memberIds.push(req.auth!.sub);
      room.updatedAt = new Date().toISOString();
      await store.commit();
    }

    res.json({ room: projectStudyRoom(store, room.id, req.auth!.sub) });
  });

  router.post('/study-rooms/:id/invite', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room) {
      res.status(404).json({ error: 'Study room not found.' });
      return;
    }
    if (!room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join the study room before inviting classmates.' });
      return;
    }

    const userIds: string[] = Array.isArray(req.body?.userIds)
      ? req.body.userIds.map((id: unknown) => sanitizeString(id, 64)).filter(Boolean)
      : [];
    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);

    for (const targetId of userIds) {
      if (targetId === req.auth!.sub) continue;
      if (!store.data.users.some((u) => u.id === targetId && !u.isSuspended)) continue;
      if (!room.invitedUserIds.includes(targetId)) {
        room.invitedUserIds.push(targetId);
      }
      const notif = store.createNotification({
        userId: targetId,
        type: 'study_room',
        title: `${actor?.displayName ?? 'A classmate'} invited you to ${room.title}`,
        body: `Course: ${room.courseCode} · Tap to join the whiteboard and audio room.`,
        targetTab: 'study_room',
        targetId: room.id,
      });
      if (notif) hub.emitToUser(targetId, { type: 'notification:new', notification: notif });
    }

    room.updatedAt = new Date().toISOString();
    await store.commit();
    res.json({ room: projectStudyRoom(store, room.id, req.auth!.sub) });
  });

  router.post('/study-rooms/:id/whiteboard/strokes', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room || !room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join the study room to draw on the whiteboard.' });
      return;
    }

    const incoming = Array.isArray(req.body?.strokes) ? req.body.strokes : [];
    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const existingIds = new Set(room.whiteboardStrokes.map((s) => s.id));
    const added: StudyRoomStroke[] = [];

    for (const item of incoming.slice(0, 120)) {
      if (!item || typeof item.id !== 'string' || existingIds.has(item.id)) continue;
      const tool: StudyTool = ['pen', 'highlighter', 'eraser', 'rect', 'text'].includes(item.tool) ? item.tool : 'pen';
      const points = Array.isArray(item.points)
        ? item.points
            .slice(0, 400)
            .filter((pt: { x?: unknown; y?: unknown }) => Number.isFinite(pt?.x) && Number.isFinite(pt?.y))
            .map((pt: { x: number; y: number }) => ({ x: Number(pt.x), y: Number(pt.y) }))
        : [];
      if (points.length === 0) continue;

      const stroke: StudyRoomStroke = {
        id: sanitizeString(item.id, 64),
        tool,
        color: sanitizeString(item.color, 24) || '#171717',
        width: Math.min(28, Math.max(1, Number(item.width) || 3)),
        points,
        text: item.text ? sanitizeString(item.text, 240) : undefined,
        authorId: req.auth!.sub,
        authorName: actor?.displayName ?? 'Student',
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      };
      room.whiteboardStrokes.push(stroke);
      existingIds.add(stroke.id);
      added.push(stroke);
    }

    if (room.whiteboardStrokes.length > 1500) {
      room.whiteboardStrokes = room.whiteboardStrokes.slice(-1500);
    }
    room.updatedAt = new Date().toISOString();
    await store.commit();

    if (added.length > 0) {
      hub.emitToStudyRoom(
        room.id,
        { type: 'room:whiteboard:strokes', roomId: room.id, strokes: added },
        req.auth!.sub,
      );
    }

    res.json({ strokes: room.whiteboardStrokes });
  });

  router.post('/study-rooms/:id/whiteboard/clear', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room || !room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    room.whiteboardStrokes = [];
    room.updatedAt = new Date().toISOString();
    await store.commit();
    hub.emitToStudyRoom(room.id, { type: 'room:whiteboard:clear', roomId: room.id }, req.auth!.sub);
    res.json({ ok: true });
  });

  router.post('/study-rooms/:id/docs', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room || !room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join the study room to collaborate on documents.' });
      return;
    }

    const docId = sanitizeString(req.body?.id, 64) || `doc_${crypto.randomUUID().slice(0, 8)}`;
    const title = sanitizeString(req.body?.title, 100);
    const content = sanitizeString(req.body?.content, 10000);
    const fileUrl =
      typeof req.body?.fileUrl === 'string' && isSafeHttpOrAssetUrl(req.body.fileUrl) ? req.body.fileUrl : null;
    const fileName = fileUrl ? sanitizeString(req.body?.fileName, 100) || 'Study Document' : null;

    if (!title) {
      res.status(400).json({ error: 'Document title is required.' });
      return;
    }

    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const nowIso = new Date().toISOString();
    const existing = room.documents.find((d) => d.id === docId);

    const doc: StudyRoomDoc = existing
      ? Object.assign(existing, {
          title,
          content,
          fileUrl: fileUrl ?? existing.fileUrl ?? null,
          fileName: fileName ?? existing.fileName ?? null,
          updatedBy: req.auth!.sub,
          updatedByName: actor?.displayName ?? 'Student',
          updatedAt: nowIso,
        })
      : {
          id: docId,
          title,
          content,
          fileUrl,
          fileName,
          updatedBy: req.auth!.sub,
          updatedByName: actor?.displayName ?? 'Student',
          updatedAt: nowIso,
        };

    if (!existing) {
      room.documents.unshift(doc);
    }

    room.updatedAt = nowIso;
    await store.commit();
    hub.emitToStudyRoom(room.id, { type: 'room:doc:updated', roomId: room.id, doc }, req.auth!.sub);
    res.json({ doc, documents: room.documents });
  });

  router.post('/study-rooms/:id/voicenotes', requireAuth, async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room || !room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join the study room to share voice notes.' });
      return;
    }

    const title = sanitizeString(req.body?.title, 100) || 'Study Voice Note';
    const audioUrl = typeof req.body?.audioUrl === 'string' && isSafeHttpOrAssetUrl(req.body.audioUrl) ? req.body.audioUrl : '';
    const durationSeconds = Math.max(1, Math.min(3600, Math.round(Number(req.body?.durationSeconds) || 5)));

    if (!audioUrl) {
      res.status(400).json({ error: 'Valid voice note audio URL is required.' });
      return;
    }

    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const voiceNote = {
      id: `vn_${crypto.randomUUID().slice(0, 10)}`,
      title,
      audioUrl,
      durationSeconds,
      authorId: req.auth!.sub,
      authorName: actor?.displayName ?? 'Student',
      createdAt: new Date().toISOString(),
    };

    room.voiceNotes.unshift(voiceNote);
    room.updatedAt = voiceNote.createdAt;
    await store.commit();
    hub.emitToStudyRoom(room.id, { type: 'room:voicenote:added', roomId: room.id, voiceNote }, req.auth!.sub);
    res.status(201).json({ voiceNote });
  });

  router.post('/study-rooms/:id/chat', requireAuth, rateLimit(40, 60_000), async (req: AuthenticatedRequest, res) => {
    const room = store.data.studyRooms.find((r) => r.id === req.params.id);
    if (!room || !room.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join the study room to send messages.' });
      return;
    }

    const content = sanitizeString(req.body?.content, 1000);
    if (!content) {
      res.status(400).json({ error: 'Message content is required.' });
      return;
    }

    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const message = {
      id: `rmsg_${crypto.randomUUID().slice(0, 10)}`,
      senderId: req.auth!.sub,
      senderName: actor?.displayName ?? 'Student',
      senderAvatar: actor?.avatarUrl ?? '',
      content,
      createdAt: new Date().toISOString(),
    };

    room.messages.push(message);
    if (room.messages.length > 300) {
      room.messages = room.messages.slice(-300);
    }
    room.updatedAt = message.createdAt;
    await store.commit();
    hub.emitToStudyRoom(room.id, { type: 'room:chat:message', roomId: room.id, message }, req.auth!.sub);
    res.status(201).json({ message });
  });

  return router;
}
