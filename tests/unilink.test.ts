import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createUniLinkApp } from '../server.ts';
import {
  buildResendPayload,
  getActiveEmailProvider,
  isEmailProviderConfigured,
  isSesConfigured,
  signAwsSigV4Request,
} from '../server/services/email.ts';

function createTestDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unilink-test-'));
  return { dir, file: path.join(dir, 'test-db.json') };
}

test('UniLink 2.0 End-to-End Critical User Journeys & Security Isolation', async (t) => {
  const { dir, file } = createTestDbPath();
  const prevDataDir = process.env.UNILINK_DATA_DIR;
  process.env.UNILINK_DATA_DIR = dir;
  const { httpServer, hub } = createUniLinkApp(file);

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const port = (httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    hub.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    if (prevDataDir === undefined) delete process.env.UNILINK_DATA_DIR;
    else process.env.UNILINK_DATA_DIR = prevDataDir;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  async function req(
    pathname: string,
    opts: { method?: string; token?: string; body?: unknown } = {},
  ): Promise<{ status: number; data: Record<string, unknown> }> {
    const headers: Record<string, string> = {};
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${baseUrl}${pathname}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text) : {} };
  }

  // 1. Claim Super Admin (First-run bootstrap)
  const claimRes = await req('/api/auth/claim-admin', {
    method: 'POST',
    body: {
      email: 'superadmin@ui.edu.ng',
      displayName: 'UI Super Admin',
      password: 'StrongAdminPassword123',
      universityId: 'uni_ui',
    },
  });
  assert.equal(claimRes.status, 201);
  const adminToken = claimRes.data.accessToken as string;
  assert.ok(adminToken);

  // Second claim attempt must fail
  const secondClaim = await req('/api/auth/claim-admin', {
    method: 'POST',
    body: {
      email: 'attacker@ui.edu.ng',
      displayName: 'Attacker',
      password: 'Password1234',
    },
  });
  assert.equal(secondClaim.status, 403);

  // 2. Register Student A (UI) & Student B (UNILAG)
  const regA = await req('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'kemi.ui@stu.ui.edu.ng',
      displayName: 'Kemi Adewale',
      handle: 'kemi_ui',
      password: 'StudentPass123!',
      universityId: 'uni_ui',
      facultyId: 'fac_ui_sci',
      departmentId: 'dept_ui_csc',
      level: 300,
    },
  });
  assert.equal(regA.status, 201);
  let tokenA = regA.data.accessToken as string;
  const refreshA = regA.data.refreshToken as string;
  const userAId = (regA.data.user as { id: string }).id;
  const emailCodeA = regA.data.verificationPreviewCode as string;

  // Confirm email verification
  const verifyRes = await req('/api/auth/verify-email/confirm', {
    method: 'POST',
    token: tokenA,
    body: { code: emailCodeA },
  });
  assert.equal(verifyRes.status, 200);
  assert.equal((verifyRes.data.user as { emailVerified: boolean }).emailVerified, true);

  // Refresh token rotation + reuse detection
  const refreshRes = await req('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: refreshA },
  });
  assert.equal(refreshRes.status, 200);
  tokenA = refreshRes.data.accessToken as string;

  // Replaying old refresh token must fail (reuse detection)
  const replayRes = await req('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: refreshA },
  });
  assert.equal(replayRes.status, 401);

  // Re-login after family revocation
  const loginA = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'kemi.ui@stu.ui.edu.ng', password: 'StudentPass123!' },
  });
  assert.equal(loginA.status, 200);
  tokenA = loginA.data.accessToken as string;

  const regB = await req('/api/auth/register', {
    method: 'POST',
    body: {
      email: 'segun.lag@live.unilag.edu.ng',
      displayName: 'Segun Lawal',
      handle: 'segun_lag',
      password: 'StudentPass123!',
      universityId: 'uni_unilag',
      facultyId: 'fac_unilag_eng',
      departmentId: 'dept_unilag_cpe',
      level: 400,
    },
  });
  assert.equal(regB.status, 201);
  const tokenB = regB.data.accessToken as string;
  const userBId = (regB.data.user as { id: string }).id;

  // 3. Profile update + verification request
  const profUpdate = await req('/api/auth/profile', {
    method: 'PATCH',
    token: tokenA,
    body: { bio: '300L CSC Systems builder at UI', interests: ['Algorithms', 'Cloud'] },
  });
  assert.equal(profUpdate.status, 200);

  const verReq = await req('/api/auth/verification-request', {
    method: 'POST',
    token: tokenA,
    body: { matricOrIdNote: 'UI/2023/214098' },
  });
  assert.equal(verReq.status, 201);

  // 4. Create Post, React, Comment, Repost, Bookmark
  const postCreate = await req('/api/posts', {
    method: 'POST',
    token: tokenA,
    body: { content: 'Looking for #CSC301 study partners at Kenneth Dike Library! @segun_lag' },
  });
  assert.equal(postCreate.status, 201);
  const postId = (postCreate.data.post as { id: string }).id;

  const reactRes = await req(`/api/posts/${postId}/react`, {
    method: 'POST',
    token: tokenB,
    body: { type: 'like' },
  });
  assert.equal(reactRes.status, 200);
  assert.equal((reactRes.data.post as { totalReactions: number }).totalReactions, 1);

  // Switching reaction type keeps accurate single-user count (1) and updates breakdown
  const switchReactRes = await req(`/api/posts/${postId}/react`, {
    method: 'POST',
    token: tokenB,
    body: { type: 'celebrate' },
  });
  assert.equal(switchReactRes.status, 200);
  assert.equal((switchReactRes.data.post as { totalReactions: number }).totalReactions, 1);
  assert.equal(
    (switchReactRes.data.post as { reactionCounts: Record<string, number> }).reactionCounts.celebrate,
    1,
  );
  assert.equal(
    (switchReactRes.data.post as { reactionCounts: Record<string, number> }).reactionCounts.like,
    0,
  );

  // Comment + deletion keeps exact commentCount
  const cmtRes = await req(`/api/posts/${postId}/comments`, {
    method: 'POST',
    token: tokenB,
    body: { content: 'Count me in for the evening revision!' },
  });
  assert.equal(cmtRes.status, 201);
  const commentId = (cmtRes.data.comment as { id: string }).id;
  assert.equal((cmtRes.data.post as { commentCount: number }).commentCount, 1);

  const cmtToDelete = await req(`/api/posts/${postId}/comments`, {
    method: 'POST',
    token: tokenB,
    body: { content: 'Temporary reply', parentCommentId: commentId },
  });
  assert.equal(cmtToDelete.status, 201);
  assert.equal((cmtToDelete.data.post as { commentCount: number }).commentCount, 2);
  const delCmtId = (cmtToDelete.data.comment as { id: string }).id;

  const delCmtRes = await req(`/api/posts/${postId}/comments/${delCmtId}`, {
    method: 'DELETE',
    token: tokenB,
  });
  assert.equal(delCmtRes.status, 200);
  assert.equal((delCmtRes.data.post as { commentCount: number }).commentCount, 1);

  // Repost & Share tracking + Single-post fetch
  const repostRes = await req(`/api/posts/${postId}/repost`, {
    method: 'POST',
    token: tokenB,
  });
  assert.equal(repostRes.status, 200);
  assert.equal((repostRes.data.post as { repostCount: number }).repostCount, 1);

  const shareRes = await req(`/api/posts/${postId}/share`, {
    method: 'POST',
    token: tokenB,
  });
  assert.equal(shareRes.status, 200);
  assert.equal((shareRes.data.post as { shareCount: number }).shareCount, 1);

  const singlePostRes = await req(`/api/posts/${postId}`, { method: 'GET', token: tokenB });
  assert.equal(singlePostRes.status, 200);
  assert.equal((singlePostRes.data.post as { id: string }).id, postId);

  // 4b. Media Upload (MP4 signature verification, spoof rejection, and Range byte streaming)
  const spoofUpload = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'video/mp4',
    },
    body: Buffer.from('<script>alert(1)</script>not-an-mp4-video'),
  });
  assert.equal(spoofUpload.status, 400);

  const mp4Sample = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypisom', 'ascii'),
    Buffer.from([0x00, 0x00, 0x02, 0x00]),
    Buffer.from('isomiso2mp41', 'ascii'),
  ]);
  const videoUploadRes = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA}`,
      'Content-Type': 'video/mp4',
    },
    body: mp4Sample,
  });
  assert.equal(videoUploadRes.status, 201);
  const uploadedVideo = (await videoUploadRes.json()) as { url: string; type: string };
  assert.equal(uploadedVideo.type, 'video');
  assert.ok(uploadedVideo.url.startsWith('/uploads/med_'));

  // HTTP 206 Partial Content Range check for mobile iOS/Android video playback
  const rangeRes = await fetch(`${baseUrl}${uploadedVideo.url}`, {
    headers: { Range: 'bytes=0-7' },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(rangeRes.headers.get('content-range'), `bytes 0-7/${mp4Sample.length}`);

  const videoPostRes = await req('/api/posts', {
    method: 'POST',
    token: tokenA,
    body: {
      content: 'Short clip from UI Engineering Week! #Engineering',
      media: [{ type: 'video', url: uploadedVideo.url, alt: 'Campus highlight clip' }],
    },
  });
  assert.equal(videoPostRes.status, 201);

  const videosFilterRes = await req('/api/posts?filter=videos', { method: 'GET', token: tokenA });
  assert.equal(videosFilterRes.status, 200);
  assert.ok((videosFilterRes.data.posts as Array<{ id: string }>).length >= 1);

  // 5. Following Students
  const followRes = await req('/api/connections/follow', {
    method: 'POST',
    token: tokenA,
    body: { targetUserId: userBId },
  });
  assert.equal(followRes.status, 200);
  assert.equal(followRes.data.following, true);

  // 6. Messaging + Authorization Check
  const convRes = await req('/api/conversations', {
    method: 'POST',
    token: tokenA,
    body: { type: 'direct', participantIds: [userBId] },
  });
  assert.equal(convRes.status, 201);
  const convId = (convRes.data.conversation as { id: string }).id;

  const msgSend = await req(`/api/conversations/${convId}/messages`, {
    method: 'POST',
    token: tokenA,
    body: { content: 'Hey Segun, sharing the past question link.' },
  });
  assert.equal(msgSend.status, 201);

  // Admin who is NOT a participant must be blocked (403)
  const unauthorizedRead = await req(`/api/conversations/${convId}/messages`, {
    method: 'GET',
    token: adminToken,
  });
  assert.equal(unauthorizedRead.status, 403);

  // 7. Marketplace Listing
  const mktRes = await req('/api/marketplace', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'Casio fx-991EX Scientific Calculator',
      description: 'Clean original calculator for engineering math exams.',
      categoryId: 'cat_books',
      priceNgn: 14000,
      condition: 'fairly_used',
      campusLocation: 'Zik Hall, UI',
    },
  });
  assert.equal(mktRes.status, 201);

  // 8. Academic Resource Upload & Rating
  const libRes = await req('/api/library', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'CSC 312 Operating Systems Synchronization Summary',
      courseCode: 'CSC 312',
      courseTitle: 'Operating Systems Architecture',
      description: 'Semaphores, monitors, deadlock prevention, and CPU scheduling examples.',
      resourceType: 'study_guide',
      level: 300,
    },
  });
  assert.equal(libRes.status, 201);
  const resId = (libRes.data.resource as { id: string }).id;

  const rateRes = await req(`/api/library/${resId}/rate`, {
    method: 'POST',
    token: tokenB,
    body: { rating: 5, feedback: 'Very clear semaphore notes' },
  });
  assert.equal(rateRes.status, 200);
  assert.equal((rateRes.data.resource as { averageRating: number }).averageRating, 5);

  // 9. Campus Challenges (anti-duplicate submission & vote)
  const submitRes = await req('/api/challenges/chl_1/submit', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'KDL Seat Radar',
      summary: 'Low-data crowd occupancy indicator for Kenneth Dike reading rooms.',
      linkUrl: 'https://github.com/example/kdl-radar',
    },
  });
  assert.equal(submitRes.status, 201);

  const dupSubmit = await req('/api/challenges/chl_1/submit', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'Duplicate Entry',
      summary: 'Should be blocked by anti-duplicate submission guard.',
      linkUrl: 'https://github.com/example/dup',
    },
  });
  assert.equal(dupSubmit.status, 409);

  // 10. Notifications received by Student A from Student B's interactions
  const notifRes = await req('/api/notifications', { method: 'GET', token: tokenA });
  assert.equal(notifRes.status, 200);
  assert.ok((notifRes.data.unreadCount as number) >= 2);

  // 11. RBAC & University Isolation Enforcement
  const studentAdminBlock = await req('/api/admin/overview', { method: 'GET', token: tokenA });
  assert.equal(studentAdminBlock.status, 403);

  // Super admin promotes Student B to university_admin for UNILAG
  const rolePromRes = await req(`/api/admin/users/${userBId}/role`, {
    method: 'PATCH',
    token: adminToken,
    body: { role: 'university_admin' },
  });
  assert.equal(rolePromRes.status, 200);

  // UNILAG university_admin cannot suspend UI Student A (cross-university isolation)
  const crossUniSuspend = await req(`/api/admin/users/${userAId}/suspend`, {
    method: 'PATCH',
    token: tokenB,
    body: { suspended: true },
  });
  assert.equal(crossUniSuspend.status, 403);

  // UI Super Admin approves Student A's verification request
  const adminOverview = await req('/api/admin/overview', { method: 'GET', token: adminToken });
  assert.equal(adminOverview.status, 200);
  const verifications = adminOverview.data.verifications as Array<{ id: string; userId: string }>;
  const targetVer = verifications.find((v) => v.userId === userAId);
  assert.ok(targetVer);

  const approveVer = await req(`/api/admin/verifications/${targetVer.id}/decide`, {
    method: 'POST',
    token: adminToken,
    body: { decision: 'verified' },
  });
  assert.equal(approveVer.status, 200);

  // 11b. Extended Features: MP3/PDF Upload, @Mentions, Video Views, RSS News, Podcasts Approval, StoryMode Studio, Study Rooms, Communities
  // MP3 & PDF Upload verification
  const mp3Sample = Buffer.concat([Buffer.from('ID3'), Buffer.from([0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00])]);
  const mp3Upload = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'audio/mpeg', 'X-File-Name': 'episode1.mp3' },
    body: mp3Sample,
  });
  assert.equal(mp3Upload.status, 201);
  const uploadedMp3 = (await mp3Upload.json()) as { url: string; type: string };
  assert.equal(uploadedMp3.type, 'audio');

  const pdfSample = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
  const pdfUpload = await fetch(`${baseUrl}/api/media/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/pdf', 'X-File-Name': 'csc301-notes.pdf' },
    body: pdfSample,
  });
  assert.equal(pdfUpload.status, 201);
  const uploadedPdf = (await pdfUpload.json()) as { url: string; type: string };
  assert.equal(uploadedPdf.type, 'document');

  // @mention notification on post (@segun_lag) & peer post/comment (@kemi_ui) + video view tracking
  const bNotifs = await req('/api/notifications', { method: 'GET', token: tokenB });
  assert.equal(bNotifs.status, 200);
  assert.equal(
    (bNotifs.data.notifications as Array<{ type: string }>).some((n) => n.type === 'mention'),
    true,
  );

  const mentionPostByB = await req('/api/posts', {
    method: 'POST',
    token: tokenB,
    body: { content: 'Sharing revised lab notes with @kemi_ui #CSC301' },
  });
  assert.equal(mentionPostByB.status, 201);
  const bPostId = (mentionPostByB.data.post as { id: string }).id;

  const mentionComment = await req(`/api/posts/${bPostId}/comments`, {
    method: 'POST',
    token: tokenB,
    body: { content: 'Follow-up note for @kemi_ui!' },
  });
  assert.equal(mentionComment.status, 201);

  const notifsAfterMention = await req('/api/notifications', { method: 'GET', token: tokenA });
  assert.equal(notifsAfterMention.status, 200);
  const hasMentionNotif = (notifsAfterMention.data.notifications as Array<{ type: string }>).some(
    (n) => n.type === 'mention',
  );
  assert.equal(hasMentionNotif, true);

  const videoPostId = (videoPostRes.data.post as { id: string }).id;
  const viewRes = await req(`/api/posts/${videoPostId}/view`, { method: 'POST', token: tokenB });
  assert.equal(viewRes.status, 200);
  assert.equal(viewRes.data.viewCount, 1);

  // Personalized RSS news endpoint
  const newsRes = await req('/api/news', { method: 'GET', token: tokenA });
  assert.equal(newsRes.status, 200);
  assert.ok(Array.isArray(newsRes.data.items));

  // Podcast Creator Approval Gate -> Admin Approves -> Create Show & Add Episode
  const blockedPodcast = await req('/api/podcasts', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'UI Tech Cast',
      description: 'Weekly software stories from Ibadan.',
      category: 'Tech',
      episodeTitle: 'Pilot Episode',
      audioUrl: uploadedMp3.url,
    },
  });
  assert.equal(blockedPodcast.status, 403);

  const podReqCreate = await req('/api/podcasts/creator-request', {
    method: 'POST',
    token: tokenA,
    body: {
      showConcept: 'Interviews with final year UI builders and lab researchers.',
      sampleTopic: 'Distributed Systems at UI',
      category: 'Tech',
    },
  });
  assert.equal(podReqCreate.status, 201);
  const podReqId = (podReqCreate.data.request as { id: string }).id;

  const adminOverview2 = await req('/api/admin/overview', { method: 'GET', token: adminToken });
  assert.equal(adminOverview2.status, 200);
  assert.ok(((adminOverview2.data.analytics as { pendingPodcastRequests: number }).pendingPodcastRequests ?? 0) >= 1);

  const podApprove = await req(`/api/admin/podcast-requests/${podReqId}/decide`, {
    method: 'POST',
    token: adminToken,
    body: { decision: 'approved' },
  });
  assert.equal(podApprove.status, 200);

  const allowedPodcast = await req('/api/podcasts', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'UI Tech Cast',
      description: 'Weekly software stories from Ibadan.',
      category: 'Tech',
      episodeTitle: 'Episode 1: Kickoff',
      audioUrl: uploadedMp3.url,
      durationSeconds: 180,
    },
  });
  assert.equal(allowedPodcast.status, 201);
  const createdPodcastId = allowedPodcast.data.podcastId as string;

  const addEpRes = await req(`/api/podcasts/${createdPodcastId}/episodes`, {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'Episode 2: Exams & Sleep',
      description: 'Balancing project defense.',
      audioUrl: uploadedMp3.url,
      durationSeconds: 240,
    },
  });
  assert.equal(addEpRes.status, 201);
  assert.equal((addEpRes.data.episode as { episodeNumber: number }).episodeNumber, 2);

  // StoryMode Studio Static Illustrated Multi-Scene Builder
  const staticStoryRes = await req('/api/stories', {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'Rainy Season at Queens Hall',
      synopsis: 'An illustrated static campus anthology across two peaceful scenes.',
      genre: 'Campus Slice of Life',
      storyType: 'static',
      startNodeId: 's1',
      chapters: [{ id: 'c1', order: 1, title: 'Dusk Rain', summary: 'Scene 1', entryNodeId: 's1' }],
      nodes: {
        s1: {
          id: 's1',
          chapterId: 'c1',
          title: 'Dusk Rain',
          narrative: 'Rain tapped gently on the corrugated roof outside the reading room.',
          isEnding: false,
          choices: [{ id: 'next_1', label: 'Next Scene', nextNodeId: 's2' }],
        },
        s2: {
          id: 's2',
          chapterId: 'c1',
          title: 'Lantern Walk',
          narrative: 'Everyone packed their notebooks as the rain cleared before midnight.',
          isEnding: true,
          choices: [],
        },
      },
    },
  });
  assert.equal(staticStoryRes.status, 201);

  // Study Rooms: Create, Invite, Whiteboard Stroke, Doc w/ PDF, Voice Note, Chat
  const roomRes = await req('/api/study-rooms', {
    method: 'POST',
    token: tokenA,
    body: { title: 'CSC 301 Graphs Sprint', courseCode: 'CSC 301', description: 'Offline-first revision board.' },
  });
  assert.equal(roomRes.status, 201);
  const roomId = (roomRes.data.room as { id: string }).id;

  const inviteRes = await req(`/api/study-rooms/${roomId}/invite`, {
    method: 'POST',
    token: tokenA,
    body: { userIds: [userBId] },
  });
  assert.equal(inviteRes.status, 200);

  const joinRoomB = await req(`/api/study-rooms/${roomId}`, {
    method: 'GET',
    token: tokenB,
  });
  assert.equal(joinRoomB.status, 200);

  const strokeRes = await req(`/api/study-rooms/${roomId}/whiteboard/strokes`, {
    method: 'POST',
    token: tokenB,
    body: {
      strokes: [
        { id: 'str_test_1', tool: 'pen', color: '#065f46', width: 3, points: [{ x: 10, y: 10 }, { x: 40, y: 50 }] },
      ],
    },
  });
  assert.equal(strokeRes.status, 200);
  assert.equal((strokeRes.data.strokes as unknown[]).length, 1);

  const docRes = await req(`/api/study-rooms/${roomId}/docs`, {
    method: 'POST',
    token: tokenA,
    body: {
      title: 'Dijkstra Cheat Sheet',
      content: 'Use a min-heap priority queue.',
      fileUrl: uploadedPdf.url,
      fileName: 'csc301-notes.pdf',
    },
  });
  assert.equal(docRes.status, 200);

  const voiceRes = await req(`/api/study-rooms/${roomId}/voicenotes`, {
    method: 'POST',
    token: tokenA,
    body: { title: 'Quick Theorem Recap', audioUrl: uploadedMp3.url, durationSeconds: 22 },
  });
  assert.equal(voiceRes.status, 201);

  const roomChatRes = await req(`/api/study-rooms/${roomId}/chat`, {
    method: 'POST',
    token: tokenB,
    body: { content: 'Sketching the BFS queue now!' },
  });
  assert.equal(roomChatRes.status, 201);

  // Communities & Departmental Associations: Create, Join, Post, Pin
  const commCreate = await req('/api/communities', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'NACOSS UI Chapter',
      category: 'departmental',
      departmentId: 'dept_ui_csc',
      description: 'Official association for University of Ibadan Computer Science students.',
    },
  });
  assert.equal(commCreate.status, 201);
  const commId = (commCreate.data.community as { id: string }).id;

  const commJoinB = await req(`/api/communities/${commId}/join`, { method: 'POST', token: tokenB });
  assert.equal(commJoinB.status, 200);
  assert.equal((commJoinB.data.community as { memberCount: number }).memberCount, 2);

  const commPost = await req(`/api/communities/${commId}/posts`, {
    method: 'POST',
    token: tokenA,
    body: {
      content: 'Timetable & practical schedule uploaded below.',
      attachmentUrl: uploadedPdf.url,
      attachmentName: 'csc301-notes.pdf',
      isPinned: true,
    },
  });
  assert.equal(commPost.status, 201);
  const commPostId = (commPost.data.post as { id: string }).id;

  const commUnpin = await req(`/api/communities/${commId}/posts/${commPostId}/pin`, {
    method: 'PATCH',
    token: tokenA,
  });
  assert.equal(commUnpin.status, 200);

  // 12. Logout revokes session
  const logoutRes = await req('/api/auth/logout', { method: 'POST', token: tokenA });
  assert.equal(logoutRes.status, 200);
  const afterLogoutMe = await req('/api/auth/me', { method: 'GET', token: tokenA });
  assert.equal(afterLogoutMe.status, 401);

  // 13. HttpOnly Cookie Transport, Proxy Trust (unilink.ng), CSRF Check & Cookie Logout
  const cookieLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'unilink.ng',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Auth-Transport': 'cookie',
    },
    body: JSON.stringify({ email: 'kemi.ui@stu.ui.edu.ng', password: 'StudentPass123!' }),
  });
  assert.equal(cookieLogin.status, 200);
  const cookieLoginJson = (await cookieLogin.json()) as Record<string, unknown>;
  // In cookie transport mode, refreshToken must not leak into JSON body
  assert.equal(cookieLoginJson.refreshToken, undefined);
  const setCookieHeader = cookieLogin.headers.get('set-cookie') ?? '';
  assert.ok(setCookieHeader.includes('unilink_rt='));
  assert.ok(setCookieHeader.includes('HttpOnly'));
  assert.ok(setCookieHeader.includes('Secure'));
  assert.ok(setCookieHeader.includes('SameSite=None'));
  assert.ok(setCookieHeader.includes('Partitioned'));

  const initialCookiePair = setCookieHeader.split(';')[0];

  // Cross-site Origin must be blocked with 403
  const csrfBlocked = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: initialCookiePair,
      Origin: 'https://evil.example',
      'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'unilink.ng',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Auth-Transport': 'cookie',
    },
    body: JSON.stringify({}),
  });
  assert.equal(csrfBlocked.status, 403);

  // Same-origin unilink.ng refresh succeeds and rotates cookie
  const sameOriginRefresh = await fetch(`${baseUrl}/api/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: initialCookiePair,
      Origin: 'https://unilink.ng',
      'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'unilink.ng',
      'X-Requested-With': 'XMLHttpRequest',
      'X-Auth-Transport': 'cookie',
    },
    body: JSON.stringify({}),
  });
  assert.equal(sameOriginRefresh.status, 200);
  const rotatedCookieHeader = sameOriginRefresh.headers.get('set-cookie') ?? '';
  const rotatedCookiePair = rotatedCookieHeader.split(';')[0];
  assert.notEqual(rotatedCookiePair, initialCookiePair);

  // Cookie logout revokes session and clears cookie
  const cookieLogout = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST',
    headers: {
      Cookie: rotatedCookiePair,
      Origin: 'https://unilink.ng',
      'X-Forwarded-Proto': 'https',
      'X-Forwarded-Host': 'unilink.ng',
      'X-Requested-With': 'XMLHttpRequest',
    },
  });
  assert.equal(cookieLogout.status, 200);
  assert.ok((cookieLogout.headers.get('set-cookie') ?? '').includes('Max-Age=0'));

  // 14. Resend & Email Provider Guard + Health Status
  assert.equal(isEmailProviderConfigured(), false);
  assert.equal(getActiveEmailProvider(), 'preview');
  assert.equal(isSesConfigured(), false);

  const resendPayload = buildResendPayload({
    from: 'UniLink <no-reply@unilink.ng>',
    to: 'kemi.ui@stu.ui.edu.ng',
    subject: 'Verify your UniLink email (123456)',
    textBody: 'Your code is 123456',
    htmlBody: '<p>Your code is 123456</p>',
  });
  assert.deepEqual(resendPayload.to, ['kemi.ui@stu.ui.edu.ng']);
  assert.equal(resendPayload.from, 'UniLink <no-reply@unilink.ng>');

  const healthRes = await req('/api/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.data.emailProvider, 'preview');

  const sigHeaders = signAwsSigV4Request({
    method: 'POST',
    host: 'email.eu-west-1.amazonaws.com',
    path: '/v2/email/outbound-emails',
    region: 'eu-west-1',
    service: 'ses',
    body: '{"test":true}',
    accessKeyId: 'AKIAEXAMPLEKEY',
    secretAccessKey: 'exampleSecretKeyValue',
    now: new Date('2026-12-11T10:00:00.000Z'),
  });
  assert.ok(sigHeaders.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEY/20261211/eu-west-1/ses/aws4_request'));
  assert.equal(sigHeaders['X-Amz-Date'], '20261211T100000Z');
});
