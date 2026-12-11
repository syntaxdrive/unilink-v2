import { Router } from 'express';
import crypto from 'node:crypto';
import type { ConversationView, MessageView } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import type { RealtimeHub } from '../ws/hub.ts';

function projectMessage(store: DatabaseStore, msgId: string): MessageView | null {
  const m = store.data.messages.find((x) => x.id === msgId);
  if (!m) return null;
  const sender = store.data.userProfiles.find((p) => p.userId === m.senderId);
  return {
    id: m.id,
    conversationId: m.conversationId,
    senderId: m.senderId,
    senderName: sender?.displayName ?? 'Student',
    senderAvatar: sender?.avatarUrl ?? '',
    content: m.deletedAt ? 'Message deleted' : m.content,
    attachmentUrl: m.deletedAt ? null : m.attachmentUrl,
    attachmentName: m.deletedAt ? null : m.attachmentName,
    readByUserIds: m.readByUserIds,
    deletedAt: m.deletedAt,
    createdAt: m.createdAt,
  };
}

function projectConversation(store: DatabaseStore, convId: string, viewerId: string): ConversationView | null {
  const conv = store.data.conversations.find((c) => c.id === convId);
  if (!conv) return null;
  const participantRows = store.data.conversationParticipants.filter((p) => p.conversationId === convId);
  const viewerRow = participantRows.find((p) => p.userId === viewerId);
  if (!viewerRow) return null;

  const participants = participantRows
    .map((p) => ({
      user: store.buildPublicProfile(p.userId, viewerId)!,
      role: p.role,
      lastReadAt: p.lastReadAt,
    }))
    .filter((p) => Boolean(p.user));

  const convMessages = store.data.messages
    .filter((m) => m.conversationId === convId)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const lastMessage = convMessages.length > 0 ? projectMessage(store, convMessages[convMessages.length - 1].id) : null;
  const unreadCount = convMessages.filter(
    (m) => m.senderId !== viewerId && !m.deletedAt && !m.readByUserIds.includes(viewerId),
  ).length;

  let displayTitle = conv.title;
  if (conv.type === 'direct') {
    const other = participants.find((p) => p.user.id !== viewerId);
    if (other) displayTitle = other.user.displayName;
  }

  return {
    id: conv.id,
    type: conv.type,
    title: displayTitle,
    universityId: conv.universityId,
    participants,
    lastMessage,
    unreadCount,
    updatedAt: conv.updatedAt,
  };
}

