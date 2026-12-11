import { Router } from 'express';
import crypto from 'node:crypto';
import type { CommunityCategory, CommunityPostView, CommunityView } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';

function projectCommunityPost(store: DatabaseStore, id: string, viewerId?: string): CommunityPostView | null {
  const row = store.data.communityPosts.find((p) => p.id === id);
  if (!row) return null;
  const author = store.buildPublicProfile(row.authorId, viewerId);
  if (!author) return null;
  return {
    id: row.id,
    communityId: row.communityId,
    author,
    content: row.content,
    attachmentUrl: row.attachmentUrl ?? null,
    attachmentName: row.attachmentName ?? null,
    isPinned: row.isPinned,
    createdAt: row.createdAt,
  };
}

function projectCommunity(store: DatabaseStore, id: string, viewerId?: string): CommunityView | null {
  const c = store.data.communities.find((x) => x.id === id);
  if (!c) return null;
  const creator = store.buildPublicProfile(c.creatorId, viewerId);
  if (!creator) return null;
  const uni = store.data.universities.find((u) => u.id === c.universityId);
  const dept = c.departmentId ? store.data.departments.find((d) => d.id === c.departmentId) : null;

  const recentPosts = store.data.communityPosts
    .filter((p) => p.communityId === c.id)
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    })
    .slice(0, 12)
    .map((p) => projectCommunityPost(store, p.id, viewerId))
    .filter((p): p is CommunityPostView => Boolean(p));

  return {
    id: c.id,
    universityId: c.universityId,
    universityShortName: uni?.shortName,
    departmentId: c.departmentId ?? null,
    departmentName: dept?.name,
    name: c.name,
    slug: c.slug,
    category: c.category,
    description: c.description,
    coverUrl: c.coverUrl,
    creator,
    memberCount: c.memberIds.length,
    isMember: viewerId ? c.memberIds.includes(viewerId) : false,
    isCreator: viewerId ? c.creatorId === viewerId : false,
    recentPosts,
    createdAt: c.createdAt,
  };
}

export function createCommunitiesRouter(store: DatabaseStore): Router {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  router.get('/communities', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : '';
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';

    const communities = store.data.communities
      .filter((c) => (!category || c.category === category))
      .filter((c) => (!universityId || c.universityId === universityId))
      .filter((c) => (!q || `${c.name} ${c.description}`.toLowerCase().includes(q)))
      .map((c) => projectCommunity(store, c.id, viewerId))
      .filter((c): c is CommunityView => Boolean(c))
      .sort((a, b) => {
        if (a.isMember !== b.isMember) return a.isMember ? -1 : 1;
        return b.memberCount - a.memberCount;
      });

    res.json({ communities });
  });

  router.post('/communities', requireAuth, rateLimit(10, 60_000), async (req: AuthenticatedRequest, res) => {
    const name = sanitizeString(req.body?.name, 90);
    const description = sanitizeString(req.body?.description, 500);
    const category: CommunityCategory = ['departmental', 'faculty', 'club', 'study_group'].includes(req.body?.category)
      ? req.body.category
      : 'departmental';
    const departmentId = sanitizeString(req.body?.departmentId, 64) || null;
    const coverUrl =
      typeof req.body?.coverUrl === 'string' && isSafeHttpOrAssetUrl(req.body.coverUrl)
        ? req.body.coverUrl
        : '/src/assets/images/unilink_campus_hero_1797010984133.jpg';

    if (!name || description.length < 10) {
      res.status(400).json({ error: 'Community name and description (10+ characters) are required.' });
      return;
    }

    const id = `comm_${crypto.randomUUID().slice(0, 10)}`;
    const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${id.slice(-4)}`;

    store.data.communities.unshift({
      id,
      universityId: req.auth!.universityId,
      departmentId,
      name,
      slug,
      category,
      description,
      coverUrl,
      creatorId: req.auth!.sub,
      memberIds: [req.auth!.sub],
      createdAt: new Date().toISOString(),
    });

    await store.commit();
    res.status(201).json({ community: projectCommunity(store, id, req.auth!.sub) });
  });

  router.post('/communities/:id/join', requireAuth, async (req: AuthenticatedRequest, res) => {
    const comm = store.data.communities.find((c) => c.id === req.params.id);
    if (!comm) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }

    const idx = comm.memberIds.indexOf(req.auth!.sub);
    if (idx >= 0) {
      if (comm.creatorId === req.auth!.sub) {
        res.status(400).json({ error: 'Community creators remain members of their group.' });
        return;
      }
      comm.memberIds.splice(idx, 1);
    } else {
      comm.memberIds.push(req.auth!.sub);
    }

    await store.commit();
    res.json({ community: projectCommunity(store, comm.id, req.auth!.sub) });
  });

  router.post('/communities/:id/posts', requireAuth, rateLimit(25, 60_000), async (req: AuthenticatedRequest, res) => {
    const comm = store.data.communities.find((c) => c.id === req.params.id);
    if (!comm) {
      res.status(404).json({ error: 'Community not found.' });
      return;
    }
    if (!comm.memberIds.includes(req.auth!.sub)) {
      res.status(403).json({ error: 'Join this community before posting updates.' });
      return;
    }

    const content = sanitizeString(req.body?.content, 1200);
    const attachmentUrl =
      typeof req.body?.attachmentUrl === 'string' && isSafeHttpOrAssetUrl(req.body.attachmentUrl)
        ? req.body.attachmentUrl
        : null;
    const attachmentName = attachmentUrl ? sanitizeString(req.body?.attachmentName, 80) || 'Attachment' : null;
    const isAdminOrCreator =
      comm.creatorId === req.auth!.sub || ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    const isPinned = Boolean(req.body?.isPinned && isAdminOrCreator);

    if (!content && !attachmentUrl) {
      res.status(400).json({ error: 'Post content or attachment is required.' });
      return;
    }

    const postId = `cpost_${crypto.randomUUID().slice(0, 10)}`;
    store.data.communityPosts.unshift({
      id: postId,
      communityId: comm.id,
      authorId: req.auth!.sub,
      content,
      attachmentUrl,
      attachmentName,
      isPinned,
      createdAt: new Date().toISOString(),
    });

    await store.commit();
    res.status(201).json({
      post: projectCommunityPost(store, postId, req.auth!.sub),
      community: projectCommunity(store, comm.id, req.auth!.sub),
    });
  });

  router.patch('/communities/:communityId/posts/:postId/pin', requireAuth, async (req: AuthenticatedRequest, res) => {
    const comm = store.data.communities.find((c) => c.id === req.params.communityId);
    const post = store.data.communityPosts.find(
      (p) => p.id === req.params.postId && p.communityId === req.params.communityId,
    );
    if (!comm || !post) {
      res.status(404).json({ error: 'Community post not found.' });
      return;
    }
    const canPin =
      comm.creatorId === req.auth!.sub || ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    if (!canPin) {
      res.status(403).json({ error: 'Only community creators or moderators can pin posts.' });
      return;
    }
    post.isPinned = !post.isPinned;
    await store.commit();
    res.json({ community: projectCommunity(store, comm.id, req.auth!.sub) });
  });

  return router;
}
