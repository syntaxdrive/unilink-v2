import { Router } from 'express';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  AcademicResourceView,
  CampusEventView,
  MarketplaceListingView,
  OpportunityView,
} from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  rateLimit,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';

function projectListing(store: DatabaseStore, id: string, viewerId?: string): MarketplaceListingView | null {
  const row = store.data.marketplaceListings.find((l) => l.id === id && !l.deletedAt);
  if (!row) return null;
  const seller = store.buildPublicProfile(row.sellerId, viewerId);
  if (!seller) return null;
  const uni = store.data.universities.find((u) => u.id === row.universityId);
  const cat = store.data.marketplaceCategories.find((c) => c.id === row.categoryId);
  const isExpired = new Date(row.expiresAt).getTime() <= Date.now();
  return {
    id: row.id,
    universityId: row.universityId,
    universityShortName: uni?.shortName,
    seller,
    categoryId: row.categoryId,
    categoryName: cat?.name ?? 'General',
    title: row.title,
    description: row.description,
    priceNgn: row.priceNgn,
    condition: row.condition,
    campusLocation: row.campusLocation,
    imageUrl: row.imageUrl,
    status: isExpired && row.status === 'active' ? 'expired' : row.status,
    expiresAt: row.expiresAt,
    isSaved: viewerId ? store.data.savedListings.some((s) => s.listingId === row.id && s.userId === viewerId) : false,
    createdAt: row.createdAt,
  };
}

function projectResource(store: DatabaseStore, id: string, viewerId?: string): AcademicResourceView | null {
  const r = store.data.academicResources.find((x) => x.id === id && !x.deletedAt);
  if (!r) return null;
  const uploader = store.buildPublicProfile(r.uploaderId, viewerId);
  if (!uploader) return null;
  const uni = store.data.universities.find((u) => u.id === r.universityId);
  const fac = store.data.faculties.find((f) => f.id === r.facultyId);
  const dept = store.data.departments.find((d) => d.id === r.departmentId);
  const ratings = store.data.resourceRatings.filter((x) => x.resourceId === r.id);
  const avg = ratings.length > 0 ? ratings.reduce((acc, cur) => acc + cur.rating, 0) / ratings.length : 0;
  const userRatingRow = viewerId ? ratings.find((x) => x.userId === viewerId) : null;

  return {
    id: r.id,
    universityId: r.universityId,
    universityShortName: uni?.shortName,
    facultyId: r.facultyId,
    facultyName: fac?.name,
    departmentId: r.departmentId,
    departmentName: dept?.name,
    courseCode: r.courseCode,
    courseTitle: r.courseTitle,
    level: r.level,
    title: r.title,
    description: r.description,
    resourceType: r.resourceType,
    fileUrl: r.fileUrl,
    fileName: r.fileName ?? null,
    mimeType: r.mimeType ?? null,
    fileSizeKb: r.fileSizeKb,
    uploader,
    downloadCount: r.downloadCount,
    averageRating: Number(avg.toFixed(1)),
    ratingCount: ratings.length,
    userRating: userRatingRow?.rating ?? null,
    isBookmarked: viewerId ? store.data.resourceBookmarks.some((b) => b.resourceId === r.id && b.userId === viewerId) : false,
    createdAt: r.createdAt,
  };
}