export function createMessagingRouter(store: DatabaseStore, hub: RealtimeHub): Router {
  const router = Router();
  const { requireAuth } = createAuthMiddleware(store);

  router.get('/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
    const convIds = store.data.conversationParticipants
      .filter((p) => p.userId === req.auth!.sub)
      .map((p) => p.conversationId);

    const conversations = convIds
      .map((id) => projectConversation(store, id, req.auth!.sub))
      .filter((c): c is ConversationView => Boolean(c))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    res.json({ conversations });
  });

  router.post('/conversations', requireAuth, async (req: AuthenticatedRequest, res) => {
    const type = req.body?.type === 'group' ? 'group' : 'direct';
    const rawParticipantIds: string[] = Array.isArray(req.body?.participantIds)
      ? req.body.participantIds.map((id: unknown) => sanitizeString(id, 64)).filter(Boolean)
      : [];
    const uniqueOtherIds = Array.from(new Set(rawParticipantIds)).filter((id) => id !== req.auth!.sub);

    if (uniqueOtherIds.length === 0) {
      res.status(400).json({ error: 'Select at least one student to start a conversation.' });
      return;
    }

    for (const pid of uniqueOtherIds) {
      const exists = store.data.users.some((u) => u.id === pid && !u.isSuspended);
      if (!exists) {
        res.status(404).json({ error: 'One or more selected students were not found.' });
        return;
      }
    }

    // Reuse existing 1-to-1 conversation if present
    if (type === 'direct' && uniqueOtherIds.length === 1) {
      const targetId = uniqueOtherIds[0];
      const existing = store.data.conversations.find((c) => {
        if (c.type !== 'direct') return false;
        const memberIds = store.data.conversationParticipants
          .filter((p) => p.conversationId === c.id)
          .map((p) => p.userId);
        return memberIds.length === 2 && memberIds.includes(req.auth!.sub) && memberIds.includes(targetId);
      });
      if (existing) {
        res.json({ conversation: projectConversation(store, existing.id, req.auth!.sub) });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const convId = `conv_${crypto.randomUUID().slice(0, 10)}`;
    const title =
      type === 'group'
        ? sanitizeString(req.body?.title, 80) || 'Campus Study Group'
        : 'Direct Message';

    store.data.conversations.push({
      id: convId,
      type,
      title,
      universityId: req.auth!.universityId,
      createdBy: req.auth!.sub,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    store.data.conversationParticipants.push({
      id: `cp_${crypto.randomUUID().slice(0, 8)}`,
      conversationId: convId,
      userId: req.auth!.sub,
      role: 'admin',
      lastReadAt: nowIso,
      joinedAt: nowIso,
    });

    for (const pid of uniqueOtherIds.slice(0, 25)) {
      store.data.conversationParticipants.push({
        id: `cp_${crypto.randomUUID().slice(0, 8)}`,
        conversationId: convId,
        userId: pid,
        role: 'member',
        lastReadAt: null,
        joinedAt: nowIso,
      });
    }

    await store.commit();
    res.status(201).json({ conversation: projectConversation(store, convId, req.auth!.sub) });
  });

  router.get('/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const isMember = store.data.conversationParticipants.some(
      (p) => p.conversationId === req.params.id && p.userId === req.auth!.sub,
    );
    if (!isMember) {
      res.status(403).json({ error: 'Access denied: you do not belong to this conversation.' });
      return;
    }

    const messages = store.data.messages
      .filter((m) => m.conversationId === req.params.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map((m) => projectMessage(store, m.id))
      .filter(Boolean);

    res.json({ messages });
  });

  router.post('/conversations/:id/messages', requireAuth, rateLimit(40, 60_000), async (req: AuthenticatedRequest, res) => {
    const conv = store.data.conversations.find((c) => c.id === req.params.id);
    if (!conv) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const isMember = store.data.conversationParticipants.some(
      (p) => p.conversationId === conv.id && p.userId === req.auth!.sub,
    );
    if (!isMember) {
      res.status(403).json({ error: 'Access denied: you do not belong to this conversation.' });
      return;
    }

    const content = sanitizeString(req.body?.content, 1500);
    const attachmentUrl =
      typeof req.body?.attachmentUrl === 'string' && isSafeHttpOrAssetUrl(req.body.attachmentUrl)
        ? req.body.attachmentUrl
        : null;
    const attachmentName = attachmentUrl ? sanitizeString(req.body?.attachmentName, 80) || 'Attachment' : null;

    if (!content && !attachmentUrl) {
      res.status(400).json({ error: 'Message content or attachment is required.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const msgId = `msg_${crypto.randomUUID().slice(0, 10)}`;

    store.data.messages.push({
      id: msgId,
      conversationId: conv.id,
      senderId: req.auth!.sub,
      content,
      attachmentUrl,
      attachmentName,
      readByUserIds: [req.auth!.sub],
      deletedAt: null,
      createdAt: nowIso,
    });
    conv.updatedAt = nowIso;

    const view = projectMessage(store, msgId)!;
    hub.emitToConversation(conv.id, { type: 'message:new', conversationId: conv.id, message: view });

    const sender = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const otherMembers = store.data.conversationParticipants.filter(
      (p) => p.conversationId === conv.id && p.userId !== req.auth!.sub,
    );
    for (const member of otherMembers) {
      const notif = store.createNotification({
        userId: member.userId,
        type: 'message',
        title: `New message from ${sender?.displayName ?? 'Student'}`,
        body: content ? content.slice(0, 100) : 'Sent an attachment',
        targetTab: 'messages',
        targetId: conv.id,
      });
      if (notif) hub.emitToUser(member.userId, { type: 'notification:new', notification: notif });
    }

    await store.commit();
    res.status(201).json({ message: view });
  });

  router.post('/conversations/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const participant = store.data.conversationParticipants.find(
      (p) => p.conversationId === req.params.id && p.userId === req.auth!.sub,
    );
    if (!participant) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const nowIso = new Date().toISOString();
    participant.lastReadAt = nowIso;
    let changed = false;
    for (const m of store.data.messages) {
      if (m.conversationId === req.params.id && !m.readByUserIds.includes(req.auth!.sub)) {
        m.readByUserIds.push(req.auth!.sub);
        changed = true;
      }
    }
    if (changed) {
      hub.emitToConversation(req.params.id, {
        type: 'message:read',
        conversationId: req.params.id,
        userId: req.auth!.sub,
      });
    }
    await store.commit();
    res.json({ ok: true });
  });

  router.delete('/messages/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const msg = store.data.messages.find((m) => m.id === req.params.id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }
    if (msg.senderId !== req.auth!.sub) {
      res.status(403).json({ error: 'You can only delete your own messages.' });
      return;
    }
    msg.deletedAt = new Date().toISOString();
    await store.commit();
    hub.emitToConversation(msg.conversationId, {
      type: 'message:deleted',
      conversationId: msg.conversationId,
      messageId: msg.id,
    });
    res.json({ ok: true });
  });

  // Notifications & Preferences
  router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
    const items = store.data.notifications
      .filter((n) => n.userId === req.auth!.sub)
      .slice(0, 60);
    const unreadCount = items.filter((n) => !n.isRead).length;
    const prefRow = store.data.notificationPreferences.find((p) => p.userId === req.auth!.sub);
    res.json({
      notifications: items,
      unreadCount,
      preferences: prefRow?.prefs ?? {
        social: true,
        messages: true,
        marketplace: true,
        events: true,
        challenges: true,
      },
    });
  });

  router.post('/notifications/read-all', requireAuth, async (req: AuthenticatedRequest, res) => {
    for (const n of store.data.notifications) {
      if (n.userId === req.auth!.sub) n.isRead = true;
    }
    await store.commit();
    res.json({ ok: true });
  });

  router.patch('/notifications/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
    const n = store.data.notifications.find((x) => x.id === req.params.id && x.userId === req.auth!.sub);
    if (!n) {
      res.status(404).json({ error: 'Notification not found' });
      return;
    }
    n.isRead = true;
    await store.commit();
    res.json({ ok: true });
  });

  router.put('/notifications/preferences', requireAuth, async (req: AuthenticatedRequest, res) => {
    const prefs = {
      social: Boolean(req.body?.social),
      messages: Boolean(req.body?.messages),
      marketplace: Boolean(req.body?.marketplace),
      events: Boolean(req.body?.events),
      challenges: Boolean(req.body?.challenges),
    };
    const existing = store.data.notificationPreferences.find((p) => p.userId === req.auth!.sub);
    const nowIso = new Date().toISOString();
    if (existing) {
      existing.prefs = prefs;
      existing.updatedAt = nowIso;
    } else {
      store.data.notificationPreferences.push({
        userId: req.auth!.sub,
        prefs,
        updatedAt: nowIso,
      });
    }
    await store.commit();
    res.json({ preferences: prefs });
  });

  return router;
}
