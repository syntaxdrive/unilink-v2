import type { PublicUserProfile } from '../shared/types.ts';
import { CURRENT_SCHEMA_VERSION, type DatabaseSnapshot } from '../server/db/schema.ts';
import { buildInitialSeed } from '../server/db/seed.ts';
import type { D1Database, D1PreparedStatement } from './types.ts';

const ARRAY_COLLECTIONS: ReadonlyArray<keyof DatabaseSnapshot> = [
  'universities',
  'faculties',
  'departments',
  'programmes',
  'courses',
  'users',
  'userProfiles',
  'sessions',
  'verificationTokens',
  'verificationRequests',
  'posts',
  'comments',
  'reactions',
  'reposts',
  'bookmarks',
  'follows',
  'connections',
  'conversations',
  'conversationParticipants',
  'messages',
  'marketplaceCategories',
  'marketplaceListings',
  'savedListings',
  'stories',
  'storyProgress',
  'storyLikes',
  'storyComments',
  'podcasts',
  'podcastEpisodes',
  'episodeLikes',
  'episodeProgress',
  'podcastCreatorRequests',
  'challenges',
  'challengeSubmissions',
  'challengeVotes',
  'academicResources',
  'resourceRatings',
  'resourceBookmarks',
  'opportunities',
  'savedOpportunities',
  'events',
  'eventBookmarks',
  'studyRooms',
  'communities',
  'communityPosts',
  'userInteractions',
  'notifications',
  'notificationPreferences',
  'reports',
  'moderationActions',
  'auditLogs',
];

const USER_ID_KEYED = new Set<keyof DatabaseSnapshot>([
  'userProfiles',
  'notificationPreferences',
  'userInteractions',
]);

const D1_BATCH_SIZE = 40;

function createEmptySnapshot(): DatabaseSnapshot {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    migrationsApplied: ['001_initial_unilink_schema', '002_collaboration_communities_media'],
    universities: [],
    faculties: [],
    departments: [],
    programmes: [],
    courses: [],
    users: [],
    userProfiles: [],
    sessions: [],
    verificationTokens: [],
    verificationRequests: [],
    posts: [],
    comments: [],
    reactions: [],
    reposts: [],
    bookmarks: [],
    follows: [],
    connections: [],
    conversations: [],
    conversationParticipants: [],
    messages: [],
    marketplaceCategories: [],
    marketplaceListings: [],
    savedListings: [],
    stories: [],
    storyProgress: [],
    storyLikes: [],
    storyComments: [],
    podcasts: [],
    podcastEpisodes: [],
    episodeLikes: [],
    episodeProgress: [],
    podcastCreatorRequests: [],
    challenges: [],
    challengeSubmissions: [],
    challengeVotes: [],
    academicResources: [],
    resourceRatings: [],
    resourceBookmarks: [],
    opportunities: [],
    savedOpportunities: [],
    events: [],
    eventBookmarks: [],
    studyRooms: [],
    communities: [],
    communityPosts: [],
    rssNewsCache: { lastFetchedAt: null, items: [] },
    userInteractions: [],
    notifications: [],
    notificationPreferences: [],
    reports: [],
    moderationActions: [],
    auditLogs: [],
  };
}

function getRecordId(collection: keyof DatabaseSnapshot, item: Record<string, unknown>): string | null {
  if (USER_ID_KEYED.has(collection)) {
    return typeof item.userId === 'string' && item.userId ? item.userId : null;
  }
  return typeof item.id === 'string' && item.id ? item.id : null;
}

function getRecordUniversityId(item: Record<string, unknown>): string | null {
  return typeof item.universityId === 'string' && item.universityId ? item.universityId : null;
}

async function runBatched(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += D1_BATCH_SIZE) {
    const slice = statements.slice(i, i + D1_BATCH_SIZE);
    if (slice.length > 0) {
      await db.batch(slice);
    }
  }
}

