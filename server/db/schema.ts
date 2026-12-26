import type {
  CertificationItem,
  CommunityCategory,
  NotificationPreferences,
  NotificationType,
  OpportunityType,
  PostMediaItem,
  ProfileVisibility,
  ReactionType,
  ResourceType,
  SocialLinkItem,
  StoryChapterView,
  StoryNodeView,
  StudyRoomDoc,
  StudyRoomMessage,
  StudyRoomStroke,
  StudyRoomVoiceNote,
  UserRole,
  VerificationStatus,
} from '../../shared/types.ts';

export const CURRENT_SCHEMA_VERSION = 2;

export interface UniversityRecord {
  id: string;
  name: string;
  shortName: string;
  city: string;
  country: string;
  domain: string;
  motto: string;
  isActive: boolean;
  createdAt: string;
}

export interface FacultyRecord {
  id: string;
  universityId: string;
  name: string;
  code: string;
}

export interface DepartmentRecord {
  id: string;
  universityId: string;
  facultyId: string;
  name: string;
  code: string;
}

export interface ProgrammeRecord {
  id: string;
  departmentId: string;
  name: string;
  degreeType: string;
  durationYears: number;
}

export interface CourseRecord {
  id: string;
  universityId: string;
  departmentId: string;
  code: string;
  title: string;
  level: number;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string | null;
  emailVerified: boolean;
  role: UserRole;
  universityId: string;
  isSuspended: boolean;
  isShowcaseOnly: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfileRecord {
  userId: string;
  handle: string;
  displayName: string;
  headline?: string;
  pronouns?: string;
  location?: string;
  universityId: string;
  facultyId: string;
  departmentId: string;
  departmentCustom?: string;
  level: number;
  bio: string;
  interests: string[];
  skills?: string[];
  socialLinks?: SocialLinkItem[];
  certifications?: CertificationItem[];
  avatarUrl: string;
  coverUrl: string;
  visibility: ProfileVisibility;
  verificationStatus: VerificationStatus;
  isPodcastCreator?: boolean;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  familyId: string;
  refreshTokenHash: string;
  deviceName: string;
  ipAddress: string;
  isRevoked: boolean;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
}

export interface VerificationTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  purpose: 'email_verify' | 'password_reset';
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface VerificationRequestRecord {
  id: string;
  userId: string;
  universityId: string;
  matricOrIdNote: string;
  status: VerificationStatus;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostRecord {
  id: string;
  universityId: string;
  authorId: string;
  content: string;
  hashtags: string[];
  mentions: string[];
  media: PostMediaItem[];
  studyRoomId?: string | null;
  shareCount?: number;
  viewCount?: number;
  isEdited: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommentRecord {
  id: string;
  postId: string;
  parentCommentId: string | null;
  authorId: string;
  content: string;
  mentions?: string[];
  deletedAt: string | null;
  createdAt: string;
}

export interface ReactionRecord {
  id: string;
  postId: string;
  userId: string;
  type: ReactionType;
  createdAt: string;
}

export interface RepostRecord {
  id: string;
  postId: string;
  userId: string;
  createdAt: string;
}

export interface BookmarkRecord {
  id: string;
  postId: string;
  userId: string;
  createdAt: string;
}

export interface FollowRecord {
  id: string;
  followerId: string;
  targetUserId: string;
  createdAt: string;
}

export interface ConnectionRecord {
  id: string;
  requesterId: string;
  recipientId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord {
  id: string;
  type: 'direct' | 'group';
  title: string;
  universityId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationParticipantRecord {
  id: string;
  conversationId: string;
  userId: string;
  role: 'member' | 'admin';
  lastReadAt: string | null;
  joinedAt: string;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  content: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  readByUserIds: string[];
  deletedAt: string | null;
  createdAt: string;
}

export interface MarketplaceCategoryRecord {
  id: string;
  name: string;
  slug: string;
}

export interface MarketplaceListingRecord {
  id: string;
  universityId: string;
  sellerId: string;
  categoryId: string;
  title: string;
  description: string;
  priceNgn: number;
  condition: 'new' | 'fairly_used' | 'used';
  campusLocation: string;
  imageUrl: string;
  status: 'active' | 'reserved' | 'expired' | 'removed';
  expiresAt: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavedListingRecord {
  id: string;
  listingId: string;
  userId: string;
  createdAt: string;
}

export interface StoryRecord {
  id: string;
  universityId: string;
  authorId: string;
  title: string;
  synopsis: string;
  genre: string;
  storyType?: 'interactive' | 'static';
  coverUrl: string;
  chapters: StoryChapterView[];
  nodes: Record<string, StoryNodeView>;
  startNodeId: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoryProgressRecord {
  id: string;
  storyId: string;
  userId: string;
  currentNodeId: string;
  updatedAt: string;
}

export interface StoryLikeRecord {
  id: string;
  storyId: string;
  userId: string;
  createdAt: string;
}

export interface StoryCommentRecord {
  id: string;
  storyId: string;
  authorId: string;
  content: string;
  createdAt: string;
}

export interface PodcastRecord {
  id: string;
  universityId: string;
  creatorId: string;
  title: string;
  description: string;
  category: string;
  coverUrl: string;
  createdAt: string;
}

export interface PodcastEpisodeRecord {
  id: string;
  podcastId: string;
  title: string;
  description: string;
  audioUrl: string;
  durationSeconds: number;
  episodeNumber: number;
  publishedAt: string;
}

export interface EpisodeLikeRecord {
  id: string;
  episodeId: string;
  userId: string;
  createdAt: string;
}

export interface EpisodeProgressRecord {
  id: string;
  episodeId: string;
  userId: string;
  progressSeconds: number;
  updatedAt: string;
}

export interface ChallengeRecord {
  id: string;
  universityId: string;
  creatorId: string;
  title: string;
  description: string;
  category: string;
  prizeLabel: string;
  bannerUrl: string;
  deadlineAt: string;
  status: 'open' | 'closed';
  createdAt: string;
}

export interface ChallengeSubmissionRecord {
  id: string;
  challengeId: string;
  authorId: string;
  title: string;
  summary: string;
  linkUrl: string;
  deletedAt: string | null;
  createdAt: string;
}

export interface ChallengeVoteRecord {
  id: string;
  challengeId: string;
  submissionId: string;
  userId: string;
  createdAt: string;
}

export interface AcademicResourceRecord {
  id: string;
  universityId: string;
  facultyId: string;
  departmentId: string;
  courseCode: string;
  courseTitle: string;
  level: number;
  title: string;
  description: string;
  resourceType: ResourceType;
  fileUrl: string;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeKb: number;
  uploaderId: string;
  downloadCount: number;
  deletedAt: string | null;
  createdAt: string;
}

export interface ResourceRatingRecord {
  id: string;
  resourceId: string;
  userId: string;
  rating: number;
  feedback: string;
  createdAt: string;
}

export interface ResourceBookmarkRecord {
  id: string;
  resourceId: string;
  userId: string;
  createdAt: string;
}

export interface OpportunityRecord {
  id: string;
  universityId: string;
  submittedBy: string;
  title: string;
  organization: string;
  type: OpportunityType;
  location: string;
  deadlineAt: string;
  description: string;
  applyUrl: string;
  status: 'approved' | 'pending' | 'rejected';
  createdAt: string;
}

export interface SavedOpportunityRecord {
  id: string;
  opportunityId: string;
  userId: string;
  createdAt: string;
}

export interface CampusEventRecord {
  id: string;
  universityId: string;
  title: string;
  category: 'announcement' | 'news' | 'event';
  organizer: string;
  location: string;
  startsAt: string;
  description: string;
  bannerUrl: string;
  createdBy: string;
  createdAt: string;
}

export interface EventBookmarkRecord {
  id: string;
  eventId: string;
  userId: string;
  reminderEnabled: boolean;
  createdAt: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  targetTab: string;
  targetId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPreferenceRecord {
  userId: string;
  prefs: NotificationPreferences;
  updatedAt: string;
}

export interface ReportRecord {
  id: string;
  universityId: string;
  reporterId: string;
  targetType: 'post' | 'listing' | 'user' | 'challenge_submission';
  targetId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationActionRecord {
  id: string;
  universityId: string;
  moderatorId: string;
  reportId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  notes: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorRole: UserRole;
  universityId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface PodcastCreatorRequestRecord {
  id: string;
  userId: string;
  universityId: string;
  showConcept: string;
  sampleTopic: string;
  category: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudyRoomRecord {
  id: string;
  universityId: string;
  creatorId: string;
  title: string;
  courseCode: string;
  description: string;
  isPublic: boolean;
  memberIds: string[];
  invitedUserIds: string[];
  whiteboardStrokes: StudyRoomStroke[];
  documents: StudyRoomDoc[];
  voiceNotes: StudyRoomVoiceNote[];
  messages: StudyRoomMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityRecord {
  id: string;
  universityId: string;
  departmentId?: string | null;
  name: string;
  slug: string;
  category: CommunityCategory;
  description: string;
  coverUrl: string;
  creatorId: string;
  memberIds: string[];
  createdAt: string;
}

export interface CommunityPostRecord {
  id: string;
  communityId: string;
  authorId: string;
  content: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  isPinned: boolean;
  createdAt: string;
}

export interface RssNewsCacheRecord {
  lastFetchedAt: string | null;
  items: Array<{
    id: string;
    title: string;
    link: string;
    summary: string;
    source: string;
    category: string;
    keywords: string[];
    publishedAt: string;
  }>;
}

export interface UserInteractionRecord {
  userId: string;
  watchedHashtags: Record<string, number>;
  likedHashtags: Record<string, number>;
  updatedAt: string;
}

export interface DatabaseSnapshot {
  schemaVersion: number;
  migrationsApplied: string[];
  universities: UniversityRecord[];
  faculties: FacultyRecord[];
  departments: DepartmentRecord[];
  programmes: ProgrammeRecord[];
  courses: CourseRecord[];
  users: UserRecord[];
  userProfiles: UserProfileRecord[];
  sessions: SessionRecord[];
  verificationTokens: VerificationTokenRecord[];
  verificationRequests: VerificationRequestRecord[];
  posts: PostRecord[];
  comments: CommentRecord[];
  reactions: ReactionRecord[];
  reposts: RepostRecord[];
  bookmarks: BookmarkRecord[];
  follows: FollowRecord[];
  connections: ConnectionRecord[];
  conversations: ConversationRecord[];
  conversationParticipants: ConversationParticipantRecord[];
  messages: MessageRecord[];
  marketplaceCategories: MarketplaceCategoryRecord[];
  marketplaceListings: MarketplaceListingRecord[];
  savedListings: SavedListingRecord[];
  stories: StoryRecord[];
  storyProgress: StoryProgressRecord[];
  storyLikes: StoryLikeRecord[];
  storyComments: StoryCommentRecord[];
  podcasts: PodcastRecord[];
  podcastEpisodes: PodcastEpisodeRecord[];
  episodeLikes: EpisodeLikeRecord[];
  episodeProgress: EpisodeProgressRecord[];
  podcastCreatorRequests: PodcastCreatorRequestRecord[];
  challenges: ChallengeRecord[];
  challengeSubmissions: ChallengeSubmissionRecord[];
  challengeVotes: ChallengeVoteRecord[];
  academicResources: AcademicResourceRecord[];
  resourceRatings: ResourceRatingRecord[];
  resourceBookmarks: ResourceBookmarkRecord[];
  opportunities: OpportunityRecord[];
  savedOpportunities: SavedOpportunityRecord[];
  events: CampusEventRecord[];
  eventBookmarks: EventBookmarkRecord[];
  studyRooms: StudyRoomRecord[];
  communities: CommunityRecord[];
  communityPosts: CommunityPostRecord[];
  rssNewsCache: RssNewsCacheRecord;
  userInteractions: UserInteractionRecord[];
  notifications: NotificationRecord[];
  notificationPreferences: NotificationPreferenceRecord[];
  reports: ReportRecord[];
  moderationActions: ModerationActionRecord[];
  auditLogs: AuditLogRecord[];
}
