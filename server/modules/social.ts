import { Router } from 'express';
import crypto from 'node:crypto';
import type { PostCommentView, PostView, ReactionType } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import type { RealtimeHub } from '../ws/hub.ts';
import { recordHashtagInteraction } from './news.ts';

function extractHashtags(text: string): string[] {
  const matches = text.match(/#([a-zA-Z0-9_]{2,32})/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1))));
}

function extractMentions(text: string): string[] {
  const matches = text.match(/@([a-zA-Z0-9_]{2,32})/g) ?? [];
  return Array.from(new Set(matches.map((m) => m.slice(1))));
}

function projectPost(store: DatabaseStore, postId: string, viewerId?: string): PostView | null {
  const post = store.data.posts.find((p) => p.id === postId && !p.deletedAt);
  if (!post) return null;
  const author = store.buildPublicProfile(post.authorId, viewerId);
  if (!author) return null;

  // Deduplicate reactions per userId to guarantee exact reaction counts
  const reactionByUser = new Map<string, ReactionType>();
  for (const r of store.data.reactions) {
    if (r.postId === post.id) {
      reactionByUser.set(r.userId, r.type);
    }
  }
  const reactionCounts: Record<ReactionType, number> = {
    like: 0,
    celebrate: 0,
    insightful: 0,
    support: 0,
  };
  let userReaction: ReactionType | null = null;
  for (const [uid, rType] of reactionByUser.entries()) {
    reactionCounts[rType] += 1;
    if (viewerId && uid === viewerId) userReaction = rType;
  }

  const commentCount = store.data.comments.filter((c) => c.postId === post.id && !c.deletedAt).length;

  const uniqueReposts = new Map<string, string>();
  for (const rep of store.data.reposts) {
    if (rep.postId === post.id) {
      uniqueReposts.set(rep.userId, rep.createdAt);
    }
  }
  const repostCount = uniqueReposts.size;
  const userReposted = viewerId ? uniqueReposts.has(viewerId) : false;
  const userBookmarked = viewerId ? store.data.bookmarks.some((b) => b.postId === post.id && b.userId === viewerId) : false;

  const followingSet = new Set(
    viewerId ? store.data.follows.filter((f) => f.followerId === viewerId).map((f) => f.targetUserId) : [],
  );
  const repostedBy = Array.from(uniqueReposts.entries())
    .sort((a, b) => {
      const aFollowed = followingSet.has(a[0]) ? 1 : 0;
      const bFollowed = followingSet.has(b[0]) ? 1 : 0;
      if (aFollowed !== bFollowed) return bFollowed - aFollowed;
      return new Date(b[1]).getTime() - new Date(a[1]).getTime();
    })
    .slice(0, 3)
    .map(([uid]) => store.buildPublicProfile(uid, viewerId))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return {
    id: post.id,
    universityId: post.universityId,
    author,
    content: post.content,
    hashtags: post.hashtags,
    mentions: post.mentions,
    media: post.media,
    studyRoomId: post.studyRoomId ?? null,
    reactionCounts,
    totalReactions: reactionByUser.size,
    userReaction,
    commentCount,
    repostCount,
    shareCount: post.shareCount ?? 0,
    viewCount: post.viewCount ?? 0,
    userReposted,
    userBookmarked,
    repostedBy: repostedBy.length > 0 ? repostedBy : undefined,
    isEdited: post.isEdited,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

function notifyMentionedStudents(
  store: DatabaseStore,
  hub: RealtimeHub,
  actorId: string,
  handles: string[],
  excerpt: string,
  postId: string,
  excludeUserIds: Set<string> = new Set(),
) {
  const sender = store.data.userProfiles.find((p) => p.userId === actorId);
  for (const handle of handles) {
    const targetProfile = store.data.userProfiles.find((p) => p.handle.toLowerCase() === handle.toLowerCase());
    if (targetProfile && targetProfile.userId !== actorId && !excludeUserIds.has(targetProfile.userId)) {
      excludeUserIds.add(targetProfile.userId);
      const notif = store.createNotification({
        userId: targetProfile.userId,
        type: 'mention',
        title: `${sender?.displayName ?? 'A student'} tagged you`,
        body: excerpt.slice(0, 100),
        targetTab: 'home',
        targetId: postId,
      });
      if (notif) hub.emitToUser(targetProfile.userId, { type: 'notification:new', notification: notif });
    }
  }
}

export function createSocialRouter(store: DatabaseStore, hub: RealtimeHub): Router {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  // Academic & University directory
  router.get('/universities', (_req, res) => {
    res.json({
      universities: store.data.universities.filter((u) => u.isActive),
      faculties: store.data.faculties,
      departments: store.data.departments,
      programmes: store.data.programmes,
      courses: store.data.courses,
    });
  });

  // Feed & Posts (ranked with university affinity + recency + engagement)
  router.get('/posts', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const viewerUniversityId = req.auth?.universityId ?? (typeof req.query.universityId === 'string' ? req.query.universityId : 'uni_ui');
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const hashtag = typeof req.query.hashtag === 'string' ? req.query.hashtag.toLowerCase() : '';
    const search = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';
    const limit = Math.min(40, Math.max(1, Number(req.query.limit) || 20));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const followingSet = new Set(
      viewerId ? store.data.follows.filter((f) => f.followerId === viewerId).map((f) => f.targetUserId) : [],
    );

    let candidates = store.data.posts.filter((p) => !p.deletedAt);

    if (filter === 'campus') {
      candidates = candidates.filter((p) => p.universityId === viewerUniversityId);
    } else if (filter === 'following' && viewerId) {
      const repostedByFollowedIds = new Set(
        store.data.reposts.filter((r) => followingSet.has(r.userId)).map((r) => r.postId),
      );
      candidates = candidates.filter(
        (p) => followingSet.has(p.authorId) || p.authorId === viewerId || repostedByFollowedIds.has(p.id),
      );
    } else if (filter === 'bookmarks' && viewerId) {
      const bookmarkedIds = new Set(store.data.bookmarks.filter((b) => b.userId === viewerId).map((b) => b.postId));
      candidates = candidates.filter((p) => bookmarkedIds.has(p.id));
    } else if (filter === 'videos') {
      candidates = candidates.filter((p) => p.media.some((m) => m.type === 'video'));
    }

    if (hashtag) {
      candidates = candidates.filter((p) => p.hashtags.some((h) => h.toLowerCase() === hashtag));
    }

    if (search) {
      candidates = candidates.filter((p) => {
        const author = store.data.userProfiles.find((u) => u.userId === p.authorId);
        return (
          p.content.toLowerCase().includes(search) ||
          p.hashtags.some((h) => h.toLowerCase().includes(search)) ||
          (author?.displayName.toLowerCase().includes(search) ?? false)
        );
      });
    }

    // Feed ranking score: prioritizes user's university + followed students + fresh engagement
    const ranked = candidates
      .map((post) => {
        const ageHours = Math.max(0.5, (Date.now() - new Date(post.createdAt).getTime()) / 3_600_000);
        const sameUniBonus = post.universityId === viewerUniversityId ? 3.5 : 0;
        const followBonus = followingSet.has(post.authorId) ? 2.5 : 0;
        const engagement =
          store.data.reactions.filter((r) => r.postId === post.id).length * 0.6 +
          store.data.comments.filter((c) => c.postId === post.id && !c.deletedAt).length * 0.9 +
          store.data.reposts.filter((r) => r.postId === post.id).length * 0.7 +
          (post.shareCount ?? 0) * 0.3;
        const score = (sameUniBonus + followBonus + engagement + 4) / Math.pow(ageHours + 2, 0.75);
        return { post, score };
      })
      .sort((a, b) => b.score - a.score);

    const paged = ranked.slice(offset, offset + limit).map(({ post }) => projectPost(store, post.id, viewerId)).filter(Boolean);

    res.json({
      posts: paged,
      total: ranked.length,
      hasMore: offset + limit < ranked.length,
    });
  });

  // Trending spotlight post (highest engagement with gentle recency boost)
  router.get('/posts/trending', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const viewerUniversityId =
      req.auth?.universityId ?? (typeof req.query.universityId === 'string' ? req.query.universityId : '');

    const candidates = store.data.posts.filter((p) => !p.deletedAt);
    if (candidates.length === 0) {
      res.json({ post: null });
      return;
    }

    const scored = candidates
      .map((post) => {
        const reactions = store.data.reactions.filter((r) => r.postId === post.id).length;
        const comments = store.data.comments.filter((c) => c.postId === post.id && !c.deletedAt).length;
        const reposts = store.data.reposts.filter((r) => r.postId === post.id).length;
        const shares = post.shareCount ?? 0;
        const rawEngagement = reactions * 2 + comments * 3 + reposts * 2.5 + shares * 1.5;
        const ageHours = Math.max(1, (Date.now() - new Date(post.createdAt).getTime()) / 3_600_000);
        const recencyFactor = 1 / Math.pow(ageHours / 24 + 1, 0.35);
        const campusLift = viewerUniversityId && post.universityId === viewerUniversityId ? 1.15 : 1;
        return { post, score: (rawEngagement + 0.5) * recencyFactor * campusLift };
      })
      .sort((a, b) => b.score - a.score);

    const top = scored[0] ? projectPost(store, scored[0].post.id, viewerId) : null;
    res.json({ post: top });
  });

  router.get('/posts/:id', optionalAuth, (req: AuthenticatedRequest, res) => {
    const post = projectPost(store, req.params.id, req.auth?.sub);
    if (!post) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    res.json({ post });
  });

  router.post('/posts', requireAuth, rateLimit(20, 60_000), async (req: AuthenticatedRequest, res) => {
    const content = sanitizeString(req.body?.content, 1500);
    const rawMedia = Array.isArray(req.body?.media) ? req.body.media : [];
    const media = rawMedia
      .slice(0, 4)
      .filter((m: { url?: string; type?: string }) => m && typeof m.url === 'string' && isSafeHttpOrAssetUrl(m.url))
      .map((m: { url: string; type?: string; alt?: string }) => ({
        id: `med_${crypto.randomUUID().slice(0, 8)}`,
        type: m.type === 'video' ? ('video' as const) : ('image' as const),
        url: m.url,
        alt: sanitizeString(m.alt, 120) || 'Student post media',
      }));

    if (!content && media.length === 0) {
      res.status(400).json({ error: 'Post content or media attachment is required.' });
      return;
    }

    const rawStudyRoomId = sanitizeString(req.body?.studyRoomId, 64);
    const validStudyRoom =
      rawStudyRoomId && store.data.studyRooms.some((r) => r.id === rawStudyRoomId) ? rawStudyRoomId : null;

    const nowIso = new Date().toISOString();
    const postId = `post_${crypto.randomUUID().slice(0, 10)}`;
    const hashtags = extractHashtags(content);
    const mentions = extractMentions(content);

    store.data.posts.unshift({
      id: postId,
      universityId: req.auth!.universityId,
      authorId: req.auth!.sub,
      content,
      hashtags,
      mentions,
      media,
      studyRoomId: validStudyRoom,
      viewCount: 0,
      isEdited: false,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Notify mentioned handles
    notifyMentionedStudents(store, hub, req.auth!.sub, mentions, content, postId);

    await store.commit();
    res.status(201).json({ post: projectPost(store, postId, req.auth!.sub) });
  });

  router.patch('/posts/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    if (post.authorId !== req.auth!.sub) {
      res.status(403).json({ error: 'You can only edit your own posts.' });
      return;
    }
    const content = sanitizeString(req.body?.content, 1500);
    if (!content) {
      res.status(400).json({ error: 'Post content cannot be empty.' });
      return;
    }
    post.content = content;
    post.hashtags = extractHashtags(content);
    post.mentions = extractMentions(content);
    post.isEdited = true;
    post.updatedAt = new Date().toISOString();
    await store.commit();
    res.json({ post: projectPost(store, post.id, req.auth!.sub) });
  });

  router.delete('/posts/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const isAdminOrMod = ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    if (post.authorId !== req.auth!.sub && !isAdminOrMod) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    post.deletedAt = new Date().toISOString();
    await store.commit();
    res.json({ ok: true });
  });

  router.post('/posts/:id/react', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const type: ReactionType = ['like', 'celebrate', 'insightful', 'support'].includes(req.body?.type)
      ? req.body.type
      : 'like';

    const existingIndex = store.data.reactions.findIndex(
      (r) => r.postId === post.id && r.userId === req.auth!.sub,
    );

    if (existingIndex >= 0) {
      if (store.data.reactions[existingIndex].type === type) {
        store.data.reactions.splice(existingIndex, 1);
      } else {
        store.data.reactions[existingIndex].type = type;
      }
    } else {
      store.data.reactions.push({
        id: `rct_${crypto.randomUUID().slice(0, 8)}`,
        postId: post.id,
        userId: req.auth!.sub,
        type,
        createdAt: new Date().toISOString(),
      });
      if (post.authorId !== req.auth!.sub) {
        const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
        const notif = store.createNotification({
          userId: post.authorId,
          type: 'like',
          title: `${actor?.displayName ?? 'A student'} reacted to your post`,
          body: post.content.slice(0, 90),
          targetTab: 'home',
          targetId: post.id,
        });
        if (notif) hub.emitToUser(post.authorId, { type: 'notification:new', notification: notif });
      }
      recordHashtagInteraction(store, req.auth!.sub, post.hashtags, 'like');
    }

    await store.commit();
    res.json({ post: projectPost(store, post.id, req.auth!.sub) });
  });

  router.post('/posts/:id/repost', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const existingIdx = store.data.reposts.findIndex(
      (r) => r.postId === post.id && r.userId === req.auth!.sub,
    );
    if (existingIdx >= 0) {
      store.data.reposts.splice(existingIdx, 1);
    } else {
      store.data.reposts.push({
        id: `rep_${crypto.randomUUID().slice(0, 8)}`,
        postId: post.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
      if (post.authorId !== req.auth!.sub) {
        const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
        const notif = store.createNotification({
          userId: post.authorId,
          type: 'repost',
          title: `${actor?.displayName ?? 'A student'} reposted your update`,
          body: post.content.slice(0, 90),
          targetTab: 'home',
          targetId: post.id,
        });
        if (notif) hub.emitToUser(post.authorId, { type: 'notification:new', notification: notif });
      }
    }
    await store.commit();
    res.json({ post: projectPost(store, post.id, req.auth!.sub) });
  });

  router.post('/posts/:id/share', optionalAuth, rateLimit(30, 60_000), async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    post.shareCount = (post.shareCount ?? 0) + 1;
    await store.commit();
    res.json({ post: projectPost(store, post.id, req.auth?.sub) });
  });

  router.post('/posts/:id/view', optionalAuth, rateLimit(60, 60_000), async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    post.viewCount = (post.viewCount ?? 0) + 1;
    if (req.auth?.sub) {
      recordHashtagInteraction(store, req.auth.sub, post.hashtags, 'watch');
    }
    await store.commit();
    res.json({ ok: true, viewCount: post.viewCount });
  });

  router.post('/posts/:id/bookmark', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const existingIdx = store.data.bookmarks.findIndex(
      (b) => b.postId === post.id && b.userId === req.auth!.sub,
    );
    if (existingIdx >= 0) {
      store.data.bookmarks.splice(existingIdx, 1);
    } else {
      store.data.bookmarks.push({
        id: `bm_${crypto.randomUUID().slice(0, 8)}`,
        postId: post.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
      recordHashtagInteraction(store, req.auth!.sub, post.hashtags, 'like');
    }
    await store.commit();
    res.json({ post: projectPost(store, post.id, req.auth!.sub) });
  });

  router.get('/posts/:id/comments', optionalAuth, (req: AuthenticatedRequest, res) => {
    const comments: PostCommentView[] = store.data.comments
      .filter((c) => c.postId === req.params.id && !c.deletedAt)
      .map((c) => ({
        id: c.id,
        postId: c.postId,
        parentCommentId: c.parentCommentId,
        author: store.buildPublicProfile(c.authorId, req.auth?.sub)!,
        content: c.content,
        mentions: c.mentions ?? extractMentions(c.content),
        createdAt: c.createdAt,
      }))
      .filter((c) => Boolean(c.author));
    res.json({ comments });
  });

  router.post('/posts/:id/comments', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.id && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const content = sanitizeString(req.body?.content, 800);
    const parentCommentId = typeof req.body?.parentCommentId === 'string' ? req.body.parentCommentId : null;
    if (!content) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }

    const commentId = `cmt_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const mentions = extractMentions(content);

    store.data.comments.push({
      id: commentId,
      postId: post.id,
      parentCommentId,
      authorId: req.auth!.sub,
      content,
      mentions,
      deletedAt: null,
      createdAt: nowIso,
    });

    const notifiedIds = new Set<string>();
    if (post.authorId !== req.auth!.sub) {
      notifiedIds.add(post.authorId);
      const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
      const notif = store.createNotification({
        userId: post.authorId,
        type: 'comment',
        title: `${actor?.displayName ?? 'A student'} commented on your post`,
        body: content.slice(0, 100),
        targetTab: 'home',
        targetId: post.id,
      });
      if (notif) hub.emitToUser(post.authorId, { type: 'notification:new', notification: notif });
    }

    notifyMentionedStudents(store, hub, req.auth!.sub, mentions, content, post.id, notifiedIds);

    await store.commit();
    res.status(201).json({
      comment: {
        id: commentId,
        postId: post.id,
        parentCommentId,
        author: store.buildPublicProfile(req.auth!.sub, req.auth!.sub),
        content,
        mentions,
        createdAt: nowIso,
      },
      post: projectPost(store, post.id, req.auth!.sub),
    });
  });

  router.delete('/posts/:postId/comments/:commentId', requireAuth, async (req: AuthenticatedRequest, res) => {
    const post = store.data.posts.find((p) => p.id === req.params.postId && !p.deletedAt);
    if (!post) {
      res.status(404).json({ error: 'Post not found' });
      return;
    }
    const comment = store.data.comments.find(
      (c) => c.id === req.params.commentId && c.postId === post.id && !c.deletedAt,
    );
    if (!comment) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }
    const isAdminOrMod = ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    if (comment.authorId !== req.auth!.sub && post.authorId !== req.auth!.sub && !isAdminOrMod) {
      res.status(403).json({ error: 'You do not have permission to delete this comment.' });
      return;
    }
    comment.deletedAt = new Date().toISOString();
    await store.commit();
    res.json({ ok: true, post: projectPost(store, post.id, req.auth!.sub) });
  });

  // Student Connections & Discovery
  router.get('/students/discover', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : '';
    const facultyId = typeof req.query.facultyId === 'string' ? req.query.facultyId : '';
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : '';
    const interest = typeof req.query.interest === 'string' ? req.query.interest.toLowerCase().trim() : '';

    const viewerProfile = viewerId ? store.data.userProfiles.find((p) => p.userId === viewerId) : null;
    const viewerInterests = new Set((viewerProfile?.interests ?? []).map((i) => i.toLowerCase()));

    const students = store.data.users
      .filter((u) => !u.isSuspended && u.id !== viewerId)
      .map((u) => store.buildPublicProfile(u.id, viewerId))
      .filter((p): p is NonNullable<typeof p> => {
        if (!p) return false;
        if (universityId && p.universityId !== universityId) return false;
        if (facultyId && p.facultyId !== facultyId) return false;
        if (departmentId && p.departmentId !== departmentId) return false;
        if (interest && !p.interests.some((i) => i.toLowerCase().includes(interest))) return false;
        if (q) {
          const hay = `${p.displayName} ${p.handle} ${p.departmentName ?? ''} ${p.facultyName ?? ''} ${p.universityShortName ?? ''} ${p.interests.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aShared = a.interests.filter((i) => viewerInterests.has(i.toLowerCase())).length;
        const bShared = b.interests.filter((i) => viewerInterests.has(i.toLowerCase())).length;
        const aUni = viewerProfile && a.universityId === viewerProfile.universityId ? 1 : 0;
        const bUni = viewerProfile && b.universityId === viewerProfile.universityId ? 1 : 0;
        return bUni + bShared - (aUni + aShared);
      });

    // Pending incoming connection requests
    const incomingRequests = viewerId
      ? store.data.connections
          .filter((c) => c.recipientId === viewerId && c.status === 'pending')
          .map((c) => ({
            id: c.id,
            requester: store.buildPublicProfile(c.requesterId, viewerId),
            createdAt: c.createdAt,
          }))
          .filter((r) => Boolean(r.requester))
      : [];

    res.json({ students, incomingRequests });
  });

  router.post('/connections/follow', requireAuth, async (req: AuthenticatedRequest, res) => {
    const targetUserId = sanitizeString(req.body?.targetUserId, 64);
    if (!targetUserId || targetUserId === req.auth!.sub) {
      res.status(400).json({ error: 'Invalid target student.' });
      return;
    }
    const targetExists = store.data.users.some((u) => u.id === targetUserId && !u.isSuspended);
    if (!targetExists) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const idx = store.data.follows.findIndex(
      (f) => f.followerId === req.auth!.sub && f.targetUserId === targetUserId,
    );
    let following = false;
    if (idx >= 0) {
      store.data.follows.splice(idx, 1);
    } else {
      store.data.follows.push({
        id: `fol_${crypto.randomUUID().slice(0, 8)}`,
        followerId: req.auth!.sub,
        targetUserId,
        createdAt: new Date().toISOString(),
      });
      following = true;
      const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
      const notif = store.createNotification({
        userId: targetUserId,
        type: 'follow',
        title: `${actor?.displayName ?? 'A student'} started following you`,
        body: 'Connect on campus updates and study circles.',
        targetTab: 'explore',
        targetId: req.auth!.sub,
      });
      if (notif) hub.emitToUser(targetUserId, { type: 'notification:new', notification: notif });
    }

    await store.commit();
    res.json({ following, profile: store.buildPublicProfile(targetUserId, req.auth!.sub) });
  });

  router.post('/connections/request', requireAuth, async (req: AuthenticatedRequest, res) => {
    const targetUserId = sanitizeString(req.body?.targetUserId, 64);
    if (!targetUserId || targetUserId === req.auth!.sub) {
      res.status(400).json({ error: 'Invalid target student.' });
      return;
    }
    const existing = store.data.connections.find(
      (c) =>
        (c.requesterId === req.auth!.sub && c.recipientId === targetUserId) ||
        (c.requesterId === targetUserId && c.recipientId === req.auth!.sub),
    );
    if (existing) {
      res.json({ status: existing.status, profile: store.buildPublicProfile(targetUserId, req.auth!.sub) });
      return;
    }

    const nowIso = new Date().toISOString();
    store.data.connections.push({
      id: `conn_${crypto.randomUUID().slice(0, 8)}`,
      requesterId: req.auth!.sub,
      recipientId: targetUserId,
      status: 'pending',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const notif = store.createNotification({
      userId: targetUserId,
      type: 'connection',
      title: `Connection request from ${actor?.displayName ?? 'a student'}`,
      body: 'Accept to unlock direct peer study connections.',
      targetTab: 'explore',
      targetId: req.auth!.sub,
    });
    if (notif) hub.emitToUser(targetUserId, { type: 'notification:new', notification: notif });

    await store.commit();
    res.status(201).json({ status: 'pending', profile: store.buildPublicProfile(targetUserId, req.auth!.sub) });
  });

  router.post('/connections/respond', requireAuth, async (req: AuthenticatedRequest, res) => {
    const connectionId = sanitizeString(req.body?.connectionId, 64);
    const action = req.body?.action === 'accept' ? 'accepted' : 'declined';
    const conn = store.data.connections.find((c) => c.id === connectionId && c.recipientId === req.auth!.sub);
    if (!conn) {
      res.status(404).json({ error: 'Connection request not found.' });
      return;
    }
    conn.status = action;
    conn.updatedAt = new Date().toISOString();
    if (action === 'accepted') {
      const actor = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
      const notif = store.createNotification({
        userId: conn.requesterId,
        type: 'connection',
        title: `${actor?.displayName ?? 'A student'} accepted your connection request`,
        body: 'You are now connected on UniLink.',
        targetTab: 'explore',
        targetId: req.auth!.sub,
      });
      if (notif) hub.emitToUser(conn.requesterId, { type: 'notification:new', notification: notif });
    }
    await store.commit();
    res.json({ ok: true, status: action });
  });

  // Reporting endpoint across modules
  router.post('/reports', requireAuth, rateLimit(10, 60_000), async (req: AuthenticatedRequest, res) => {
    const targetType = req.body?.targetType;
    const targetId = sanitizeString(req.body?.targetId, 64);
    const reason = sanitizeString(req.body?.reason, 400);
    if (!['post', 'listing', 'user', 'challenge_submission'].includes(targetType) || !targetId || reason.length < 4) {
      res.status(400).json({ error: 'Valid report target and reason (4+ chars) required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    store.data.reports.unshift({
      id: `rep_${crypto.randomUUID().slice(0, 10)}`,
      universityId: req.auth!.universityId,
      reporterId: req.auth!.sub,
      targetType,
      targetId,
      reason,
      status: 'open',
      resolvedBy: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await store.commit();
    res.status(201).json({ ok: true });
  });

  return router;
}
