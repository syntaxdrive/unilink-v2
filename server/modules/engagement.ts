import { Router } from 'express';
import crypto from 'node:crypto';
import type {
  ChallengeView,
  PodcastCreatorRequestView,
  PodcastView,
  StoryChapterView,
  StoryNodeView,
  StoryView,
} from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import type { RealtimeHub } from '../ws/hub.ts';

function generateCampusToneWavBuffer(freqHz = 261.63, durationSeconds = 6): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSeconds;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const envelope = Math.min(1, t * 4) * Math.min(1, (durationSeconds - t) * 4);
    const chord =
      0.5 * Math.sin(2 * Math.PI * freqHz * t) +
      0.3 * Math.sin(2 * Math.PI * (freqHz * 1.25) * t) +
      0.2 * Math.sin(2 * Math.PI * (freqHz * 1.5) * t);
    const sample = Math.max(-1, Math.min(1, chord * envelope * 0.28));
    buffer.writeInt16LE(Math.floor(sample * 32767), 44 + i * 2);
  }
  return buffer;
}

export function createEngagementRouter(store: DatabaseStore, hub?: RealtimeHub): Router {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  const isPodcastApproved = (req: AuthenticatedRequest): boolean => {
    if (!req.auth) return false;
    if (['university_admin', 'super_admin'].includes(req.auth.role)) return true;
    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    return Boolean(profile?.isPodcastCreator);
  };

  // ---------------- STORYMODE ----------------
  router.get('/stories', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const stories: StoryView[] = store.data.stories.map((s) => {
      const progress = viewerId
        ? store.data.storyProgress.find((p) => p.storyId === s.id && p.userId === viewerId)
        : null;
      return {
        id: s.id,
        universityId: s.universityId,
        author: store.buildPublicProfile(s.authorId, viewerId)!,
        title: s.title,
        synopsis: s.synopsis,
        genre: s.genre,
        storyType: s.storyType ?? 'interactive',
        coverUrl: s.coverUrl,
        chapters: s.chapters,
        nodes: s.nodes,
        startNodeId: s.startNodeId,
        likeCount: store.data.storyLikes.filter((l) => l.storyId === s.id).length,
        userLiked: viewerId ? store.data.storyLikes.some((l) => l.storyId === s.id && l.userId === viewerId) : false,
        commentCount: store.data.storyComments.filter((c) => c.storyId === s.id).length,
        currentProgressNodeId: progress?.currentNodeId ?? null,
        createdAt: s.createdAt,
      };
    });
    res.json({ stories });
  });

  router.post('/stories', requireAuth, rateLimit(12, 60_000), async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 100);
    const synopsis = sanitizeString(req.body?.synopsis, 400);
    const genre = sanitizeString(req.body?.genre, 40) || 'Campus Fiction';
    const storyType: 'interactive' | 'static' = req.body?.storyType === 'static' ? 'static' : 'interactive';
    const coverUrl =
      typeof req.body?.coverUrl === 'string' && isSafeHttpOrAssetUrl(req.body.coverUrl)
        ? req.body.coverUrl
        : '/src/assets/images/storymode_campus_night_1797010984447.jpg';

    if (!title || !synopsis) {
      res.status(400).json({ error: 'Story title and synopsis are required.' });
      return;
    }

    const storyId = `sty_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    // Rich StoryMode Studio builder format (scenes / nodes map)
    if (req.body?.nodes && typeof req.body.nodes === 'object' && !Array.isArray(req.body.nodes)) {
      const rawNodes = req.body.nodes as Record<string, Partial<StoryNodeView>>;
      const cleanNodes: Record<string, StoryNodeView> = {};
      const nodeEntries = Object.entries(rawNodes).slice(0, 20);

      for (const [key, n] of nodeEntries) {
        const nodeId = sanitizeString(n?.id || key, 40);
        const nodeTitle = sanitizeString(n?.title, 100);
        const narrative = sanitizeString(n?.narrative, 2000);
        if (!nodeId || !nodeTitle || !narrative) continue;
        const imageUrl =
          typeof n?.imageUrl === 'string' && isSafeHttpOrAssetUrl(n.imageUrl) ? n.imageUrl : null;
        const rawChoices = Array.isArray(n?.choices) ? n.choices.slice(0, 5) : [];
        const choices = rawChoices
          .map((c, idx) => ({
            id: sanitizeString(c?.id, 32) || `c_${nodeId}_${idx + 1}`,
            label: sanitizeString(c?.label, 120),
            nextNodeId: sanitizeString(c?.nextNodeId, 40),
          }))
          .filter((c) => c.label && c.nextNodeId);

        cleanNodes[nodeId] = {
          id: nodeId,
          chapterId: sanitizeString(n?.chapterId, 40) || 'chap_1',
          title: nodeTitle,
          narrative,
          imageUrl,
          isEnding: Boolean(n?.isEnding) || choices.length === 0,
          choices,
        };
      }

      const nodeKeys = Object.keys(cleanNodes);
      if (nodeKeys.length === 0) {
        res.status(400).json({ error: 'Add at least one scene with title and narrative text.' });
        return;
      }

      const startNodeId = cleanNodes[req.body?.startNodeId] ? req.body.startNodeId : nodeKeys[0];
      const rawChapters = Array.isArray(req.body?.chapters) ? (req.body.chapters as Partial<StoryChapterView>[]) : [];
      const chapters: StoryChapterView[] =
        rawChapters.length > 0
          ? rawChapters.slice(0, 12).map((ch, idx) => ({
              id: sanitizeString(ch?.id, 40) || `chap_${idx + 1}`,
              order: Number(ch?.order) || idx + 1,
              title: sanitizeString(ch?.title, 100) || `Scene ${idx + 1}`,
              summary: sanitizeString(ch?.summary, 180) || synopsis,
              entryNodeId: cleanNodes[ch?.entryNodeId ?? ''] ? String(ch.entryNodeId) : startNodeId,
            }))
          : [{ id: 'chap_1', order: 1, title: 'Chapter 1', summary: synopsis, entryNodeId: startNodeId }];

      store.data.stories.unshift({
        id: storyId,
        universityId: req.auth!.universityId,
        authorId: req.auth!.sub,
        title,
        synopsis,
        genre,
        storyType,
        coverUrl,
        startNodeId,
        chapters,
        nodes: cleanNodes,
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      await store.commit();
      res.status(201).json({ ok: true, id: storyId });
      return;
    }

    // Backwards-compatible quick two-branch format
    const openingNarrative = sanitizeString(req.body?.openingNarrative, 1500);
    const choiceALabel = sanitizeString(req.body?.choiceALabel, 100) || 'Take the bold path';
    const outcomeANarrative = sanitizeString(req.body?.outcomeANarrative, 1500);
    const choiceBLabel = sanitizeString(req.body?.choiceBLabel, 100) || 'Investigate quietly';
    const outcomeBNarrative = sanitizeString(req.body?.outcomeBNarrative, 1500);

    if (!openingNarrative || !outcomeANarrative || !outcomeBNarrative) {
      res.status(400).json({ error: 'Story title, synopsis, opening scene, and scenes are required.' });
      return;
    }

    store.data.stories.unshift({
      id: storyId,
      universityId: req.auth!.universityId,
      authorId: req.auth!.sub,
      title,
      synopsis,
      genre,
      storyType,
      coverUrl,
      startNodeId: 'node_1',
      chapters: [
        { id: 'chap_1', order: 1, title: 'Chapter 1: Opening', summary: synopsis, entryNodeId: 'node_1' },
        { id: 'chap_2', order: 2, title: 'Chapter 2: Consequence', summary: 'Branching ending', entryNodeId: 'node_2a' },
      ],
      nodes: {
        node_1: {
          id: 'node_1',
          chapterId: 'chap_1',
          title: 'Chapter 1',
          narrative: openingNarrative,
          isEnding: false,
          choices: [
            { id: 'c_a', label: choiceALabel, nextNodeId: 'node_2a' },
            { id: 'c_b', label: choiceBLabel, nextNodeId: 'node_2b' },
          ],
        },
        node_2a: {
          id: 'node_2a',
          chapterId: 'chap_2',
          title: choiceALabel,
          narrative: outcomeANarrative,
          isEnding: true,
          choices: [],
        },
        node_2b: {
          id: 'node_2b',
          chapterId: 'chap_2',
          title: choiceBLabel,
          narrative: outcomeBNarrative,
          isEnding: true,
          choices: [],
        },
      },
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await store.commit();
    res.status(201).json({ ok: true, id: storyId });
  });

  router.post('/stories/:id/progress', requireAuth, async (req: AuthenticatedRequest, res) => {
    const nodeId = sanitizeString(req.body?.nodeId, 64);
    const story = store.data.stories.find((s) => s.id === req.params.id);
    if (!story || !story.nodes[nodeId]) {
      res.status(404).json({ error: 'Story node not found.' });
      return;
    }
    const existing = store.data.storyProgress.find(
      (p) => p.storyId === story.id && p.userId === req.auth!.sub,
    );
    const nowIso = new Date().toISOString();
    if (existing) {
      existing.currentNodeId = nodeId;
      existing.updatedAt = nowIso;
    } else {
      store.data.storyProgress.push({
        id: `sp_${crypto.randomUUID().slice(0, 8)}`,
        storyId: story.id,
        userId: req.auth!.sub,
        currentNodeId: nodeId,
        updatedAt: nowIso,
      });
    }
    await store.commit();
    res.json({ ok: true, currentNodeId: nodeId });
  });

  router.post('/stories/:id/like', requireAuth, async (req: AuthenticatedRequest, res) => {
    const idx = store.data.storyLikes.findIndex(
      (l) => l.storyId === req.params.id && l.userId === req.auth!.sub,
    );
    if (idx >= 0) store.data.storyLikes.splice(idx, 1);
    else {
      store.data.storyLikes.push({
        id: `slk_${crypto.randomUUID().slice(0, 8)}`,
        storyId: req.params.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ ok: true });
  });

  router.get('/stories/:id/comments', optionalAuth, (req: AuthenticatedRequest, res) => {
    const comments = store.data.storyComments
      .filter((c) => c.storyId === req.params.id)
      .map((c) => ({
        id: c.id,
        author: store.buildPublicProfile(c.authorId, req.auth?.sub),
        content: c.content,
        createdAt: c.createdAt,
      }));
    res.json({ comments });
  });

  router.post('/stories/:id/comments', requireAuth, async (req: AuthenticatedRequest, res) => {
    const content = sanitizeString(req.body?.content, 600);
    if (!content) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }
    store.data.storyComments.push({
      id: `sc_${crypto.randomUUID().slice(0, 8)}`,
      storyId: req.params.id,
      authorId: req.auth!.sub,
      content,
      createdAt: new Date().toISOString(),
    });
    await store.commit();
    res.status(201).json({ ok: true });
  });

  // ---------------- PODCASTS & AUDIO ----------------
  router.get('/podcasts', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';

    const podcasts: PodcastView[] = store.data.podcasts
      .filter((p) => !q || `${p.title} ${p.description} ${p.category}`.toLowerCase().includes(q))
      .map((p) => {
        const episodes = store.data.podcastEpisodes
          .filter((e) => e.podcastId === p.id)
          .sort((a, b) => a.episodeNumber - b.episodeNumber)
          .map((e) => {
            const prog = viewerId
              ? store.data.episodeProgress.find((pr) => pr.episodeId === e.id && pr.userId === viewerId)
              : null;
            return {
              ...e,
              likeCount: store.data.episodeLikes.filter((l) => l.episodeId === e.id).length,
              userLiked: viewerId
                ? store.data.episodeLikes.some((l) => l.episodeId === e.id && l.userId === viewerId)
                : false,
              progressSeconds: prog?.progressSeconds ?? 0,
            };
          });
        return {
          id: p.id,
          universityId: p.universityId,
          creator: store.buildPublicProfile(p.creatorId, viewerId)!,
          title: p.title,
          description: p.description,
          category: p.category,
          coverUrl: p.coverUrl,
          episodes,
          createdAt: p.createdAt,
        };
      });

    res.json({ podcasts });
  });

  router.get('/podcasts/sample-audio/:id', (req, res) => {
    const freq = req.params.id.endsWith('2') ? 293.66 : 261.63;
    const wav = generateCampusToneWavBuffer(freq, 18);
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(wav.length));
    res.setHeader('Accept-Ranges', 'bytes');
    res.send(wav);
  });

  // ---------------- PODCAST CREATOR APPROVAL & HOSTING ----------------
  router.get('/podcasts/creator-request', requireAuth, (req: AuthenticatedRequest, res) => {
    const approved = isPodcastApproved(req);
    const latest = store.data.podcastCreatorRequests
      .filter((r) => r.userId === req.auth!.sub)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const uni = store.data.universities.find((u) => u.id === req.auth!.universityId);

    const latestRequest: PodcastCreatorRequestView | null = latest
      ? {
          id: latest.id,
          userId: latest.userId,
          userName: profile?.displayName ?? 'Student',
          userHandle: profile?.handle ?? 'student',
          universityId: latest.universityId,
          universityShortName: uni?.shortName ?? 'Campus',
          showConcept: latest.showConcept,
          sampleTopic: latest.sampleTopic,
          category: latest.category,
          status: latest.status,
          createdAt: latest.createdAt,
          updatedAt: latest.updatedAt,
        }
      : null;

    res.json({ approved, latestRequest });
  });

  router.post('/podcasts/creator-request', requireAuth, rateLimit(5, 60_000), async (req: AuthenticatedRequest, res) => {
    if (isPodcastApproved(req)) {
      res.status(409).json({ error: 'You are already approved to create and host podcasts.' });
      return;
    }

    const existingPending = store.data.podcastCreatorRequests.find(
      (r) => r.userId === req.auth!.sub && r.status === 'pending',
    );
    if (existingPending) {
      res.status(409).json({ error: 'Your podcast creator request is already pending admin review.' });
      return;
    }

    const showConcept = sanitizeString(req.body?.showConcept, 300);
    const sampleTopic = sanitizeString(req.body?.sampleTopic, 140);
    const category = sanitizeString(req.body?.category, 50) || 'Campus Talk';

    if (showConcept.length < 10 || !sampleTopic) {
      res.status(400).json({ error: 'Please describe your podcast concept (10+ chars) and sample topic.' });
      return;
    }

    const id = `pcr_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    store.data.podcastCreatorRequests.unshift({
      id,
      userId: req.auth!.sub,
      universityId: req.auth!.universityId,
      showConcept,
      sampleTopic,
      category,
      status: 'pending',
      reviewedBy: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const uni = store.data.universities.find((u) => u.id === req.auth!.universityId);

    // Notify campus & super admins
    for (const adminUser of store.data.users) {
      if (
        adminUser.role === 'super_admin' ||
        (['moderator', 'university_admin'].includes(adminUser.role) && adminUser.universityId === req.auth!.universityId)
      ) {
        const notif = store.createNotification({
          userId: adminUser.id,
          type: 'podcast',
          title: `Podcast Creator request from ${profile?.displayName ?? 'a student'}`,
          body: `${sampleTopic} — ${showConcept.slice(0, 80)}`,
          targetTab: 'admin',
          targetId: id,
        });
        if (notif && hub) hub.emitToUser(adminUser.id, { type: 'notification:new', notification: notif });
      }
    }

    await store.commit();
    res.status(201).json({
      request: {
        id,
        userId: req.auth!.sub,
        userName: profile?.displayName ?? 'Student',
        userHandle: profile?.handle ?? 'student',
        universityId: req.auth!.universityId,
        universityShortName: uni?.shortName ?? 'Campus',
        showConcept,
        sampleTopic,
        category,
        status: 'pending',
        createdAt: nowIso,
        updatedAt: nowIso,
      } satisfies PodcastCreatorRequestView,
    });
  });

  router.post('/podcasts', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!isPodcastApproved(req)) {
      res.status(403).json({
        error: 'Podcast Creator access requires admin approval. Submit a creator request in the Podcast Studio first.',
      });
      return;
    }

    const title = sanitizeString(req.body?.title, 100);
    const description = sanitizeString(req.body?.description, 400);
    const category = sanitizeString(req.body?.category, 50) || 'Campus Talk';
    const episodeTitle = sanitizeString(req.body?.episodeTitle, 120);
    const episodeDescription = sanitizeString(req.body?.episodeDescription, 400);
    const coverUrl =
      typeof req.body?.coverUrl === 'string' && isSafeHttpOrAssetUrl(req.body.coverUrl)
        ? req.body.coverUrl
        : '/src/assets/images/podcast_campus_studio_1797010985001.jpg';
    const audioUrlInput =
      typeof req.body?.audioUrl === 'string' && isSafeHttpOrAssetUrl(req.body.audioUrl) ? req.body.audioUrl : '';
    const durationSeconds = Math.max(5, Math.min(7200, Math.round(Number(req.body?.durationSeconds) || 18)));

    if (!title || !description || !episodeTitle) {
      res.status(400).json({ error: 'Podcast title, description, and first episode title are required.' });
      return;
    }

    const podcastId = `pod_${crypto.randomUUID().slice(0, 10)}`;
    const episodeId = `ep_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    store.data.podcasts.unshift({
      id: podcastId,
      universityId: req.auth!.universityId,
      creatorId: req.auth!.sub,
      title,
      description,
      category,
      coverUrl,
      createdAt: nowIso,
    });

    store.data.podcastEpisodes.push({
      id: episodeId,
      podcastId,
      title: episodeTitle,
      description: episodeDescription || description,
      audioUrl: audioUrlInput || `/api/podcasts/sample-audio/${episodeId}`,
      durationSeconds,
      episodeNumber: 1,
      publishedAt: nowIso,
    });

    await store.commit();
    res.status(201).json({ ok: true, podcastId });
  });

  router.post('/podcasts/:id/episodes', requireAuth, async (req: AuthenticatedRequest, res) => {
    if (!isPodcastApproved(req)) {
      res.status(403).json({ error: 'Podcast Creator approval required.' });
      return;
    }
    const podcast = store.data.podcasts.find((p) => p.id === req.params.id);
    if (!podcast) {
      res.status(404).json({ error: 'Podcast show not found.' });
      return;
    }
    const isAdmin = ['university_admin', 'super_admin'].includes(req.auth!.role);
    if (podcast.creatorId !== req.auth!.sub && !isAdmin) {
      res.status(403).json({ error: 'You can only add episodes to your own podcast shows.' });
      return;
    }

    const title = sanitizeString(req.body?.title, 120);
    const description = sanitizeString(req.body?.description, 500);
    const audioUrl =
      typeof req.body?.audioUrl === 'string' && isSafeHttpOrAssetUrl(req.body.audioUrl) ? req.body.audioUrl : '';
    const durationSeconds = Math.max(5, Math.min(7200, Math.round(Number(req.body?.durationSeconds) || 18)));

    if (!title) {
      res.status(400).json({ error: 'Episode title is required.' });
      return;
    }

    const existingCount = store.data.podcastEpisodes.filter((e) => e.podcastId === podcast.id).length;
    const episodeId = `ep_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();

    const record = {
      id: episodeId,
      podcastId: podcast.id,
      title,
      description: description || podcast.description,
      audioUrl: audioUrl || `/api/podcasts/sample-audio/${episodeId}`,
      durationSeconds,
      episodeNumber: existingCount + 1,
      publishedAt: nowIso,
    };

    store.data.podcastEpisodes.push(record);
    await store.commit();
    res.status(201).json({
      episode: {
        ...record,
        likeCount: 0,
        userLiked: false,
        progressSeconds: 0,
      },
    });
  });

  router.post('/podcasts/episodes/:id/progress', requireAuth, async (req: AuthenticatedRequest, res) => {
    const progressSeconds = Math.max(0, Math.round(Number(req.body?.progressSeconds) || 0));
    const existing = store.data.episodeProgress.find(
      (p) => p.episodeId === req.params.id && p.userId === req.auth!.sub,
    );
    const nowIso = new Date().toISOString();
    if (existing) {
      existing.progressSeconds = progressSeconds;
      existing.updatedAt = nowIso;
    } else {
      store.data.episodeProgress.push({
        id: `epr_${crypto.randomUUID().slice(0, 8)}`,
        episodeId: req.params.id,
        userId: req.auth!.sub,
        progressSeconds,
        updatedAt: nowIso,
      });
    }
    await store.commit();
    res.json({ ok: true });
  });

  router.post('/podcasts/episodes/:id/like', requireAuth, async (req: AuthenticatedRequest, res) => {
    const idx = store.data.episodeLikes.findIndex(
      (l) => l.episodeId === req.params.id && l.userId === req.auth!.sub,
    );
    if (idx >= 0) store.data.episodeLikes.splice(idx, 1);
    else {
      store.data.episodeLikes.push({
        id: `epl_${crypto.randomUUID().slice(0, 8)}`,
        episodeId: req.params.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ ok: true });
  });

  // ---------------- CAMPUS CHALLENGES ----------------
  router.get('/challenges', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const challenges: ChallengeView[] = store.data.challenges.map((c) => {
      const subs = store.data.challengeSubmissions
        .filter((s) => s.challengeId === c.id && !s.deletedAt)
        .map((s) => {
          const votes = store.data.challengeVotes.filter((v) => v.submissionId === s.id);
          return {
            id: s.id,
            challengeId: s.challengeId,
            author: store.buildPublicProfile(s.authorId, viewerId)!,
            title: s.title,
            summary: s.summary,
            linkUrl: s.linkUrl,
            voteCount: votes.length,
            userVoted: viewerId ? votes.some((v) => v.userId === viewerId) : false,
            createdAt: s.createdAt,
          };
        })
        .sort((a, b) => b.voteCount - a.voteCount);

      return {
        id: c.id,
        universityId: c.universityId,
        creator: store.buildPublicProfile(c.creatorId, viewerId)!,
        title: c.title,
        description: c.description,
        category: c.category,
        prizeLabel: c.prizeLabel,
        bannerUrl: c.bannerUrl,
        deadlineAt: c.deadlineAt,
        status: new Date(c.deadlineAt).getTime() <= Date.now() ? 'closed' : c.status,
        submissions: subs,
        userHasSubmitted: viewerId ? subs.some((s) => s.author.id === viewerId) : false,
        createdAt: c.createdAt,
      };
    });
    res.json({ challenges });
  });

  router.post('/challenges', requireAuth, async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 120);
    const description = sanitizeString(req.body?.description, 800);
    const category = sanitizeString(req.body?.category, 60) || 'Innovation';
    const prizeLabel = sanitizeString(req.body?.prizeLabel, 100) || 'Campus Recognition Badge';
    const deadlineAt = sanitizeString(req.body?.deadlineAt, 40) || new Date(Date.now() + 14 * 86400_000).toISOString();

    if (!title || description.length < 10) {
      res.status(400).json({ error: 'Challenge title and description (10+ chars) required.' });
      return;
    }

    const id = `chl_${crypto.randomUUID().slice(0, 10)}`;
    store.data.challenges.unshift({
      id,
      universityId: req.auth!.universityId,
      creatorId: req.auth!.sub,
      title,
      description,
      category,
      prizeLabel,
      bannerUrl: '/src/assets/images/challenge_hackathon_hall_1797010985233.jpg',
      deadlineAt,
      status: 'open',
      createdAt: new Date().toISOString(),
    });
    await store.commit();
    res.status(201).json({ ok: true, id });
  });

  router.post('/challenges/:id/submit', requireAuth, async (req: AuthenticatedRequest, res) => {
    const challenge = store.data.challenges.find((c) => c.id === req.params.id);
    if (!challenge || challenge.status === 'closed' || new Date(challenge.deadlineAt).getTime() <= Date.now()) {
      res.status(400).json({ error: 'This challenge is closed for new submissions.' });
      return;
    }

    const duplicate = store.data.challengeSubmissions.some(
      (s) => s.challengeId === challenge.id && s.authorId === req.auth!.sub && !s.deletedAt,
    );
    if (duplicate) {
      res.status(409).json({ error: 'You have already submitted an entry to this challenge.' });
      return;
    }

    const title = sanitizeString(req.body?.title, 120);
    const summary = sanitizeString(req.body?.summary, 600);
    const linkUrl = sanitizeString(req.body?.linkUrl, 300);

    if (!title || summary.length < 10 || (linkUrl && !isSafeHttpOrAssetUrl(linkUrl))) {
      res.status(400).json({ error: 'Entry title, summary (10+ chars), and valid link required.' });
      return;
    }

    store.data.challengeSubmissions.push({
      id: `sub_${crypto.randomUUID().slice(0, 10)}`,
      challengeId: challenge.id,
      authorId: req.auth!.sub,
      title,
      summary,
      linkUrl,
      deletedAt: null,
      createdAt: new Date().toISOString(),
    });
    await store.commit();
    res.status(201).json({ ok: true });
  });

  router.post('/challenges/:id/vote', requireAuth, async (req: AuthenticatedRequest, res) => {
    const submissionId = sanitizeString(req.body?.submissionId, 64);
    const submission = store.data.challengeSubmissions.find(
      (s) => s.id === submissionId && s.challengeId === req.params.id && !s.deletedAt,
    );
    if (!submission) {
      res.status(404).json({ error: 'Challenge entry not found.' });
      return;
    }
    if (submission.authorId === req.auth!.sub) {
      res.status(400).json({ error: 'You cannot vote for your own submission.' });
      return;
    }

    // Prevent duplicate votes per user per challenge
    const existingVote = store.data.challengeVotes.find(
      (v) => v.challengeId === req.params.id && v.userId === req.auth!.sub,
    );
    if (existingVote) {
      if (existingVote.submissionId === submissionId) {
        res.status(409).json({ error: 'You have already voted in this challenge.' });
        return;
      }
      existingVote.submissionId = submissionId;
    } else {
      store.data.challengeVotes.push({
        id: `vote_${crypto.randomUUID().slice(0, 8)}`,
        challengeId: req.params.id,
        submissionId,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }

    await store.commit();
    res.json({ ok: true });
  });

  return router;
}
