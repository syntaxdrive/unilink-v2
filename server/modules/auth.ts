import type { Request, Router as ExpressRouter } from 'express';
import { Router } from 'express';
import crypto from 'node:crypto';
import type { AuthTokensResponse, AuthenticatedSessionUser } from '../../shared/types.ts';
import type { DatabaseStore } from '../db/store.ts';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  generateOpaqueToken,
  generateVerificationCode,
  hashOpaqueToken,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from '../security/crypto.ts';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  createAuthMiddleware,
  isSafeHttpOrAssetUrl,
  parseCookies,
  rateLimit,
  sanitizeString,
  setRefreshCookie,
  verifyCookieCsrf,
  type AuthenticatedRequest,
} from '../middleware/security.ts';
import { sendPasswordResetEmail, sendVerificationEmail } from '../services/email.ts';

function buildSessionUser(store: DatabaseStore, userId: string): AuthenticatedSessionUser | null {
  const user = store.data.users.find((u) => u.id === userId);
  const publicProfile = store.buildPublicProfile(userId, userId);
  if (!user || !publicProfile) return null;
  return {
    ...publicProfile,
    email: user.email,
    emailVerified: user.emailVerified,
  };
}

async function issueSessionTokens(
  store: DatabaseStore,
  userId: string,
  deviceName: string,
  ipAddress: string,
): Promise<AuthTokensResponse> {
  const user = store.data.users.find((u) => u.id === userId);
  if (!user) throw new Error('User not found');

  const sessionId = `sess_${crypto.randomUUID()}`;
  const familyId = `fam_${crypto.randomUUID()}`;
  const refreshToken = generateOpaqueToken(36);
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

  store.data.sessions.push({
    id: sessionId,
    userId: user.id,
    familyId,
    refreshTokenHash: hashOpaqueToken(refreshToken),
    deviceName: deviceName.slice(0, 100) || 'Web Browser',
    ipAddress,
    isRevoked: false,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    expiresAt: expiresIso,
  });

  const accessToken = signAccessToken({
    sub: user.id,
    sid: sessionId,
    role: user.role,
    universityId: user.universityId,
  });

  await store.commit();
  const sessionUser = buildSessionUser(store, user.id)!;

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    sessionId,
    user: sessionUser,
  };
}

function formatClientAuthResponse(req: Request, tokens: AuthTokensResponse): AuthTokensResponse {
  if (req.get('x-auth-transport') === 'cookie') {
    const { refreshToken: _omitted, ...safePayload } = tokens;
    return safePayload;
  }
  return tokens;
}

