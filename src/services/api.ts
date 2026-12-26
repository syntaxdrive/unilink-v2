import type {
  AcademicResourceView,
  AdminAnalyticsSummary,
  AuditLogView,
  AuthenticatedSessionUser,
  AuthTokensResponse,
  CampusEventView,
  ChallengeView,
  CommunityCategory,
  CommunityPostView,
  CommunityView,
  ConversationView,
  Course,
  Department,
  DeviceSessionView,
  Faculty,
  MarketplaceCategory,
  MarketplaceListingView,
  MessageView,
  ModerationReportView,
  NotificationPreferences,
  NotificationView,
  OpportunityView,
  PodcastCreatorRequestView,
  PodcastEpisodeView,
  PodcastView,
  PostCommentView,
  PostView,
  Programme,
  PublicUserProfile,
  ReactionType,
  RssNewsItemView,
  StoryChapterView,
  StoryNodeView,
  StoryView,
  StudyRoomDoc,
  StudyRoomMessage,
  StudyRoomStroke,
  StudyRoomView,
  StudyRoomVoiceNote,
  University,
  UserRole,
  VerificationRequestView,
} from '../../shared/types.ts';

// Access token held strictly in memory; refresh token lives in an HttpOnly cookie
let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<AuthTokensResponse | null> | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

export class ApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function onAccessTokenChange(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setSessionTokens(accessToken: string | null): void {
  const changed = inMemoryAccessToken !== accessToken;
  inMemoryAccessToken = accessToken;
  if (changed) {
    for (const listener of tokenListeners) {
      listener(accessToken);
    }
  }
}

async function tryRefreshSession(): Promise<AuthTokensResponse | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-Auth-Transport': 'cookie',
          },
          body: JSON.stringify({}),
        });
        if (!res.ok) {
          setSessionTokens(null);
          return null;
        }
        const data = (await res.json()) as AuthTokensResponse;
        setSessionTokens(data.accessToken);
        return data;
      } catch {
        setSessionTokens(null);
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function restoreSession(): Promise<AuthenticatedSessionUser | null> {
  const refreshed = await tryRefreshSession();
  return refreshed?.user ?? null;
}

export async function apiRequest<T>(url: string, init: RequestInit = {}, retryOnAuth = true): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'XMLHttpRequest');
  headers.set('X-Auth-Transport', 'cookie');
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers, credentials: 'include' });

  if (res.status === 401 && retryOnAuth && inMemoryAccessToken) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest<T>(url, init, false);
    }
  }

  const text = await res.text();
  let payload: Record<string, unknown> = {};
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      payload = {};
    }
  }

  if (!res.ok) {
    throw new ApiError(
      typeof payload.error === 'string' ? payload.error : `Request failed (${res.status})`,
      res.status,
    );
  }
  return payload as T;
}