export function createEcosystemRouter(store: DatabaseStore): Router {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  // ---------------- STUDENT MARKETPLACE ----------------
  router.get('/marketplace', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : '';
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : '';
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';
    const savedOnly = req.query.saved === 'true' && viewerId;

    const savedSet = new Set(
      viewerId ? store.data.savedListings.filter((s) => s.userId === viewerId).map((s) => s.listingId) : [],
    );

    const listings = store.data.marketplaceListings
      .filter((l) => !l.deletedAt && l.status !== 'removed')
      .filter((l) => (!universityId || l.universityId === universityId))
      .filter((l) => (!categoryId || l.categoryId === categoryId))
      .filter((l) => (!savedOnly || savedSet.has(l.id)))
      .filter((l) => {
        if (!q) return true;
        return `${l.title} ${l.description} ${l.campusLocation}`.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((l) => projectListing(store, l.id, viewerId))
      .filter(Boolean);

    res.json({
      categories: store.data.marketplaceCategories,
      listings,
    });
  });

  router.post('/marketplace', requireAuth, rateLimit(15, 60_000), async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 100);
    const description = sanitizeString(req.body?.description, 800);
    const categoryId = sanitizeString(req.body?.categoryId, 64);
    const priceNgn = Number(req.body?.priceNgn);
    const condition = ['new', 'fairly_used', 'used'].includes(req.body?.condition)
      ? req.body.condition
      : 'fairly_used';
    const campusLocation = sanitizeString(req.body?.campusLocation, 100);
    const imageUrl =
      typeof req.body?.imageUrl === 'string' && isSafeHttpOrAssetUrl(req.body.imageUrl)
        ? req.body.imageUrl
        : '/src/assets/images/marketplace_laptop_desk_1797010983880.jpg';

    if (!title || description.length < 10 || !Number.isFinite(priceNgn) || priceNgn < 0 || !campusLocation) {
      res.status(400).json({ error: 'Title, description (10+ chars), valid NGN price, and campus location are required.' });
      return;
    }

    const categoryExists = store.data.marketplaceCategories.some((c) => c.id === categoryId);
    if (!categoryExists) {
      res.status(400).json({ error: 'Select a valid marketplace category.' });
      return;
    }

    const id = `mkt_${crypto.randomUUID().slice(0, 10)}`;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 21 * 24 * 3600 * 1000).toISOString();

    store.data.marketplaceListings.unshift({
      id,
      universityId: req.auth!.universityId,
      sellerId: req.auth!.sub,
      categoryId,
      title,
      description,
      priceNgn: Math.round(priceNgn),
      condition,
      campusLocation,
      imageUrl,
      status: 'active',
      expiresAt,
      deletedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    await store.commit();
    res.status(201).json({ listing: projectListing(store, id, req.auth!.sub) });
  });

  router.patch('/marketplace/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const listing = store.data.marketplaceListings.find((l) => l.id === req.params.id && !l.deletedAt);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    if (listing.sellerId !== req.auth!.sub) {
      res.status(403).json({ error: 'You can only manage your own listings.' });
      return;
    }
    // Note: payment completion is intentionally NOT permitted without verified payment gateway confirmation
    if (['active', 'reserved', 'expired'].includes(req.body?.status)) {
      listing.status = req.body.status;
    }
    if (typeof req.body?.priceNgn === 'number' && req.body.priceNgn >= 0) {
      listing.priceNgn = Math.round(req.body.priceNgn);
    }
    listing.updatedAt = new Date().toISOString();
    await store.commit();
    res.json({ listing: projectListing(store, listing.id, req.auth!.sub) });
  });

  router.delete('/marketplace/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const listing = store.data.marketplaceListings.find((l) => l.id === req.params.id && !l.deletedAt);
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    const isMod = ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    if (listing.sellerId !== req.auth!.sub && !isMod) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    listing.deletedAt = new Date().toISOString();
    listing.status = 'removed';
    await store.commit();
    res.json({ ok: true });
  });

  router.post('/marketplace/:id/save', requireAuth, async (req: AuthenticatedRequest, res) => {
    const idx = store.data.savedListings.findIndex(
      (s) => s.listingId === req.params.id && s.userId === req.auth!.sub,
    );
    if (idx >= 0) {
      store.data.savedListings.splice(idx, 1);
    } else {
      store.data.savedListings.push({
        id: `sl_${crypto.randomUUID().slice(0, 8)}`,
        listingId: req.params.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ listing: projectListing(store, req.params.id, req.auth!.sub) });
  });

  // ---------------- ACADEMIC LIBRARY ----------------
  router.get('/library', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : '';
    const facultyId = typeof req.query.facultyId === 'string' ? req.query.facultyId : '';
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : '';
    const resourceType = typeof req.query.type === 'string' ? req.query.type : '';
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';

    const resources = store.data.academicResources
      .filter((r) => !r.deletedAt)
      .filter((r) => (!universityId || r.universityId === universityId))
      .filter((r) => (!facultyId || r.facultyId === facultyId))
      .filter((r) => (!departmentId || r.departmentId === departmentId))
      .filter((r) => (!resourceType || r.resourceType === resourceType))
      .filter((r) => {
        if (!q) return true;
        return `${r.title} ${r.courseCode} ${r.courseTitle} ${r.description}`.toLowerCase().includes(q);
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((r) => projectResource(store, r.id, viewerId))
      .filter(Boolean);

    res.json({ resources });
  });

  router.post('/library', requireAuth, rateLimit(15, 60_000), async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 120);
    const courseCode = sanitizeString(req.body?.courseCode, 20).toUpperCase();
    const courseTitle = sanitizeString(req.body?.courseTitle, 100);
    const description = sanitizeString(req.body?.description, 800);
    const resourceType = ['lecture_note', 'past_question', 'study_guide', 'textbook_summary'].includes(
      req.body?.resourceType,
    )
      ? req.body.resourceType
      : 'lecture_note';
    const level = Number(req.body?.level) || 200;

    const userProfile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const facultyId = sanitizeString(req.body?.facultyId, 64) || userProfile?.facultyId || 'fac_ui_sci';
    const departmentId = sanitizeString(req.body?.departmentId, 64) || userProfile?.departmentId || 'dept_ui_csc';

    if (!title || !courseCode || !courseTitle || description.length < 10) {
      res.status(400).json({ error: 'Title, course code, course title, and description (10+ chars) required.' });
      return;
    }

    const id = `res_${crypto.randomUUID().slice(0, 10)}`;
    const uploadedFileUrl =
      typeof req.body?.fileUrl === 'string' && isSafeHttpOrAssetUrl(req.body.fileUrl) ? req.body.fileUrl : '';
    const fileName = sanitizeString(req.body?.fileName, 160) || null;
    const mimeType = sanitizeString(req.body?.mimeType, 100) || null;
    const parsedSizeKb = Number(req.body?.fileSizeKb);
    const fileSizeKb =
      Number.isFinite(parsedSizeKb) && parsedSizeKb > 0
        ? Math.round(parsedSizeKb)
        : Math.max(24, Math.min(2400, Math.round(description.length * 0.45 + 48)));

    store.data.academicResources.unshift({
      id,
      universityId: req.auth!.universityId,
      facultyId,
      departmentId,
      courseCode,
      courseTitle,
      level,
      title,
      description,
      resourceType,
      fileUrl: uploadedFileUrl || `/api/library/download-pack/${id}`,
      fileName,
      mimeType,
      fileSizeKb,
      uploaderId: req.auth!.sub,
      downloadCount: 0,
      deletedAt: null,
      createdAt: new Date().toISOString(),
    });

    await store.commit();
    res.status(201).json({ resource: projectResource(store, id, req.auth!.sub) });
  });

  router.get('/library/download-pack/:id', async (req, res) => {
    const resource = store.data.academicResources.find((r) => r.id === req.params.id && !r.deletedAt);
    if (!resource) {
      res.status(404).json({ error: 'Academic resource not found.' });
      return;
    }
    resource.downloadCount += 1;
    await store.commit();

    const uni = store.data.universities.find((u) => u.id === resource.universityId);
    const content = [
      `UNILINK 2.0 — ACADEMIC RESOURCE PACK`,
      `==================================================`,
      `Title: ${resource.title}`,
      `Course: ${resource.courseCode} — ${resource.courseTitle}`,
      `Institution: ${uni?.name ?? 'University Campus'} (${resource.level} Level)`,
      `Category: ${resource.resourceType}`,
      `Uploaded: ${resource.createdAt}`,
      ``,
      `Summary & Study Notes:`,
      resource.description,
      ``,
      `Study Checklist:`,
      `1. Review core lecture definitions and past question patterns for ${resource.courseCode}.`,
      `2. Work through timed 45-minute problem sets under exam conditions.`,
      `3. Discuss difficult proofs in your UniLink departmental study group.`,
    ].join('\n');

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${resource.courseCode.replace(/\s+/g, '_')}_UniLink_Notes.txt"`);
    res.send(content);
  });

  router.post('/library/:id/bookmark', requireAuth, async (req: AuthenticatedRequest, res) => {
    const idx = store.data.resourceBookmarks.findIndex(
      (b) => b.resourceId === req.params.id && b.userId === req.auth!.sub,
    );
    if (idx >= 0) {
      store.data.resourceBookmarks.splice(idx, 1);
    } else {
      store.data.resourceBookmarks.push({
        id: `rb_${crypto.randomUUID().slice(0, 8)}`,
        resourceId: req.params.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ resource: projectResource(store, req.params.id, req.auth!.sub) });
  });

  router.post('/library/:id/rate', requireAuth, async (req: AuthenticatedRequest, res) => {
    const rating = Math.min(5, Math.max(1, Math.round(Number(req.body?.rating) || 0)));
    const feedback = sanitizeString(req.body?.feedback, 300);
    if (!rating) {
      res.status(400).json({ error: 'Rating from 1 to 5 is required.' });
      return;
    }
    const existing = store.data.resourceRatings.find(
      (r) => r.resourceId === req.params.id && r.userId === req.auth!.sub,
    );
    if (existing) {
      existing.rating = rating;
      existing.feedback = feedback;
    } else {
      store.data.resourceRatings.push({
        id: `rr_${crypto.randomUUID().slice(0, 8)}`,
        resourceId: req.params.id,
        userId: req.auth!.sub,
        rating,
        feedback,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ resource: projectResource(store, req.params.id, req.auth!.sub) });
  });

  // ---------------- MODULAR AI ACADEMIC LAYER (OPTIONAL) ----------------
  router.post('/ai/study', requireAuth, rateLimit(15, 60_000), async (req: AuthenticatedRequest, res) => {
    const mode = ['summarize', 'explain', 'study_plan', 'qa'].includes(req.body?.mode) ? req.body.mode : 'qa';
    const courseCode = sanitizeString(req.body?.courseCode, 24);
    const prompt = sanitizeString(req.body?.prompt, 2000);

    if (!prompt || prompt.length < 4) {
      res.status(400).json({ error: 'Please enter a topic, study note excerpt, or question.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'AI Study Assistant requires GEMINI_API_KEY to be configured in Settings > Secrets. All other UniLink modules remain fully operational.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const systemInstruction =
        'You are the UniLink Academic Study Assistant for Nigerian university students. Provide concise, structured, accurate academic explanations, summaries, or study plans formatted for easy mobile reading.';
      const composedPrompt = `Mode: ${mode}\nCourse: ${courseCode || 'General University Course'}\nStudent Request:\n${prompt}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: composedPrompt,
        config: { systemInstruction },
      });

      res.json({ answer: response.text ?? 'No response generated.' });
    } catch (error) {
      console.error('Gemini Academic Assistant error:', error);
      res.status(502).json({ error: 'AI service is temporarily unavailable. Please verify your API key in Settings > Secrets.' });
    }
  });

  // ---------------- CAREER & OPPORTUNITIES ----------------
  router.get('/opportunities', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const type = typeof req.query.type === 'string' ? req.query.type : '';
    const q = typeof req.query.q === 'string' ? req.query.q.toLowerCase().trim() : '';

    const opportunities: OpportunityView[] = store.data.opportunities
      .filter((o) => o.status === 'approved')
      .filter((o) => (!type || o.type === type))
      .filter((o) => (!q || `${o.title} ${o.organization} ${o.description}`.toLowerCase().includes(q)))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((o) => ({
        id: o.id,
        universityId: o.universityId,
        title: o.title,
        organization: o.organization,
        type: o.type,
        location: o.location,
        deadlineAt: o.deadlineAt,
        description: o.description,
        applyUrl: o.applyUrl,
        status: o.status,
        isSaved: viewerId
          ? store.data.savedOpportunities.some((s) => s.opportunityId === o.id && s.userId === viewerId)
          : false,
        createdAt: o.createdAt,
      }));

    res.json({ opportunities });
  });

  router.post('/opportunities', requireAuth, async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 120);
    const organization = sanitizeString(req.body?.organization, 100);
    const type = ['internship', 'scholarship', 'graduate_role', 'campus_job'].includes(req.body?.type)
      ? req.body.type
      : 'internship';
    const location = sanitizeString(req.body?.location, 80) || 'Nigeria / Remote';
    const deadlineAt = sanitizeString(req.body?.deadlineAt, 40) || new Date(Date.now() + 20 * 86400_000).toISOString();
    const description = sanitizeString(req.body?.description, 800);
    const applyUrl = sanitizeString(req.body?.applyUrl, 300);

    if (!title || !organization || description.length < 10 || !isSafeHttpOrAssetUrl(applyUrl)) {
      res.status(400).json({ error: 'Valid title, organization, description, and https application link required.' });
      return;
    }

    // Students submit to moderation queue unless moderator/admin
    const isPrivileged = ['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role);
    const status = isPrivileged ? 'approved' : 'pending';
    const id = `opp_${crypto.randomUUID().slice(0, 10)}`;

    store.data.opportunities.unshift({
      id,
      universityId: req.auth!.universityId,
      submittedBy: req.auth!.sub,
      title,
      organization,
      type,
      location,
      deadlineAt,
      description,
      applyUrl,
      status,
      createdAt: new Date().toISOString(),
    });
    await store.commit();
    res.status(201).json({ ok: true, status });
  });

  router.post('/opportunities/:id/save', requireAuth, async (req: AuthenticatedRequest, res) => {
    const idx = store.data.savedOpportunities.findIndex(
      (s) => s.opportunityId === req.params.id && s.userId === req.auth!.sub,
    );
    if (idx >= 0) {
      store.data.savedOpportunities.splice(idx, 1);
    } else {
      store.data.savedOpportunities.push({
        id: `so_${crypto.randomUUID().slice(0, 8)}`,
        opportunityId: req.params.id,
        userId: req.auth!.sub,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ isSaved: idx < 0 });
  });

  // ---------------- CAMPUS NEWS & EVENTS ----------------
  router.get('/events', optionalAuth, (req: AuthenticatedRequest, res) => {
    const viewerId = req.auth?.sub;
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : '';

    const events: CampusEventView[] = store.data.events
      .filter((e) => (!category || e.category === category))
      .filter((e) => (!universityId || e.universityId === universityId))
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
      .map((e) => {
        const uni = store.data.universities.find((u) => u.id === e.universityId);
        const bm = viewerId
          ? store.data.eventBookmarks.find((b) => b.eventId === e.id && b.userId === viewerId)
          : null;
        return {
          id: e.id,
          universityId: e.universityId,
          universityShortName: uni?.shortName,
          title: e.title,
          category: e.category,
          organizer: e.organizer,
          location: e.location,
          startsAt: e.startsAt,
          description: e.description,
          bannerUrl: e.bannerUrl,
          isBookmarked: Boolean(bm),
          reminderEnabled: Boolean(bm?.reminderEnabled),
          createdAt: e.createdAt,
        };
      });

    res.json({ events });
  });

  router.post('/events', requireAuth, async (req: AuthenticatedRequest, res) => {
    const title = sanitizeString(req.body?.title, 120);
    const category = ['announcement', 'news', 'event'].includes(req.body?.category) ? req.body.category : 'event';
    const organizer = sanitizeString(req.body?.organizer, 100);
    const location = sanitizeString(req.body?.location, 100);
    const startsAt = sanitizeString(req.body?.startsAt, 40) || new Date(Date.now() + 7 * 86400_000).toISOString();
    const description = sanitizeString(req.body?.description, 800);

    if (category === 'announcement' && !['moderator', 'university_admin', 'super_admin'].includes(req.auth!.role)) {
      res.status(403).json({ error: 'Only university moderators or administrators can publish official announcements.' });
      return;
    }

    if (!title || !organizer || !location || description.length < 10) {
      res.status(400).json({ error: 'Title, organizer, location, and description (10+ chars) required.' });
      return;
    }

    const id = `evt_${crypto.randomUUID().slice(0, 10)}`;
    store.data.events.unshift({
      id,
      universityId: req.auth!.universityId,
      title,
      category,
      organizer,
      location,
      startsAt,
      description,
      bannerUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      createdBy: req.auth!.sub,
      createdAt: new Date().toISOString(),
    });
    await store.commit();
    res.status(201).json({ ok: true, id });
  });

  router.post('/events/:id/bookmark', requireAuth, async (req: AuthenticatedRequest, res) => {
    const toggleReminder = Boolean(req.body?.reminder);
    const existingIdx = store.data.eventBookmarks.findIndex(
      (b) => b.eventId === req.params.id && b.userId === req.auth!.sub,
    );
    if (existingIdx >= 0) {
      if (toggleReminder) {
        store.data.eventBookmarks[existingIdx].reminderEnabled = !store.data.eventBookmarks[existingIdx].reminderEnabled;
      } else {
        store.data.eventBookmarks.splice(existingIdx, 1);
      }
    } else {
      store.data.eventBookmarks.push({
        id: `eb_${crypto.randomUUID().slice(0, 8)}`,
        eventId: req.params.id,
        userId: req.auth!.sub,
        reminderEnabled: toggleReminder || true,
        createdAt: new Date().toISOString(),
      });
    }
    await store.commit();
    res.json({ ok: true });
  });

  return router;
}