export class D1DatabaseStore {
  public data: DatabaseSnapshot;
  private db: D1Database;
  private persistedIndex = new Map<string, string>();
  private persistedRssJson = '';
  private onlineUsers = new Set<string>();
  private writeChain: Promise<void> = Promise.resolve();

  private constructor(db: D1Database, data: DatabaseSnapshot) {
    this.db = db;
    this.data = data;
  }

  public static async loadOrInitialize(db: D1Database): Promise<D1DatabaseStore> {
    const metaRow = await db
      .prepare('SELECT value FROM unilink_meta WHERE key = ?')
      .bind('schema_version')
      .first<{ value: string }>();

    if (!metaRow) {
      const seeded = buildInitialSeed(createEmptySnapshot());
      const store = new D1DatabaseStore(db, seeded);
      await store.commitFull();
      return store;
    }

    const snapshot = createEmptySnapshot();
    const recordRows = await db
      .prepare('SELECT collection, record_id, payload_json FROM unilink_records')
      .all<{ collection: string; record_id: string; payload_json: string }>();

    const collectionSet = new Set<string>(ARRAY_COLLECTIONS as readonly string[]);
    const persistedIndex = new Map<string, string>();

    for (const row of recordRows.results ?? []) {
      if (!collectionSet.has(row.collection)) continue;
      try {
        const parsed = JSON.parse(row.payload_json) as unknown;
        (snapshot[row.collection as keyof DatabaseSnapshot] as unknown[]).push(parsed);
        persistedIndex.set(`${row.collection}\0${row.record_id}`, row.payload_json);
      } catch {
        // Skip malformed record row
      }
    }

    const rssRow = await db
      .prepare('SELECT value FROM unilink_meta WHERE key = ?')
      .bind('rss_news_cache')
      .first<{ value: string }>();

    let persistedRssJson = '';
    if (rssRow?.value) {
      try {
        snapshot.rssNewsCache = JSON.parse(rssRow.value) as DatabaseSnapshot['rssNewsCache'];
        persistedRssJson = rssRow.value;
      } catch {
        snapshot.rssNewsCache = { lastFetchedAt: null, items: [] };
      }
    }

    snapshot.schemaVersion = CURRENT_SCHEMA_VERSION;
    const store = new D1DatabaseStore(db, snapshot);
    store.persistedIndex = persistedIndex;
    store.persistedRssJson = persistedRssJson;
    return store;
  }

  public setOnlineUsers(userIds: string[]): void {
    this.onlineUsers = new Set(userIds);
  }

  public setUserOnline(userId: string, online: boolean): void {
    if (online) this.onlineUsers.add(userId);
    else this.onlineUsers.delete(userId);
  }

  public isUserOnline(userId: string): boolean {
    return this.onlineUsers.has(userId);
  }

  public hasAnySuperAdmin(): boolean {
    return this.data.users.some((u) => u.role === 'super_admin' && !u.isSuspended);
  }

  public async commitFull(): Promise<void> {
    this.persistedIndex.clear();
    this.persistedRssJson = '';
    await this.commit();
  }

  public async commit(): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const nowIso = new Date().toISOString();
      const statements: D1PreparedStatement[] = [];
      const nextIndex = new Map<string, string>();
      const seenKeys = new Set<string>();