export const api = {
  // Auth & Profile
  restoreSession,
  getBootstrapStatus: () =>
    apiRequest<{ hasSuperAdmin: boolean; requiresPasscodeEnv: boolean }>('/api/auth/bootstrap-status'),

  claimAdmin: (body: {
    email: string;
    displayName: string;
    password: string;
    passcode?: string;
    universityId?: string;
  }) => apiRequest<AuthTokensResponse>('/api/auth/claim-admin', { method: 'POST', body: JSON.stringify(body) }),

  register: (body: {
    email: string;
    displayName: string;
    handle?: string;
    password: string;
    universityId: string;
    facultyId: string;
    departmentId: string;
    level: number;
  }) =>
    apiRequest<AuthTokensResponse & { emailDelivery?: 'resend' | 'ses' | 'preview'; verificationPreviewCode?: string }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  login: (body: { email: string; password: string }) =>
    apiRequest<AuthTokensResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  logoutAll: () => apiRequest<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST' }),
  getMe: () => apiRequest<{ user: AuthenticatedSessionUser }>('/api/auth/me'),
  getSessions: () => apiRequest<{ sessions: DeviceSessionView[] }>('/api/auth/sessions'),
  revokeSession: (id: string) => apiRequest<{ ok: boolean }>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),

  requestEmailVerification: () =>
    apiRequest<{ ok: boolean; emailDelivery?: 'resend' | 'ses' | 'preview'; verificationPreviewCode?: string }>(
      '/api/auth/verify-email/request',
      {
        method: 'POST',
      },
    ),
  confirmEmailVerification: (code: string) =>
    apiRequest<{ ok: boolean; user: AuthenticatedSessionUser }>('/api/auth/verify-email/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  requestPasswordReset: (email: string) =>
    apiRequest<{ ok: boolean; emailDelivery?: 'resend' | 'ses' | 'preview'; resetPreviewCode?: string; message: string }>(
      '/api/auth/password-reset/request',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
    ),
  confirmPasswordReset: (body: { email: string; code: string; newPassword: string }) =>
    apiRequest<{ ok: boolean }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateProfile: (body: Partial<{
    displayName: string;
    headline: string;
    pronouns: string;
    location: string;
    bio: string;
    facultyId: string;
    departmentId: string;
    departmentCustom: string;
    level: number;
    interests: string[];
    skills: string[];
    socialLinks: Array<{
      platform: 'github' | 'linkedin' | 'x' | 'portfolio' | 'instagram' | 'youtube' | 'other';
      label?: string;
      url: string;
    }>;
    certifications: Array<{
      id: string;
      title: string;
      issuer: string;
      year: string;
      credentialUrl?: string;
    }>;
    visibility: 'public' | 'university_only' | 'connections_only';
    avatarUrl: string;
    coverUrl: string;
  }>) => apiRequest<{ user: AuthenticatedSessionUser }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(body) }),

  submitVerificationRequest: (matricOrIdNote: string) =>
    apiRequest<{ user: AuthenticatedSessionUser }>('/api/auth/verification-request', {
      method: 'POST',
      body: JSON.stringify({ matricOrIdNote }),
    }),

  // Universities
  getUniversities: () =>
    apiRequest<{
      universities: University[];
      faculties: Faculty[];
      departments: Department[];
      programmes: Programme[];
      courses: Course[];
    }>('/api/universities'),

  // Social Feed
  getPosts: (
    params: { filter?: string; hashtag?: string; q?: string; universityId?: string; offset?: number; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params.filter) qs.set('filter', params.filter);
    if (params.hashtag) qs.set('hashtag', params.hashtag);
    if (params.q) qs.set('q', params.q);
    if (params.universityId) qs.set('universityId', params.universityId);
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    return apiRequest<{ posts: PostView[]; total: number; hasMore: boolean }>(`/api/posts?${qs.toString()}`, {
      signal,
    });
  },

  getTrendingPost: (universityId?: string) => {
    const qs = universityId ? `?universityId=${encodeURIComponent(universityId)}` : '';
    return apiRequest<{ post: PostView | null }>(`/api/posts/trending${qs}`);
  },

  getPost: (id: string) => apiRequest<{ post: PostView }>(`/api/posts/${id}`),

  uploadMedia: async (file: File | Blob, filename?: string) => {
    const contentType = file.type || 'application/octet-stream';
    const res = await fetch('/api/media/upload', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': contentType,
        ...(filename ? { 'X-File-Name': encodeURIComponent(filename) } : {}),
        'X-Requested-With': 'XMLHttpRequest',
        'X-Auth-Transport': 'cookie',
        ...(inMemoryAccessToken ? { Authorization: `Bearer ${inMemoryAccessToken}` } : {}),
      },
      body: file,
    });
    const text = await res.text();
    const payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      throw new Error(typeof payload.error === 'string' ? payload.error : `Media upload failed (${res.status})`);
    }
    return payload as {
      url: string;
      type: 'image' | 'video' | 'audio' | 'document';
      mimeType: string;
      sizeBytes: number;
    };
  },

  createPost: (body: {
    content: string;
    media?: Array<{ type: 'image' | 'video'; url: string; alt?: string }>;
    studyRoomId?: string;
  }) => apiRequest<{ post: PostView }>('/api/posts', { method: 'POST', body: JSON.stringify(body) }),

  editPost: (id: string, content: string) =>
    apiRequest<{ post: PostView }>(`/api/posts/${id}`, { method: 'PATCH', body: JSON.stringify({ content }) }),

  deletePost: (id: string) => apiRequest<{ ok: boolean }>(`/api/posts/${id}`, { method: 'DELETE' }),

  reactPost: (id: string, type: ReactionType) =>
    apiRequest<{ post: PostView }>(`/api/posts/${id}/react`, { method: 'POST', body: JSON.stringify({ type }) }),

  repostPost: (id: string) => apiRequest<{ post: PostView }>(`/api/posts/${id}/repost`, { method: 'POST' }),
  sharePost: (id: string) => apiRequest<{ post: PostView }>(`/api/posts/${id}/share`, { method: 'POST' }),
  trackPostView: (id: string) => apiRequest<{ ok: boolean; viewCount: number }>(`/api/posts/${id}/view`, { method: 'POST' }),
  bookmarkPost: (id: string) => apiRequest<{ post: PostView }>(`/api/posts/${id}/bookmark`, { method: 'POST' }),

  // Personalized RSS Web & Campus News
  getRssNews: () => apiRequest<{ items: RssNewsItemView[]; lastFetchedAt: string | null }>('/api/news'),
  refreshRssNews: () =>
    apiRequest<{ ok: boolean; lastFetchedAt: string | null; count: number }>('/api/news/refresh', { method: 'POST' }),

  getComments: (postId: string) => apiRequest<{ comments: PostCommentView[] }>(`/api/posts/${postId}/comments`),
  addComment: (postId: string, content: string, parentCommentId?: string | null) =>
    apiRequest<{ comment: PostCommentView; post?: PostView }>(`/api/posts/${postId}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content, parentCommentId: parentCommentId ?? null }),
    }),
  deleteComment: (postId: string, commentId: string) =>
    apiRequest<{ ok: boolean; post?: PostView }>(`/api/posts/${postId}/comments/${commentId}`, { method: 'DELETE' }),

  // Connections
  discoverStudents: (
    params: { q?: string; universityId?: string; facultyId?: string; departmentId?: string; interest?: string } = {},
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.universityId) qs.set('universityId', params.universityId);
    if (params.facultyId) qs.set('facultyId', params.facultyId);
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.interest) qs.set('interest', params.interest);
    return apiRequest<{
      students: PublicUserProfile[];
      incomingRequests: Array<{ id: string; requester: PublicUserProfile; createdAt: string }>;
    }>(`/api/students/discover?${qs.toString()}`, { signal });
  },

  toggleFollow: (targetUserId: string) =>
    apiRequest<{ following: boolean; profile: PublicUserProfile }>('/api/connections/follow', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  requestConnection: (targetUserId: string) =>
    apiRequest<{ status: string; profile: PublicUserProfile }>('/api/connections/request', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),

  respondConnection: (connectionId: string, action: 'accept' | 'decline') =>
    apiRequest<{ ok: boolean }>('/api/connections/respond', {
      method: 'POST',
      body: JSON.stringify({ connectionId, action }),
    }),

  submitReport: (body: { targetType: 'post' | 'listing' | 'user' | 'challenge_submission'; targetId: string; reason: string }) =>
    apiRequest<{ ok: boolean }>('/api/reports', { method: 'POST', body: JSON.stringify(body) }),

  // Messaging & Notifications
  getConversations: () => apiRequest<{ conversations: ConversationView[] }>('/api/conversations'),
  createConversation: (body: { type: 'direct' | 'group'; title?: string; participantIds: string[] }) =>
    apiRequest<{ conversation: ConversationView }>('/api/conversations', { method: 'POST', body: JSON.stringify(body) }),
  getMessages: (conversationId: string) =>
    apiRequest<{ messages: MessageView[] }>(`/api/conversations/${conversationId}/messages`),
  sendMessage: (conversationId: string, body: { content: string; attachmentUrl?: string; attachmentName?: string }) =>
    apiRequest<{ message: MessageView }>(`/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  markConversationRead: (conversationId: string) =>
    apiRequest<{ ok: boolean }>(`/api/conversations/${conversationId}/read`, { method: 'POST' }),
  deleteMessage: (id: string) => apiRequest<{ ok: boolean }>(`/api/messages/${id}`, { method: 'DELETE' }),

  getNotifications: () =>
    apiRequest<{ notifications: NotificationView[]; unreadCount: number; preferences: NotificationPreferences }>(
      '/api/notifications',
    ),
  markAllNotificationsRead: () => apiRequest<{ ok: boolean }>('/api/notifications/read-all', { method: 'POST' }),
  markNotificationRead: (id: string) => apiRequest<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH' }),
  updateNotificationPrefs: (prefs: NotificationPreferences) =>
    apiRequest<{ preferences: NotificationPreferences }>('/api/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),

  // Marketplace
  getMarketplace: (
    params: { universityId?: string; categoryId?: string; q?: string; saved?: boolean } = {},
    signal?: AbortSignal,
  ) => {
    const qs = new URLSearchParams();
    if (params.universityId) qs.set('universityId', params.universityId);
    if (params.categoryId) qs.set('categoryId', params.categoryId);
    if (params.q) qs.set('q', params.q);
    if (params.saved) qs.set('saved', 'true');
    return apiRequest<{ categories: MarketplaceCategory[]; listings: MarketplaceListingView[] }>(
      `/api/marketplace?${qs.toString()}`,
      { signal },
    );
  },
  createListing: (body: {
    title: string;
    description: string;
    categoryId: string;
    priceNgn: number;
    condition: 'new' | 'fairly_used' | 'used';
    campusLocation: string;
    imageUrl?: string;
  }) => apiRequest<{ listing: MarketplaceListingView }>('/api/marketplace', { method: 'POST', body: JSON.stringify(body) }),
  updateListing: (id: string, body: { status?: 'active' | 'reserved' | 'expired'; priceNgn?: number }) =>
    apiRequest<{ listing: MarketplaceListingView }>(`/api/marketplace/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteListing: (id: string) => apiRequest<{ ok: boolean }>(`/api/marketplace/${id}`, { method: 'DELETE' }),
  toggleSaveListing: (id: string) =>
    apiRequest<{ listing: MarketplaceListingView }>(`/api/marketplace/${id}/save`, { method: 'POST' }),

  // Academic Library & AI
  getLibrary: (params: { universityId?: string; facultyId?: string; departmentId?: string; type?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.universityId) qs.set('universityId', params.universityId);
    if (params.facultyId) qs.set('facultyId', params.facultyId);
    if (params.departmentId) qs.set('departmentId', params.departmentId);
    if (params.type) qs.set('type', params.type);
    if (params.q) qs.set('q', params.q);
    return apiRequest<{ resources: AcademicResourceView[] }>(`/api/library?${qs.toString()}`);
  },
  uploadResource: (body: {
    title: string;
    courseCode: string;
    courseTitle: string;
    description: string;
    resourceType: string;
    level: number;
    fileUrl?: string;
    fileName?: string;
    mimeType?: string;
    fileSizeKb?: number;
  }) => apiRequest<{ resource: AcademicResourceView }>('/api/library', { method: 'POST', body: JSON.stringify(body) }),
  bookmarkResource: (id: string) =>
    apiRequest<{ resource: AcademicResourceView }>(`/api/library/${id}/bookmark`, { method: 'POST' }),
  rateResource: (id: string, rating: number, feedback?: string) =>
    apiRequest<{ resource: AcademicResourceView }>(`/api/library/${id}/rate`, {
      method: 'POST',
      body: JSON.stringify({ rating, feedback }),
    }),
  askAiStudy: (body: { mode: string; courseCode?: string; prompt: string }) =>
    apiRequest<{ answer: string }>('/api/ai/study', { method: 'POST', body: JSON.stringify(body) }),

  // Opportunities & Events
  getOpportunities: (params: { type?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.type) qs.set('type', params.type);
    if (params.q) qs.set('q', params.q);
    return apiRequest<{ opportunities: OpportunityView[] }>(`/api/opportunities?${qs.toString()}`);
  },
  submitOpportunity: (body: {
    title: string;
    organization: string;
    type: string;
    location: string;
    deadlineAt: string;
    description: string;
    applyUrl: string;
  }) => apiRequest<{ ok: boolean; status: string }>('/api/opportunities', { method: 'POST', body: JSON.stringify(body) }),
  toggleSaveOpportunity: (id: string) =>
    apiRequest<{ isSaved: boolean }>(`/api/opportunities/${id}/save`, { method: 'POST' }),

  getEvents: (params: { category?: string; universityId?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.universityId) qs.set('universityId', params.universityId);
    return apiRequest<{ events: CampusEventView[] }>(`/api/events?${qs.toString()}`);
  },
  createEvent: (body: {
    title: string;
    category: 'announcement' | 'news' | 'event';
    organizer: string;
    location: string;
    startsAt: string;
    description: string;
  }) => apiRequest<{ ok: boolean; id: string }>('/api/events', { method: 'POST', body: JSON.stringify(body) }),
  toggleEventBookmark: (id: string, reminder = false) =>
    apiRequest<{ ok: boolean }>(`/api/events/${id}/bookmark`, { method: 'POST', body: JSON.stringify({ reminder }) }),

  // StoryMode, Podcasts, Challenges
  getStories: () => apiRequest<{ stories: StoryView[] }>('/api/stories'),
  publishStory: (
    body:
      | {
          title: string;
          synopsis: string;
          genre: string;
          storyType?: 'interactive' | 'static';
          coverUrl?: string;
          startNodeId: string;
          chapters: StoryChapterView[];
          nodes: Record<string, StoryNodeView>;
        }
      | {
          title: string;
          synopsis: string;
          genre: string;
          storyType?: 'interactive' | 'static';
          coverUrl?: string;
          openingNarrative: string;
          choiceALabel: string;
          outcomeANarrative: string;
          choiceBLabel: string;
          outcomeBNarrative: string;
        },
  ) => apiRequest<{ ok: boolean; id: string }>('/api/stories', { method: 'POST', body: JSON.stringify(body) }),
  saveStoryProgress: (id: string, nodeId: string) =>
    apiRequest<{ ok: boolean }>(`/api/stories/${id}/progress`, { method: 'POST', body: JSON.stringify({ nodeId }) }),
  likeStory: (id: string) => apiRequest<{ ok: boolean }>(`/api/stories/${id}/like`, { method: 'POST' }),
  getStoryComments: (id: string) =>
    apiRequest<{ comments: Array<{ id: string; author: PublicUserProfile; content: string; createdAt: string }> }>(
      `/api/stories/${id}/comments`,
    ),
  addStoryComment: (id: string, content: string) =>
    apiRequest<{ ok: boolean }>(`/api/stories/${id}/comments`, { method: 'POST', body: JSON.stringify({ content }) }),

  getPodcasts: (q?: string) =>
    apiRequest<{ podcasts: PodcastView[] }>(`/api/podcasts${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  getPodcastCreatorStatus: () =>
    apiRequest<{ approved: boolean; latestRequest: PodcastCreatorRequestView | null }>('/api/podcasts/creator-request'),
  requestPodcastCreatorAccess: (body: { showConcept: string; sampleTopic: string; category: string }) =>
    apiRequest<{ request: PodcastCreatorRequestView }>('/api/podcasts/creator-request', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  publishPodcast: (body: {
    title: string;
    description: string;
    category: string;
    coverUrl?: string;
    episodeTitle: string;
    episodeDescription?: string;
    audioUrl?: string;
    durationSeconds?: number;
  }) => apiRequest<{ ok: boolean; podcastId: string }>('/api/podcasts', { method: 'POST', body: JSON.stringify(body) }),
  addPodcastEpisode: (
    podcastId: string,
    body: { title: string; description?: string; audioUrl?: string; durationSeconds?: number },
  ) =>
    apiRequest<{ episode: PodcastEpisodeView }>(`/api/podcasts/${podcastId}/episodes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  saveEpisodeProgress: (id: string, progressSeconds: number) =>
    apiRequest<{ ok: boolean }>(`/api/podcasts/episodes/${id}/progress`, {
      method: 'POST',
      body: JSON.stringify({ progressSeconds }),
    }),
  likeEpisode: (id: string) => apiRequest<{ ok: boolean }>(`/api/podcasts/episodes/${id}/like`, { method: 'POST' }),

  getChallenges: () => apiRequest<{ challenges: ChallengeView[] }>('/api/challenges'),
  createChallenge: (body: {
    title: string;
    description: string;
    category: string;
    prizeLabel: string;
    deadlineAt: string;
  }) => apiRequest<{ ok: boolean }>('/api/challenges', { method: 'POST', body: JSON.stringify(body) }),
  submitChallengeEntry: (id: string, body: { title: string; summary: string; linkUrl: string }) =>
    apiRequest<{ ok: boolean }>(`/api/challenges/${id}/submit`, { method: 'POST', body: JSON.stringify(body) }),
  voteChallengeEntry: (id: string, submissionId: string) =>
    apiRequest<{ ok: boolean }>(`/api/challenges/${id}/vote`, {
      method: 'POST',
      body: JSON.stringify({ submissionId }),
    }),

  // Study Rooms (Collaborative Whiteboards, Docs, Voice Notes, Chat)
  getStudyRooms: () => apiRequest<{ rooms: StudyRoomView[] }>('/api/study-rooms'),
  createStudyRoom: (body: { title: string; courseCode: string; description?: string; isPublic?: boolean }) =>
    apiRequest<{ room: StudyRoomView }>('/api/study-rooms', { method: 'POST', body: JSON.stringify(body) }),
  getStudyRoom: (id: string) => apiRequest<{ room: StudyRoomView }>(`/api/study-rooms/${id}`),
  inviteToStudyRoom: (roomId: string, userIds: string[]) =>
    apiRequest<{ room: StudyRoomView }>(`/api/study-rooms/${roomId}/invite`, {
      method: 'POST',
      body: JSON.stringify({ userIds }),
    }),
  addWhiteboardStrokes: (
    roomId: string,
    strokes: Array<{
      id?: string;
      tool: StudyRoomStroke['tool'];
      color: string;
      width: number;
      points: Array<{ x: number; y: number }>;
      text?: string;
    }>,
  ) =>
    apiRequest<{ ok: boolean; strokes: StudyRoomStroke[] }>(`/api/study-rooms/${roomId}/whiteboard/strokes`, {
      method: 'POST',
      body: JSON.stringify({ strokes }),
    }),
  clearStudyWhiteboard: (roomId: string) =>
    apiRequest<{ ok: boolean }>(`/api/study-rooms/${roomId}/whiteboard/clear`, { method: 'POST' }),
  saveStudyRoomDoc: (
    roomId: string,
    body: { id?: string; title: string; content: string; fileUrl?: string; fileName?: string },
  ) => apiRequest<{ doc: StudyRoomDoc }>(`/api/study-rooms/${roomId}/docs`, { method: 'POST', body: JSON.stringify(body) }),
  addStudyRoomVoiceNote: (roomId: string, body: { title: string; audioUrl: string; durationSeconds?: number }) =>
    apiRequest<{ voiceNote: StudyRoomVoiceNote }>(`/api/study-rooms/${roomId}/voicenotes`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  sendStudyRoomMessage: (roomId: string, content: string) =>
    apiRequest<{ message: StudyRoomMessage }>(`/api/study-rooms/${roomId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  // Communities & Departmental Associations
  getCommunities: (params: { category?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.q) qs.set('q', params.q);
    return apiRequest<{ communities: CommunityView[] }>(`/api/communities?${qs.toString()}`);
  },
  createCommunity: (body: {
    name: string;
    category: CommunityCategory;
    description: string;
    departmentId?: string;
    coverUrl?: string;
  }) => apiRequest<{ community: CommunityView }>('/api/communities', { method: 'POST', body: JSON.stringify(body) }),
  toggleJoinCommunity: (id: string) =>
    apiRequest<{ community: CommunityView }>(`/api/communities/${id}/join`, { method: 'POST' }),
  createCommunityPost: (
    id: string,
    body: { content: string; attachmentUrl?: string; attachmentName?: string; isPinned?: boolean },
  ) =>
    apiRequest<{ post: CommunityPostView; community: CommunityView }>(`/api/communities/${id}/posts`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  togglePinCommunityPost: (communityId: string, postId: string) =>
    apiRequest<{ community: CommunityView }>(`/api/communities/${communityId}/posts/${postId}/pin`, {
      method: 'PATCH',
    }),

  // Admin Console
  getAdminOverview: () =>
    apiRequest<{
      analytics: AdminAnalyticsSummary;
      reports: ModerationReportView[];
      verifications: VerificationRequestView[];
      podcastCreatorRequests: PodcastCreatorRequestView[];
      students: PublicUserProfile[];
      pendingOpportunities: Array<{ id: string; title: string; organization: string; type: string; description: string }>;
      auditLogs: AuditLogView[];
    }>('/api/admin/overview'),
  decideVerification: (id: string, decision: 'verified' | 'rejected') =>
    apiRequest<{ ok: boolean }>(`/api/admin/verifications/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  decidePodcastRequest: (id: string, decision: 'approved' | 'rejected') =>
    apiRequest<{ ok: boolean }>(`/api/admin/podcast-requests/${id}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  resolveReport: (id: string, action: 'resolve' | 'dismiss', removeTarget: boolean) =>
    apiRequest<{ ok: boolean }>(`/api/admin/reports/${id}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ action, removeTarget }),
    }),
  suspendUser: (id: string, suspended: boolean) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${id}/suspend`, {
      method: 'PATCH',
      body: JSON.stringify({ suspended }),
    }),
  updateUserRole: (id: string, role: UserRole) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  moderateOpportunity: (id: string, decision: 'approved' | 'rejected') =>
    apiRequest<{ ok: boolean }>(`/api/admin/opportunities/${id}/moderate`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  createUniversity: (body: {
    name: string;
    shortName: string;
    city: string;
    country: string;
    domain: string;
    motto: string;
  }) => apiRequest<{ ok: boolean }>('/api/admin/universities', { method: 'POST', body: JSON.stringify(body) }),
};
