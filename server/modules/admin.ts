import { Router } from 'express';
import crypto from 'node:crypto';
import type {
  AdminAnalyticsSummary,
  AuditLogView,
  ModerationReportView,
  PodcastCreatorRequestView,
  UserRole,
  VerificationRequestView,
} from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  createAuthMiddleware,
  sanitizeString,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import type { RealtimeHub } from '../ws/hub.ts';

export function createAdminRouter(store: DatabaseStore, hub: RealtimeHub): Router {
  const router = Router();
  const { requireAuth, requireRole } = createAuthMiddleware(store);
  const adminRoles: UserRole[] = ['moderator', 'university_admin', 'super_admin'];

  router.use(requireAuth, requireRole(adminRoles));

  const scopeMatches = (req: AuthenticatedRequest, targetUniversityId: string): boolean => {
    if (req.auth!.role === 'super_admin') return true;
    return req.auth!.universityId === targetUniversityId;
  };

  router.get('/overview', (req: AuthenticatedRequest, res) => {
    const isSuper = req.auth!.role === 'super_admin';
    const uniId = req.auth!.universityId;

    const scopedUsers = store.data.users.filter((u) => isSuper || u.universityId === uniId);
    const scopedProfiles = store.data.userProfiles.filter((p) => isSuper || p.universityId === uniId);
    const scopedPosts = store.data.posts.filter((p) => !p.deletedAt && (isSuper || p.universityId === uniId));
    const scopedListings = store.data.marketplaceListings.filter(
      (l) => !l.deletedAt && l.status === 'active' && (isSuper || l.universityId === uniId),
    );
    const scopedReports = store.data.reports.filter((r) => isSuper || r.universityId === uniId);
    const scopedVerifications = store.data.verificationRequests.filter((v) => isSuper || v.universityId === uniId);
    const scopedResources = store.data.academicResources.filter(
      (r) => !r.deletedAt && (isSuper || r.universityId === uniId),
    );
    const scopedChallenges = store.data.challenges.filter(
      (c) => c.status === 'open' && (isSuper || c.universityId === uniId),
    );

    const scopedPodcastRequests = store.data.podcastCreatorRequests.filter(
      (r) => isSuper || r.universityId === uniId,
    );

    const analytics: AdminAnalyticsSummary = {
      totalStudents: scopedUsers.length,
      verifiedStudents: scopedProfiles.filter((p) => p.verificationStatus === 'verified').length,
      activePosts: scopedPosts.length,
      activeListings: scopedListings.length,
      openReports: scopedReports.filter((r) => r.status === 'open').length,
      pendingVerifications: scopedVerifications.filter((v) => v.status === 'pending').length,
      pendingPodcastRequests: scopedPodcastRequests.filter((r) => r.status === 'pending').length,
      academicResources: scopedResources.length,
      activeChallenges: scopedChallenges.length,
    };

    const reports: ModerationReportView[] = scopedReports.map((r) => {
      const reporter = store.data.userProfiles.find((p) => p.userId === r.reporterId);
      let targetPreview = r.targetId;
      if (r.targetType === 'post') {
        targetPreview = store.data.posts.find((p) => p.id === r.targetId)?.content.slice(0, 80) ?? r.targetId;
      } else if (r.targetType === 'listing') {
        targetPreview = store.data.marketplaceListings.find((l) => l.id === r.targetId)?.title ?? r.targetId;
      } else if (r.targetType === 'user') {
        targetPreview = store.data.userProfiles.find((p) => p.userId === r.targetId)?.displayName ?? r.targetId;
      }
      return {
        id: r.id,
        universityId: r.universityId,
        reporterName: reporter?.displayName ?? 'Student',
        targetType: r.targetType,
        targetId: r.targetId,
        targetPreview,
        reason: r.reason,
        status: r.status,
        createdAt: r.createdAt,
      };
    });

    const verifications: VerificationRequestView[] = scopedVerifications.map((v) => {
      const profile = store.data.userProfiles.find((p) => p.userId === v.userId);
      const uni = store.data.universities.find((u) => u.id === v.universityId);
      return {
        id: v.id,
        userId: v.userId,
        userName: profile?.displayName ?? 'Student',
        userHandle: profile?.handle ?? 'student',
        universityId: v.universityId,
        universityShortName: uni?.shortName ?? 'Campus',
        matricOrIdNote: v.matricOrIdNote,
        status: v.status,
        createdAt: v.createdAt,
      };
    });

    const students = scopedUsers
      .map((u) => store.buildPublicProfile(u.id, req.auth!.sub))
      .filter(Boolean);

    const pendingOpportunities = store.data.opportunities.filter(
      (o) => o.status === 'pending' && (isSuper || o.universityId === uniId),
    );

    const auditLogs: AuditLogView[] = store.data.auditLogs
      .filter((a) => isSuper || a.universityId === uniId)
      .slice(0, 50)
      .map((a) => {
        const actor = store.data.userProfiles.find((p) => p.userId === a.actorId);
        return {
          id: a.id,
          actorId: a.actorId,
          actorName: actor?.displayName ?? 'Admin',
          actorRole: a.actorRole,
          universityId: a.universityId,
          action: a.action,
          targetType: a.targetType,
          targetId: a.targetId,
          details: a.details,
          createdAt: a.createdAt,
        };
      });

    const podcastCreatorRequests: PodcastCreatorRequestView[] = scopedPodcastRequests.map((r) => {
      const profile = store.data.userProfiles.find((p) => p.userId === r.userId);
      const uni = store.data.universities.find((u) => u.id === r.universityId);
      return {
        id: r.id,
        userId: r.userId,
        userName: profile?.displayName ?? 'Student',
        userHandle: profile?.handle ?? 'student',
        universityId: r.universityId,
        universityShortName: uni?.shortName ?? 'Campus',
        showConcept: r.showConcept,
        sampleTopic: r.sampleTopic,
        category: r.category,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });

    res.json({
      analytics,
      reports,
      verifications,
      podcastCreatorRequests,
      students,
      pendingOpportunities,
      auditLogs,
    });
  });

  router.post('/podcast-requests/:id/decide', async (req: AuthenticatedRequest, res) => {
    const reqRecord = store.data.podcastCreatorRequests.find((r) => r.id === req.params.id);
    if (!reqRecord) {
      res.status(404).json({ error: 'Podcast creator request not found.' });
      return;
    }
    if (!scopeMatches(req, reqRecord.universityId)) {
      res.status(403).json({ error: 'Cross-university moderation restricted.' });
      return;
    }
    const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    reqRecord.status = decision;
    reqRecord.reviewedBy = req.auth!.sub;
    reqRecord.updatedAt = new Date().toISOString();

    const profile = store.data.userProfiles.find((p) => p.userId === reqRecord.userId);
    if (profile && decision === 'approved') {
      profile.isPodcastCreator = true;
      profile.updatedAt = new Date().toISOString();
    }

    const notif = store.createNotification({
      userId: reqRecord.userId,
      type: 'podcast',
      title: decision === 'approved' ? 'Podcast Creator Access Approved' : 'Podcast Creator Request Declined',
      body:
        decision === 'approved'
          ? 'Your Podcast Studio is now unlocked! Launch your show and upload episodes.'
          : 'Your podcast pitch was declined by campus moderation. You may submit an updated pitch.',
      targetTab: 'podcasts',
      targetId: reqRecord.id,
    });
    if (notif) hub.emitToUser(reqRecord.userId, { type: 'notification:new', notification: notif });

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: reqRecord.universityId,
      action: `podcast_creator:${decision}`,
      targetType: 'user',
      targetId: reqRecord.userId,
      details: `${decision} podcast creator request for "${reqRecord.sampleTopic}"`,
    });

    await store.commit();
    res.json({ ok: true, status: decision });
  });

  router.post('/verifications/:id/decide', requireRole(['university_admin', 'super_admin']), async (req: AuthenticatedRequest, res) => {
    const reqRecord = store.data.verificationRequests.find((v) => v.id === req.params.id);
    if (!reqRecord) {
      res.status(404).json({ error: 'Verification request not found.' });
      return;
    }
    if (!scopeMatches(req, reqRecord.universityId)) {
      res.status(403).json({ error: 'University isolation policy blocks cross-university administrative updates.' });
      return;
    }
    const decision = req.body?.decision === 'verified' ? 'verified' : 'rejected';
    reqRecord.status = decision;
    reqRecord.reviewedBy = req.auth!.sub;
    reqRecord.updatedAt = new Date().toISOString();

    const profile = store.data.userProfiles.find((p) => p.userId === reqRecord.userId);
    if (profile) {
      profile.verificationStatus = decision;
      profile.updatedAt = new Date().toISOString();
    }

    const notif = store.createNotification({
      userId: reqRecord.userId,
      type: 'announcement',
      title: decision === 'verified' ? 'Campus Verification Approved' : 'Campus Verification Declined',
      body:
        decision === 'verified'
          ? 'Your student identity is now verified across UniLink.'
          : 'Please resubmit clearer institutional ID details in your Profile.',
      targetTab: 'profile',
    });
    if (notif) hub.emitToUser(reqRecord.userId, { type: 'notification:new', notification: notif });

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: reqRecord.universityId,
      action: `verification:${decision}`,
      targetType: 'user',
      targetId: reqRecord.userId,
      details: `Updated verification status to ${decision}`,
    });

    await store.commit();
    res.json({ ok: true });
  });

  router.post('/reports/:id/resolve', async (req: AuthenticatedRequest, res) => {
    const report = store.data.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (!scopeMatches(req, report.universityId)) {
      res.status(403).json({ error: 'Cross-university moderation is restricted to Super Administrators.' });
      return;
    }
    const action = req.body?.action === 'dismiss' ? 'dismissed' : 'resolved';
    const removeTarget = Boolean(req.body?.removeTarget);

    report.status = action;
    report.resolvedBy = req.auth!.sub;
    report.updatedAt = new Date().toISOString();

    if (removeTarget) {
      if (report.targetType === 'post') {
        const p = store.data.posts.find((x) => x.id === report.targetId);
        if (p) p.deletedAt = new Date().toISOString();
      } else if (report.targetType === 'listing') {
        const l = store.data.marketplaceListings.find((x) => x.id === report.targetId);
        if (l) {
          l.deletedAt = new Date().toISOString();
          l.status = 'removed';
        }
      }
    }

    store.data.moderationActions.unshift({
      id: `mod_${crypto.randomUUID().slice(0, 8)}`,
      universityId: report.universityId,
      moderatorId: req.auth!.sub,
      reportId: report.id,
      action: removeTarget ? `${action}_and_removed` : action,
      targetType: report.targetType,
      targetId: report.targetId,
      notes: sanitizeString(req.body?.notes, 200),
      createdAt: new Date().toISOString(),
    });

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: report.universityId,
      action: `report:${action}`,
      targetType: report.targetType,
      targetId: report.targetId,
      details: removeTarget ? 'Report resolved and target content removed' : `Report marked ${action}`,
    });

    await store.commit();
    res.json({ ok: true });
  });

  router.patch('/users/:id/suspend', requireRole(['university_admin', 'super_admin']), async (req: AuthenticatedRequest, res) => {
    const user = store.data.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (!scopeMatches(req, user.universityId)) {
      res.status(403).json({ error: 'University isolation prevents modifying students outside your university.' });
      return;
    }
    if (user.id === req.auth!.sub || user.role === 'super_admin') {
      res.status(400).json({ error: 'Cannot suspend your own account or a Super Administrator.' });
      return;
    }

    user.isSuspended = Boolean(req.body?.suspended);
    user.updatedAt = new Date().toISOString();

    if (user.isSuspended) {
      for (const s of store.data.sessions) {
        if (s.userId === user.id) s.isRevoked = true;
      }
    }

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: user.universityId,
      action: user.isSuspended ? 'user:suspended' : 'user:reinstated',
      targetType: 'user',
      targetId: user.id,
      details: user.isSuspended ? 'Account suspended and sessions revoked' : 'Account reinstated',
    });

    await store.commit();
    res.json({ ok: true, isSuspended: user.isSuspended });
  });

  router.patch('/users/:id/role', requireRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
    const user = store.data.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const nextRole: UserRole = ['student', 'moderator', 'university_admin', 'super_admin'].includes(req.body?.role)
      ? req.body.role
      : 'student';
    user.role = nextRole;
    user.updatedAt = new Date().toISOString();

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: user.universityId,
      action: 'user:role_updated',
      targetType: 'user',
      targetId: user.id,
      details: `Role updated to ${nextRole}`,
    });

    await store.commit();
    res.json({ ok: true, role: nextRole });
  });

  router.post('/opportunities/:id/moderate', async (req: AuthenticatedRequest, res) => {
    const opp = store.data.opportunities.find((o) => o.id === req.params.id);
    if (!opp) {
      res.status(404).json({ error: 'Opportunity not found.' });
      return;
    }
    if (!scopeMatches(req, opp.universityId)) {
      res.status(403).json({ error: 'Cross-university moderation restricted.' });
      return;
    }
    opp.status = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: opp.universityId,
      action: `opportunity:${opp.status}`,
      targetType: 'opportunity',
      targetId: opp.id,
      details: `Opportunity "${opp.title}" ${opp.status}`,
    });
    await store.commit();
    res.json({ ok: true });
  });

  router.post('/universities', requireRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
    const name = sanitizeString(req.body?.name, 100);
    const shortName = sanitizeString(req.body?.shortName, 16).toUpperCase();
    const city = sanitizeString(req.body?.city, 60);
    const country = sanitizeString(req.body?.country, 60) || 'Nigeria';
    const domain = sanitizeString(req.body?.domain, 80).toLowerCase();
    const motto = sanitizeString(req.body?.motto, 100);

    if (!name || !shortName || !city || !domain) {
      res.status(400).json({ error: 'University name, short name, city, and domain are required.' });
      return;
    }

    const uniId = `uni_${shortName.toLowerCase().replace(/[^a-z0-9]/g, '')}_${Math.random().toString(36).slice(2, 5)}`;
    const facId = `fac_${uniId}_gen`;
    const deptId = `dept_${uniId}_csc`;

    store.data.universities.push({
      id: uniId,
      name,
      shortName,
      city,
      country,
      domain,
      motto,
      isActive: true,
      createdAt: new Date().toISOString(),
    });
    store.data.faculties.push({ id: facId, universityId: uniId, name: 'Faculty of Science & Technology', code: 'FST' });
    store.data.departments.push({ id: deptId, universityId: uniId, facultyId: facId, name: 'Computer Science', code: 'CSC' });

    store.appendAuditLog({
      actorId: req.auth!.sub,
      actorRole: req.auth!.role,
      universityId: uniId,
      action: 'university:created',
      targetType: 'university',
      targetId: uniId,
      details: `Added ${name} (${shortName})`,
    });

    await store.commit();
    res.status(201).json({ ok: true, id: uniId });
  });

  return router;
}