      for (const collection of ARRAY_COLLECTIONS) {
        const items = this.data[collection] as unknown as Array<Record<string, unknown>>;
        if (!Array.isArray(items)) continue;

        for (const item of items) {
          const recordId = getRecordId(collection, item);
          if (!recordId) continue;
          const mapKey = `${collection}\0${recordId}`;
          const json = JSON.stringify(item);
          seenKeys.add(mapKey);
          nextIndex.set(mapKey, json);

          if (this.persistedIndex.get(mapKey) !== json) {
            statements.push(
              this.db
                .prepare(
                  `INSERT INTO unilink_records (collection, record_id, university_id, payload_json, updated_at)
                   VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(collection, record_id) DO UPDATE SET
                     university_id = excluded.university_id,
                     payload_json = excluded.payload_json,
                     updated_at = excluded.updated_at`,
                )
                .bind(collection, recordId, getRecordUniversityId(item), json, nowIso),
            );

            // Keep lightweight auth/session index tables synced for Durable Object lookups
            if (collection === 'sessions') {
              statements.push(
                this.db
                  .prepare(
                    `INSERT INTO unilink_sessions (id, user_id, family_id, refresh_token_hash, is_revoked, expires_at, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT(id) DO UPDATE SET
                       user_id = excluded.user_id,
                       family_id = excluded.family_id,
                       refresh_token_hash = excluded.refresh_token_hash,
                       is_revoked = excluded.is_revoked,
                       expires_at = excluded.expires_at,
                       updated_at = excluded.updated_at`,
                  )
                  .bind(
                    recordId,
                    String(item.userId ?? ''),
                    String(item.familyId ?? ''),
                    String(item.refreshTokenHash ?? ''),
                    item.isRevoked ? 1 : 0,
                    String(item.expiresAt ?? ''),
                    nowIso,
                  ),
              );
            } else if (collection === 'users') {
              statements.push(
                this.db
                  .prepare(
                    `INSERT INTO unilink_users_index (id, email, role, university_id, is_suspended, updated_at)
                     VALUES (?, ?, ?, ?, ?, ?)
                     ON CONFLICT(id) DO UPDATE SET
                       email = excluded.email,
                       role = excluded.role,
                       university_id = excluded.university_id,
                       is_suspended = excluded.is_suspended,
                       updated_at = excluded.updated_at`,
                  )
                  .bind(
                    recordId,
                    String(item.email ?? '').toLowerCase(),
                    String(item.role ?? 'student'),
                    String(item.universityId ?? ''),
                    item.isSuspended ? 1 : 0,
                    nowIso,
                  ),
              );
            }
          }
        }
      }

      for (const oldKey of this.persistedIndex.keys()) {
        if (seenKeys.has(oldKey)) continue;
        const sepIdx = oldKey.indexOf('\0');
        if (sepIdx <= 0) continue;
        const collection = oldKey.slice(0, sepIdx);
        const recordId = oldKey.slice(sepIdx + 1);
        statements.push(
          this.db
            .prepare('DELETE FROM unilink_records WHERE collection = ? AND record_id = ?')
            .bind(collection, recordId),
        );
        if (collection === 'sessions') {
          statements.push(this.db.prepare('DELETE FROM unilink_sessions WHERE id = ?').bind(recordId));
        } else if (collection === 'users') {
          statements.push(this.db.prepare('DELETE FROM unilink_users_index WHERE id = ?').bind(recordId));
        }
      }

      const rssJson = JSON.stringify(this.data.rssNewsCache ?? { lastFetchedAt: null, items: [] });
      if (rssJson !== this.persistedRssJson) {
        statements.push(
          this.db
            .prepare(
              `INSERT INTO unilink_meta (key, value, updated_at)
               VALUES (?, ?, ?)
               ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            )
            .bind('rss_news_cache', rssJson, nowIso),
        );
      }

      statements.push(
        this.db
          .prepare(
            `INSERT INTO unilink_meta (key, value, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          )
          .bind('schema_version', String(CURRENT_SCHEMA_VERSION), nowIso),
      );

      await runBatched(this.db, statements);
      this.persistedIndex = nextIndex;
      this.persistedRssJson = rssJson;
    });