export function createAuthRouter(store: DatabaseStore): ExpressRouter {
  const router = Router();
  const { optionalAuth, requireAuth } = createAuthMiddleware(store);

  router.get('/bootstrap-status', (_req, res) => {
    res.json({
      hasSuperAdmin: store.hasAnySuperAdmin(),
      requiresPasscodeEnv: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0),
    });
  });

  router.post('/claim-admin', rateLimit(10, 60_000), async (req, res) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const displayName = sanitizeString(req.body?.displayName, 80);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode : '';
    const universityId = sanitizeString(req.body?.universityId, 64) || 'uni_ui';

    const envPasscode = process.env.ADMIN_PASSCODE?.trim() ?? '';
    if (envPasscode) {
      const passBuf = Buffer.from(passcode);
      const envBuf = Buffer.from(envPasscode);
      if (passBuf.length !== envBuf.length || !crypto.timingSafeEqual(passBuf, envBuf)) {
        res.status(403).json({ error: 'Invalid administrator passcode.' });
        return;
      }
    } else if (store.hasAnySuperAdmin()) {
      res.status(403).json({ error: 'Super Administrator has already been claimed.' });
      return;
    }

    if (!email || !email.includes('@') || !displayName || password.length < 8) {
      res.status(400).json({ error: 'Valid email, display name, and 8+ character password are required.' });
      return;
    }

    if (store.data.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const uni = store.data.universities.find((u) => u.id === universityId) ?? store.data.universities[0];
    const faculty = store.data.faculties.find((f) => f.universityId === uni.id) ?? store.data.faculties[0];
    const dept = store.data.departments.find((d) => d.facultyId === faculty.id) ?? store.data.departments[0];

    const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(password);
    const baseHandle = displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'admin';
    const handle = `${baseHandle}_${Math.random().toString(36).slice(2, 5)}`;

    store.data.users.push({
      id: userId,
      email,
      passwordHash,
      emailVerified: true,
      role: 'super_admin',
      universityId: uni.id,
      isSuspended: false,
      isShowcaseOnly: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    store.data.userProfiles.push({
      userId,
      handle,
      displayName,
      universityId: uni.id,
      facultyId: faculty.id,
      departmentId: dept.id,
      level: 500,
      bio: 'UniLink Platform Super Administrator',
      interests: ['Campus Governance', 'Student Welfare', 'Digital Infrastructure'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      visibility: 'public',
      verificationStatus: 'verified',
      updatedAt: nowIso,
    });

    store.appendAuditLog({
      actorId: userId,
      actorRole: 'super_admin',
      universityId: uni.id,
      action: 'admin:claimed',
      targetType: 'user',
      targetId: userId,
      details: `Initial Super Administrator claimed by ${email}`,
    });

    const tokens = await issueSessionTokens(
      store,
      userId,
      req.headers['user-agent'] ?? 'Web Browser',
      req.ip ?? '127.0.0.1',
    );
    setRefreshCookie(req, res, tokens.refreshToken!, REFRESH_TOKEN_TTL_SECONDS);
    res.status(201).json(formatClientAuthResponse(req, tokens));
  });

  router.post('/register', rateLimit(20, 60_000), async (req, res) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const displayName = sanitizeString(req.body?.displayName, 80);
    const rawHandle = sanitizeString(req.body?.handle, 32).toLowerCase().replace(/[^a-z0-9_]/g, '');
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const universityId = sanitizeString(req.body?.universityId, 64);
    const facultyId = sanitizeString(req.body?.facultyId, 64);
    const departmentId = sanitizeString(req.body?.departmentId, 64);
    const level = Number(req.body?.level) || 100;

    if (!email || !email.includes('@') || displayName.length < 2 || password.length < 8) {
      res.status(400).json({ error: 'Valid email, name (2+ chars), and password (8+ chars) are required.' });
      return;
    }

    const uni = store.data.universities.find((u) => u.id === universityId && u.isActive);
    const faculty = store.data.faculties.find((f) => f.id === facultyId && f.universityId === universityId);
    const department = store.data.departments.find(
      (d) => d.id === departmentId && d.facultyId === facultyId && d.universityId === universityId,
    );

    if (!uni || !faculty || !department) {
      res.status(400).json({ error: 'Please select a valid university, faculty, and department.' });
      return;
    }

    if (store.data.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'This email address is already registered.' });
      return;
    }

    const handle = rawHandle || `${displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}_${Math.random().toString(36).slice(2, 5)}`;
    if (store.data.userProfiles.some((p) => p.handle.toLowerCase() === handle)) {
      res.status(409).json({ error: 'That handle is already taken. Please pick another.' });
      return;
    }

    const userId = `usr_${crypto.randomUUID().slice(0, 12)}`;
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(password);

    store.data.users.push({
      id: userId,
      email,
      passwordHash,
      emailVerified: false,
      role: 'student',
      universityId: uni.id,
      isSuspended: false,
      isShowcaseOnly: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    store.data.userProfiles.push({
      userId,
      handle,
      displayName,
      universityId: uni.id,
      facultyId: faculty.id,
      departmentId: department.id,
      level: Math.min(700, Math.max(100, level)),
      bio: `${level}L ${department.name} student at ${uni.shortName}.`,
      interests: [department.name, 'Campus Life'],
      avatarUrl: '',
      coverUrl: '/src/assets/images/unilink_campus_hero_1797010984133.jpg',
      visibility: 'public',
      verificationStatus: 'unverified',
      updatedAt: nowIso,
    });

    store.data.notificationPreferences.push({
      userId,
      prefs: { social: true, messages: true, marketplace: true, events: true, challenges: true },
      updatedAt: nowIso,
    });

    // Generate initial verification code
    const verificationCode = generateVerificationCode();
    store.data.verificationTokens.push({
      id: `vt_${crypto.randomUUID().slice(0, 10)}`,
      userId,
      tokenHash: hashOpaqueToken(verificationCode),
      purpose: 'email_verify',
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      usedAt: null,
      createdAt: nowIso,
    });

    store.createNotification({
      userId,
      type: 'announcement',
      title: `Welcome to UniLink at ${uni.shortName}`,
      body: 'Complete your email verification and campus ID check from your Profile tab to unlock your verified badge.',
      targetTab: 'profile',
    });

    const emailDelivery = await sendVerificationEmail({
      to: email,
      displayName,
      code: verificationCode,
      universityName: uni.name,
    }).catch((err) => {
      console.error('SES verification email error:', err);
      return { delivered: false, provider: 'preview' as const };
    });

    const tokens = await issueSessionTokens(
      store,
      userId,
      req.headers['user-agent'] ?? 'Web Browser',
      req.ip ?? '127.0.0.1',
    );
    setRefreshCookie(req, res, tokens.refreshToken!, REFRESH_TOKEN_TTL_SECONDS);
    res.status(201).json({
      ...formatClientAuthResponse(req, tokens),
      emailDelivery: emailDelivery.provider,
      ...(emailDelivery.provider === 'preview' ? { verificationPreviewCode: verificationCode } : {}),
    });
  });

  router.post('/login', rateLimit(20, 60_000), async (req, res) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = store.data.users.find((u) => u.email.toLowerCase() === email);
    if (!user || user.isShowcaseOnly || !user.passwordHash) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.isSuspended) {
      res.status(403).json({ error: 'This account has been suspended by campus administration.' });
      return;
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const tokens = await issueSessionTokens(
      store,
      user.id,
      req.headers['user-agent'] ?? 'Web Browser',
      req.ip ?? '127.0.0.1',
    );
    setRefreshCookie(req, res, tokens.refreshToken!, REFRESH_TOKEN_TTL_SECONDS);
    res.json(formatClientAuthResponse(req, tokens));
  });

  router.post('/refresh', rateLimit(40, 60_000), async (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const cookieRefreshToken = typeof cookies[REFRESH_COOKIE_NAME] === 'string' ? cookies[REFRESH_COOKIE_NAME].trim() : '';
    const bodyRefreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : '';
    const usingCookie = Boolean(cookieRefreshToken && !bodyRefreshToken);

    if (usingCookie && !verifyCookieCsrf(req)) {
      res.status(403).json({ error: 'Cross-site session refresh blocked.' });
      return;
    }

    const refreshToken = bodyRefreshToken || cookieRefreshToken;
    if (!refreshToken) {
      res.status(401).json({ error: 'Refresh token required.' });
      return;
    }

    const tokenHash = hashOpaqueToken(refreshToken);
    const session = store.data.sessions.find((s) => s.refreshTokenHash === tokenHash);

    if (!session) {
      clearRefreshCookie(req, res);
      res.status(401).json({ error: 'Invalid refresh token.' });
      return;
    }

    // Reuse detection: if a rotated/revoked token is replayed, revoke the entire token family
    if (session.isRevoked || new Date(session.expiresAt).getTime() <= Date.now()) {
      for (const s of store.data.sessions) {
        if (s.familyId === session.familyId) {
          s.isRevoked = true;
        }
      }
      await store.commit();
      clearRefreshCookie(req, res);
      res.status(401).json({ error: 'Session expired or token reuse detected. Please sign in again.' });
      return;
    }

    const user = store.data.users.find((u) => u.id === session.userId);
    if (!user || user.isSuspended) {
      session.isRevoked = true;
      await store.commit();
      clearRefreshCookie(req, res);
      res.status(403).json({ error: 'Account unavailable.' });
      return;
    }

    // Rotate refresh token
    session.isRevoked = true;
    const newRefreshToken = generateOpaqueToken(36);
    const newSessionId = `sess_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    store.data.sessions.push({
      id: newSessionId,
      userId: user.id,
      familyId: session.familyId,
      refreshTokenHash: hashOpaqueToken(newRefreshToken),
      deviceName: req.headers['user-agent']?.slice(0, 100) || session.deviceName,
      ipAddress: req.ip ?? session.ipAddress,
      isRevoked: false,
      createdAt: session.createdAt,
      lastActiveAt: nowIso,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString(),
    });

    const accessToken = signAccessToken({
      sub: user.id,
      sid: newSessionId,
      role: user.role,
      universityId: user.universityId,
    });

    await store.commit();
    setRefreshCookie(req, res, newRefreshToken, REFRESH_TOKEN_TTL_SECONDS);
    res.json(
      formatClientAuthResponse(req, {
        accessToken,
        refreshToken: newRefreshToken,
        expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
        sessionId: newSessionId,
        user: buildSessionUser(store, user.id)!,
      }),
    );
  });

  router.post('/logout', optionalAuth, async (req: AuthenticatedRequest, res) => {
    if (req.auth) {
      const session = store.data.sessions.find((s) => s.id === req.auth!.sid);
      if (session) {
        session.isRevoked = true;
        await store.commit();
      }
    } else {
      const cookies = parseCookies(req.headers.cookie);
      const cookieRt = cookies[REFRESH_COOKIE_NAME]?.trim();
      if (cookieRt) {
        if (!verifyCookieCsrf(req)) {
          res.status(403).json({ error: 'Cross-site logout blocked.' });
          return;
        }
        const tokenHash = hashOpaqueToken(cookieRt);
        const session = store.data.sessions.find((s) => s.refreshTokenHash === tokenHash);
        if (session) {
          session.isRevoked = true;
          await store.commit();
        }
      }
    }
    clearRefreshCookie(req, res);
    res.json({ ok: true });
  });

  router.post('/logout-all', requireAuth, async (req: AuthenticatedRequest, res) => {
    for (const s of store.data.sessions) {
      if (s.userId === req.auth!.sub) {
        s.isRevoked = true;
      }
    }
    await store.commit();
    clearRefreshCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = buildSessionUser(store, req.auth!.sub);
    if (!user) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ user });
  });

  router.get('/sessions', requireAuth, (req: AuthenticatedRequest, res) => {
    const activeSessions = store.data.sessions
      .filter((s) => s.userId === req.auth!.sub && !s.isRevoked && new Date(s.expiresAt).getTime() > Date.now())
      .map((s) => ({
        id: s.id,
        deviceName: s.deviceName,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt,
        lastActiveAt: s.lastActiveAt,
        isCurrent: s.id === req.auth!.sid,
      }));
    res.json({ sessions: activeSessions });
  });

  router.delete('/sessions/:id', requireAuth, async (req: AuthenticatedRequest, res) => {
    const target = store.data.sessions.find((s) => s.id === req.params.id && s.userId === req.auth!.sub);
    if (!target) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    target.isRevoked = true;
    await store.commit();
    res.json({ ok: true });
  });

  router.post('/verify-email/request', requireAuth, rateLimit(5, 60_000), async (req: AuthenticatedRequest, res) => {
    const user = store.data.users.find((u) => u.id === req.auth!.sub);
    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    const uni = store.data.universities.find((u) => u.id === req.auth!.universityId);
    if (!user || !profile) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }

    const code = generateVerificationCode();
    store.data.verificationTokens.push({
      id: `vt_${crypto.randomUUID().slice(0, 10)}`,
      userId: req.auth!.sub,
      tokenHash: hashOpaqueToken(code),
      purpose: 'email_verify',
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      usedAt: null,
      createdAt: new Date().toISOString(),
    });
    await store.commit();

    const delivery = await sendVerificationEmail({
      to: user.email,
      displayName: profile.displayName,
      code,
      universityName: uni?.name ?? 'UniLink Campus',
    }).catch((err) => {
      console.error('SES verification email error:', err);
      return { delivered: false, provider: 'preview' as const };
    });

    res.json({
      ok: true,
      emailDelivery: delivery.provider,
      ...(delivery.provider === 'preview' ? { verificationPreviewCode: code } : {}),
    });
  });

  router.post('/verify-email/confirm', requireAuth, async (req: AuthenticatedRequest, res) => {
    const code = sanitizeString(req.body?.code, 16);
    const tokenHash = hashOpaqueToken(code);
    const tokenRecord = store.data.verificationTokens.find(
      (t) =>
        t.userId === req.auth!.sub &&
        t.purpose === 'email_verify' &&
        t.tokenHash === tokenHash &&
        !t.usedAt &&
        new Date(t.expiresAt).getTime() > Date.now(),
    );

    if (!tokenRecord) {
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    tokenRecord.usedAt = new Date().toISOString();
    const user = store.data.users.find((u) => u.id === req.auth!.sub);
    if (user) {
      user.emailVerified = true;
      user.updatedAt = new Date().toISOString();
    }
    await store.commit();
    res.json({ ok: true, user: buildSessionUser(store, req.auth!.sub) });
  });

  router.post('/password-reset/request', rateLimit(5, 60_000), async (req, res) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const user = store.data.users.find((u) => u.email.toLowerCase() === email && !u.isShowcaseOnly);
    if (!user) {
      res.json({ ok: true, message: 'If that email exists, a recovery code has been issued.' });
      return;
    }
    const profile = store.data.userProfiles.find((p) => p.userId === user.id);
    const code = generateVerificationCode();
    store.data.verificationTokens.push({
      id: `vt_${crypto.randomUUID().slice(0, 10)}`,
      userId: user.id,
      tokenHash: hashOpaqueToken(code),
      purpose: 'password_reset',
      expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      usedAt: null,
      createdAt: new Date().toISOString(),
    });
    await store.commit();

    const delivery = await sendPasswordResetEmail({
      to: user.email,
      displayName: profile?.displayName ?? 'Student',
      code,
    }).catch((err) => {
      console.error('SES password reset email error:', err);
      return { delivered: false, provider: 'preview' as const };
    });

    res.json({
      ok: true,
      emailDelivery: delivery.provider,
      ...(delivery.provider === 'preview' ? { resetPreviewCode: code } : {}),
      message:
        delivery.provider !== 'preview'
          ? 'If that email exists, a 6-digit recovery code has been sent to your inbox.'
          : 'Recovery code generated.',
    });
  });

  router.post('/password-reset/confirm', rateLimit(10, 60_000), async (req, res) => {
    const email = sanitizeString(req.body?.email, 160).toLowerCase();
    const code = sanitizeString(req.body?.code, 16);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!email || !code || newPassword.length < 8) {
      res.status(400).json({ error: 'Email, recovery code, and 8+ character new password required.' });
      return;
    }

    const user = store.data.users.find((u) => u.email.toLowerCase() === email && !u.isShowcaseOnly);
    if (!user) {
      res.status(400).json({ error: 'Invalid recovery details.' });
      return;
    }

    const tokenHash = hashOpaqueToken(code);
    const tokenRecord = store.data.verificationTokens.find(
      (t) =>
        t.userId === user.id &&
        t.purpose === 'password_reset' &&
        t.tokenHash === tokenHash &&
        !t.usedAt &&
        new Date(t.expiresAt).getTime() > Date.now(),
    );

    if (!tokenRecord) {
      res.status(400).json({ error: 'Invalid or expired recovery code.' });
      return;
    }

    tokenRecord.usedAt = new Date().toISOString();
    user.passwordHash = await hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();
    // Revoke all existing sessions on password reset
    for (const s of store.data.sessions) {
      if (s.userId === user.id) s.isRevoked = true;
    }
    await store.commit();
    res.json({ ok: true });
  });

  router.patch('/profile', requireAuth, async (req: AuthenticatedRequest, res) => {
    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    if (typeof req.body?.displayName === 'string' && req.body.displayName.trim().length >= 2) {
      profile.displayName = sanitizeString(req.body.displayName, 80);
    }
    if (typeof req.body?.headline === 'string') {
      profile.headline = sanitizeString(req.body.headline, 120);
    }
    if (typeof req.body?.pronouns === 'string') {
      profile.pronouns = sanitizeString(req.body.pronouns, 32);
    }
    if (typeof req.body?.location === 'string') {
      profile.location = sanitizeString(req.body.location, 80);
    }
    if (typeof req.body?.bio === 'string') {
      profile.bio = sanitizeString(req.body.bio, 500);
    }
    if (typeof req.body?.facultyId === 'string') {
      const validFaculty = store.data.faculties.find(
        (f) => f.id === req.body.facultyId && f.universityId === profile.universityId,
      );
      if (validFaculty) {
        profile.facultyId = validFaculty.id;
      }
    }
    if (typeof req.body?.departmentId === 'string') {
      const validDept = store.data.departments.find(
        (d) => d.id === req.body.departmentId && d.universityId === profile.universityId,
      );
      if (validDept) {
        profile.departmentId = validDept.id;
        profile.facultyId = validDept.facultyId;
      }
    }
    if (typeof req.body?.departmentCustom === 'string') {
      profile.departmentCustom = sanitizeString(req.body.departmentCustom, 80);
    }
    if (typeof req.body?.level === 'number' && req.body.level >= 100 && req.body.level <= 700) {
      profile.level = req.body.level;
    }
    if (Array.isArray(req.body?.interests)) {
      profile.interests = req.body.interests
        .map((i: unknown) => sanitizeString(i, 32))
        .filter(Boolean)
        .slice(0, 12);
    }
    if (Array.isArray(req.body?.skills)) {
      profile.skills = req.body.skills
        .map((s: unknown) => sanitizeString(s, 36))
        .filter(Boolean)
        .slice(0, 15);
    }
    if (Array.isArray(req.body?.socialLinks)) {
      const allowedPlatforms = new Set(['github', 'linkedin', 'x', 'portfolio', 'instagram', 'youtube', 'other']);
      profile.socialLinks = req.body.socialLinks
        .slice(0, 8)
        .map((item: { platform?: unknown; label?: unknown; url?: unknown }) => {
          const rawUrl = typeof item?.url === 'string' ? item.url.trim() : '';
          const normalizedUrl =
            rawUrl && !/^https?:\/\//i.test(rawUrl) && rawUrl.includes('.') ? `https://${rawUrl}` : rawUrl;
          if (!normalizedUrl || !isSafeHttpOrAssetUrl(normalizedUrl) || !/^https?:\/\//i.test(normalizedUrl)) {
            return null;
          }
          const platform =
            typeof item?.platform === 'string' && allowedPlatforms.has(item.platform)
              ? (item.platform as 'github' | 'linkedin' | 'x' | 'portfolio' | 'instagram' | 'youtube' | 'other')
              : 'other';
          const label = sanitizeString(item?.label, 40);
          return {
            platform,
            ...(label ? { label } : {}),
            url: normalizedUrl.slice(0, 300),
          };
        })
        .filter(Boolean) as NonNullable<typeof profile.socialLinks>;
    }
    if (Array.isArray(req.body?.certifications)) {
      profile.certifications = req.body.certifications
        .slice(0, 12)
        .map((item: { id?: unknown; title?: unknown; issuer?: unknown; year?: unknown; credentialUrl?: unknown }, idx: number) => {
          const title = sanitizeString(item?.title, 100);
          const issuer = sanitizeString(item?.issuer, 80);
          const year = sanitizeString(item?.year, 12);
          if (!title || !issuer) return null;
          const rawUrl = typeof item?.credentialUrl === 'string' ? item.credentialUrl.trim() : '';
          const normalizedUrl =
            rawUrl && !/^https?:\/\//i.test(rawUrl) && rawUrl.includes('.') ? `https://${rawUrl}` : rawUrl;
          const safeUrl =
            normalizedUrl && isSafeHttpOrAssetUrl(normalizedUrl) && /^https?:\/\//i.test(normalizedUrl)
              ? normalizedUrl.slice(0, 300)
              : undefined;
          const id = sanitizeString(item?.id, 48) || `cert_${Date.now()}_${idx}`;
          return {
            id,
            title,
            issuer,
            year: year || String(new Date().getFullYear()),
            ...(safeUrl ? { credentialUrl: safeUrl } : {}),
          };
        })
        .filter(Boolean) as NonNullable<typeof profile.certifications>;
    }
    if (['public', 'university_only', 'connections_only'].includes(req.body?.visibility)) {
      profile.visibility = req.body.visibility;
    }
    if (typeof req.body?.avatarUrl === 'string' && (req.body.avatarUrl === '' || isSafeHttpOrAssetUrl(req.body.avatarUrl))) {
      profile.avatarUrl = req.body.avatarUrl;
    }
    if (typeof req.body?.coverUrl === 'string' && (req.body.coverUrl === '' || isSafeHttpOrAssetUrl(req.body.coverUrl))) {
      profile.coverUrl = req.body.coverUrl;
    }

    profile.updatedAt = new Date().toISOString();
    await store.commit();
    res.json({ user: buildSessionUser(store, req.auth!.sub) });
  });

  router.post('/verification-request', requireAuth, async (req: AuthenticatedRequest, res) => {
    const matricOrIdNote = sanitizeString(req.body?.matricOrIdNote, 120);
    if (!matricOrIdNote || matricOrIdNote.length < 4) {
      res.status(400).json({ error: 'Enter your matric number or institutional student ID note.' });
      return;
    }

    const profile = store.data.userProfiles.find((p) => p.userId === req.auth!.sub);
    if (!profile) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }

    profile.verificationStatus = 'pending';
    profile.updatedAt = new Date().toISOString();

    const existing = store.data.verificationRequests.find(
      (r) => r.userId === req.auth!.sub && r.status === 'pending',
    );
    if (existing) {
      existing.matricOrIdNote = matricOrIdNote;
      existing.updatedAt = new Date().toISOString();
    } else {
      store.data.verificationRequests.unshift({
        id: `vr_${crypto.randomUUID().slice(0, 10)}`,
        userId: req.auth!.sub,
        universityId: req.auth!.universityId,
        matricOrIdNote,
        status: 'pending',
        reviewedBy: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    await store.commit();
    res.status(201).json({ user: buildSessionUser(store, req.auth!.sub) });
  });

  return router;
}
