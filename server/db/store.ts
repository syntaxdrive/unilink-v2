import fs from 'node:fs';
import path from 'node:path';
import type { PublicUserProfile } from '../../shared/types.ts';
import { CURRENT_SCHEMA_VERSION, type DatabaseSnapshot } from './schema.ts';
import { buildInitialSeed } from './seed.ts';

export function createEmptySnapshot(): DatabaseSnapshot {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    migrationsApplied: ['001_initial_unilink_schema'],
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

function runMigrations(snapshot: DatabaseSnapshot): DatabaseSnapshot {
  if (!snapshot.migrationsApplied) {
    snapshot.migrationsApplied = [];
  }
  if (!snapshot.migrationsApplied.includes('001_initial_unilink_schema')) {
    snapshot.migrationsApplied.push('001_initial_unilink_schema');
  }
  if (!snapshot.migrationsApplied.includes('002_collaboration_communities_media')) {
    snapshot.migrationsApplied.push('002_collaboration_communities_media');
    snapshot.podcastCreatorRequests = snapshot.podcastCreatorRequests ?? [];
    snapshot.studyRooms = snapshot.studyRooms ?? [];
    snapshot.communities = snapshot.communities ?? [];
    snapshot.communityPosts = snapshot.communityPosts ?? [];
    snapshot.rssNewsCache = snapshot.rssNewsCache ?? { lastFetchedAt: null, items: [] };
    snapshot.userInteractions = snapshot.userInteractions ?? [];
  }
  snapshot.schemaVersion = CURRENT_SCHEMA_VERSION;
  return snapshot;
}

function resolveDefaultDbPath(): string {
  const customDir = process.env.UNILINK_DATA_DIR?.trim();
  const dataDir = customDir ? path.resolve(customDir) : path.resolve(process.cwd(), '.data');
  return path.join(dataDir, 'unilink-store.json');
}

export class DatabaseStore {
  public data: DatabaseSnapshot;
  private filePath: string;
  private writeChain: Promise<void> = Promise.resolve();
  private onlineUsers = new Set<string>();

  constructor(filePath = resolveDefaultDbPath()) {
    this.filePath = filePath;
    this.data = this.loadOrInitialize();
  }

  private loadOrInitialize(): DatabaseSnapshot {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseSnapshot;
        return runMigrations({ ...createEmptySnapshot(), ...parsed });
      } catch (err) {
        console.error('Failed to parse existing database snapshot, re-initializing:', err);
      }
    }
    const seeded = runMigrations(buildInitialSeed(createEmptySnapshot()));
    this.writeSync(seeded);
    return seeded;
  }

  private serialize(snapshot: DatabaseSnapshot): string {
    return process.env.NODE_ENV === 'production'
      ? JSON.stringify(snapshot)
      : JSON.stringify(snapshot, null, 2);
  }

  private writeSync(snapshot: DatabaseSnapshot): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, this.serialize(snapshot), 'utf8');
    fs.renameSync(tmpPath, this.filePath);
  }

  public async commit(): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const dir = path.dirname(this.filePath);
      await fs.promises.mkdir(dir, { recursive: true });
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmpPath, this.serialize(this.data), 'utf8');
      await fs.promises.rename(tmpPath, this.filePath);
    });
    return this.writeChain;
  }

  public setUserOnline(userId: string, online: boolean): void {
    if (online) {
      this.onlineUsers.add(userId);
    } else {
      this.onlineUsers.delete(userId);
    }
  }

  public isUserOnline(userId: string): boolean {
    return this.onlineUsers.has(userId);
  }

  public hasAnySuperAdmin(): boolean {
    return this.data.users.some((u) => u.role === 'super_admin' && !u.isSuspended);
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