    return this.writeChain;
  }

  public buildPublicProfile(userId: string, viewerId?: string): PublicUserProfile | null {
    const user = this.data.users.find((u) => u.id === userId);
    const profile = this.data.userProfiles.find((p) => p.userId === userId);
    if (!user || !profile) return null;

    const university = this.data.universities.find((u) => u.id === profile.universityId);
    const faculty = this.data.faculties.find((f) => f.id === profile.facultyId);
    const department = this.data.departments.find((d) => d.id === profile.departmentId);

    const followerCount = this.data.follows.filter((f) => f.targetUserId === userId).length;
    const followingCount = this.data.follows.filter((f) => f.followerId === userId).length;
    const isFollowing = viewerId
      ? this.data.follows.some((f) => f.followerId === viewerId && f.targetUserId === userId)
      : false;

    let connectionStatus: PublicUserProfile['connectionStatus'] = 'none';
    if (viewerId && viewerId !== userId) {
      const conn = this.data.connections.find(
        (c) =>
          (c.requesterId === viewerId && c.recipientId === userId) ||
          (c.requesterId === userId && c.recipientId === viewerId),
      );
      if (conn) {
        if (conn.status === 'accepted') connectionStatus = 'connected';
        else if (conn.status === 'pending') {
          connectionStatus = conn.requesterId === viewerId ? 'pending_sent' : 'pending_received';
        }
      }
    }

    return {
      id: user.id,
      handle: profile.handle,
      displayName: profile.displayName,
      headline: profile.headline ?? '',
      pronouns: profile.pronouns ?? '',
      location: profile.location ?? '',
      universityId: profile.universityId,
      universityName: university?.name,
      universityShortName: university?.shortName,
      facultyId: profile.facultyId,
      facultyName: faculty?.name,
      departmentId: profile.departmentId,
      departmentName: profile.departmentCustom?.trim() || department?.name,
      departmentCustom: profile.departmentCustom ?? '',
      level: profile.level,
      bio: profile.bio,
      interests: profile.interests,
      skills: profile.skills ?? [],
      socialLinks: profile.socialLinks ?? [],
      certifications: profile.certifications ?? [],
      avatarUrl: profile.avatarUrl,
      coverUrl: profile.coverUrl,
      visibility: profile.visibility,
      verificationStatus: profile.verificationStatus,
      isPodcastCreator: Boolean(
        profile.isPodcastCreator || ['university_admin', 'super_admin'].includes(user.role),
      ),
      role: user.role,
      isSuspended: user.isSuspended,
      followerCount,
      followingCount,
      isFollowing,
      connectionStatus,
      isOnline: this.isUserOnline(userId),
      createdAt: user.createdAt,
    };
  }

  public createNotification(params: {
    userId: string;
    type: DatabaseSnapshot['notifications'][number]['type'];
    title: string;
    body: string;
    targetTab: string;
    targetId?: string | null;
  }) {
    const prefRecord = this.data.notificationPreferences.find((p) => p.userId === params.userId);
    if (prefRecord) {
      const p = prefRecord.prefs;
      if (['like', 'comment', 'mention', 'repost', 'follow', 'connection', 'study_room'].includes(params.type) && !p.social) return null;
      if (params.type === 'message' && !p.messages) return null;
      if (params.type === 'marketplace' && !p.marketplace) return null;
      if (['event', 'announcement', 'podcast'].includes(params.type) && !p.events) return null;
      if (params.type === 'challenge' && !p.challenges) return null;
    }

    const record = {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      userId: params.userId,
      type: params.type,
      title: params.title,
      body: params.body,
      targetTab: params.targetTab,
      targetId: params.targetId ?? null,
      isRead: false,
      createdAt: new Date().toISOString(),
    };
    this.data.notifications.unshift(record);
    return record;
  }

  public appendAuditLog(params: {
    actorId: string;
    actorRole: DatabaseSnapshot['auditLogs'][number]['actorRole'];
    universityId: string | null;
    action: string;
    targetType: string;
    targetId: string;
    details: string;
  }) {
    this.data.auditLogs.unshift({
      id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      actorId: params.actorId,
      actorRole: params.actorRole,
      universityId: params.universityId,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId,
      details: params.details,
      createdAt: new Date().toISOString(),
    });
  }
}
