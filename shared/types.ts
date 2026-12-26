export type UserRole = 'student' | 'moderator' | 'university_admin' | 'super_admin';

export type ProfileVisibility = 'public' | 'university_only' | 'connections_only';

export type VerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface University {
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

export interface Faculty {
  id: string;
  universityId: string;
  name: string;
  code: string;
}

export interface Department {
  id: string;
  universityId: string;
  facultyId: string;
  name: string;
  code: string;
}

export interface Programme {
  id: string;
  departmentId: string;
  name: string;
  degreeType: string;
  durationYears: number;
}

export interface Course {
  id: string;
  universityId: string;
  departmentId: string;
  code: string;
  title: string;
  level: number;
}

export type SocialPlatform =
  | 'github'
  | 'linkedin'
  | 'x'
  | 'portfolio'
  | 'instagram'
  | 'youtube'
  | 'other';

export interface SocialLinkItem {
  platform: SocialPlatform;
  label?: string;
  url: string;
}

export interface CertificationItem {
  id: string;
  title: string;
  issuer: string;
  year: string;
  credentialUrl?: string;
}

export interface PublicUserProfile {
  id: string;
  handle: string;
  displayName: string;
  headline?: string;
  pronouns?: string;
  location?: string;
  universityId: string;
  universityName?: string;
  universityShortName?: string;
  facultyId: string;
  facultyName?: string;
  departmentId: string;
  departmentName?: string;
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
  role: UserRole;
  isSuspended: boolean;
  followerCount: number;
  followingCount: number;
  isFollowing?: boolean;
  connectionStatus?: 'none' | 'pending_sent' | 'pending_received' | 'connected';
  isOnline?: boolean;
  createdAt: string;
}

export interface AuthenticatedSessionUser extends PublicUserProfile {
  email: string;
  emailVerified: boolean;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
  sessionId: string;
  user: AuthenticatedSessionUser;
}

export interface DeviceSessionView {
  id: string;
  deviceName: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export type ReactionType = 'like' | 'celebrate' | 'insightful' | 'support';

export interface PostMediaItem {
  id: string;
  type: 'image' | 'video';
  url: string;
  alt: string;
}

export interface PostCommentView {
  id: string;
  postId: string;
  parentCommentId: string | null;
  author: PublicUserProfile;
  content: string;
  mentions?: string[];
  createdAt: string;
}

export interface PostView {
  id: string;
  universityId: string;
  author: PublicUserProfile;
  content: string;
  hashtags: string[];
  mentions: string[];
  media: PostMediaItem[];
  studyRoomId?: string | null;
  reactionCounts: Record<ReactionType, number>;
  totalReactions: number;
  userReaction: ReactionType | null;
  commentCount: number;
  repostCount: number;
  shareCount: number;
  viewCount?: number;
  userReposted: boolean;
  userBookmarked: boolean;
  repostedBy?: PublicUserProfile[];
  isEdited: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationParticipantView {
  user: PublicUserProfile;
  role: 'member' | 'admin';
  lastReadAt: string | null;
}

export interface MessageView {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  attachmentUrl: string | null;
  attachmentName: string | null;
  readByUserIds: string[];
  deletedAt: string | null;
  createdAt: string;
}

export interface ConversationView {
  id: string;
  type: 'direct' | 'group';
  title: string;
  universityId: string;
  participants: ConversationParticipantView[];
  lastMessage: MessageView | null;
  unreadCount: number;
  updatedAt: string;
}

export interface MarketplaceCategory {
  id: string;
  name: string;
  slug: string;
}

export interface MarketplaceListingView {
  id: string;
  universityId: string;
  universityShortName?: string;
  seller: PublicUserProfile;
  categoryId: string;
  categoryName: string;
  title: string;
  description: string;
  priceNgn: number;
  condition: 'new' | 'fairly_used' | 'used';
  campusLocation: string;
  imageUrl: string;
  status: 'active' | 'reserved' | 'expired' | 'removed';
  expiresAt: string;
  isSaved: boolean;
  createdAt: string;
}

export interface StoryDecisionOption {
  id: string;
  label: string;
  nextNodeId: string;
}

export interface StoryNodeView {
  id: string;
  chapterId: string;
  title: string;
  narrative: string;
  imageUrl?: string | null;
  isEnding: boolean;
  choices: StoryDecisionOption[];
}

export interface StoryChapterView {
  id: string;
  order: number;
  title: string;
  summary: string;
  entryNodeId: string;
}

export interface StoryView {
  id: string;
  universityId: string;
  author: PublicUserProfile;
  title: string;
  synopsis: string;
  genre: string;
  storyType: 'interactive' | 'static';
  coverUrl: string;
  chapters: StoryChapterView[];
  nodes: Record<string, StoryNodeView>;
  startNodeId: string;
  likeCount: number;
  userLiked: boolean;
  commentCount: number;
  currentProgressNodeId: string | null;
  createdAt: string;
}

export interface PodcastEpisodeView {
  id: string;
  podcastId: string;
  title: string;
  description: string;
  audioUrl: string;
  durationSeconds: number;
  episodeNumber: number;
  likeCount: number;
  userLiked: boolean;
  progressSeconds: number;
  publishedAt: string;
}

export interface PodcastView {
  id: string;
  universityId: string;
  creator: PublicUserProfile;
  title: string;
  description: string;
  category: string;
  coverUrl: string;
  episodes: PodcastEpisodeView[];
  createdAt: string;
}

export interface PodcastCreatorRequestView {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  universityId: string;
  universityShortName: string;
  showConcept: string;
  sampleTopic: string;
  category: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface ChallengeSubmissionView {
  id: string;
  challengeId: string;
  author: PublicUserProfile;
  title: string;
  summary: string;
  linkUrl: string;
  voteCount: number;
  userVoted: boolean;
  createdAt: string;
}

export interface ChallengeView {
  id: string;
  universityId: string;
  creator: PublicUserProfile;
  title: string;
  description: string;
  category: string;
  prizeLabel: string;
  bannerUrl: string;
  deadlineAt: string;
  status: 'open' | 'closed';
  submissions: ChallengeSubmissionView[];
  userHasSubmitted: boolean;
  createdAt: string;
}

export type ResourceType = 'lecture_note' | 'past_question' | 'study_guide' | 'textbook_summary';

export interface AcademicResourceView {
  id: string;
  universityId: string;
  universityShortName?: string;
  facultyId: string;
  facultyName?: string;
  departmentId: string;
  departmentName?: string;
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
  uploader: PublicUserProfile;
  downloadCount: number;
  averageRating: number;
  ratingCount: number;
  userRating: number | null;
  isBookmarked: boolean;
  createdAt: string;
}

export type OpportunityType = 'internship' | 'scholarship' | 'graduate_role' | 'campus_job';

export interface OpportunityView {
  id: string;
  universityId: string;
  title: string;
  organization: string;
  type: OpportunityType;
  location: string;
  deadlineAt: string;
  description: string;
  applyUrl: string;
  status: 'approved' | 'pending' | 'rejected';
  isSaved: boolean;
  createdAt: string;
}

export interface CampusEventView {
  id: string;
  universityId: string;
  universityShortName?: string;
  title: string;
  category: 'announcement' | 'news' | 'event';
  organizer: string;
  location: string;
  startsAt: string;
  description: string;
  bannerUrl: string;
  isBookmarked: boolean;
  reminderEnabled: boolean;
  createdAt: string;
}

export type StudyTool = 'pen' | 'highlighter' | 'eraser' | 'rect' | 'text';

export interface StudyRoomStroke {
  id: string;
  tool: StudyTool;
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  text?: string;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface StudyRoomDoc {
  id: string;
  title: string;
  content: string;
  fileUrl?: string | null;
  fileName?: string | null;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
}

export interface StudyRoomVoiceNote {
  id: string;
  title: string;
  audioUrl: string;
  durationSeconds: number;
  authorId: string;
  authorName: string;
  createdAt: string;
}

export interface StudyRoomMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  content: string;
  createdAt: string;
}

export interface StudyRoomView {
  id: string;
  universityId: string;
  universityShortName?: string;
  creator: PublicUserProfile;
  title: string;
  courseCode: string;
  description: string;
  isPublic: boolean;
  members: PublicUserProfile[];
  invitedUserIds: string[];
  whiteboardStrokes: StudyRoomStroke[];
  documents: StudyRoomDoc[];
  voiceNotes: StudyRoomVoiceNote[];
  messages: StudyRoomMessage[];
  createdAt: string;
  updatedAt: string;
}

export type CommunityCategory = 'departmental' | 'faculty' | 'club' | 'study_group';

export interface CommunityPostView {
  id: string;
  communityId: string;
  author: PublicUserProfile;
  content: string;
  attachmentUrl?: string | null;
  attachmentName?: string | null;
  isPinned: boolean;
  createdAt: string;
}

export interface CommunityView {
  id: string;
  universityId: string;
  universityShortName?: string;
  departmentId?: string | null;
  departmentName?: string;
  name: string;
  slug: string;
  category: CommunityCategory;
  description: string;
  coverUrl: string;
  creator: PublicUserProfile;
  memberCount: number;
  isMember: boolean;
  isCreator: boolean;
  recentPosts: CommunityPostView[];
  createdAt: string;
}

export interface RssNewsItemView {
  id: string;
  title: string;
  link: string;
  summary: string;
  source: string;
  category: string;
  publishedAt: string;
  relevanceReason?: string;
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'mention'
  | 'repost'
  | 'follow'
  | 'connection'
  | 'message'
  | 'marketplace'
  | 'challenge'
  | 'event'
  | 'announcement'
  | 'study_room'
  | 'podcast';

export interface NotificationView {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  targetTab: string;
  targetId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  social: boolean;
  messages: boolean;
  marketplace: boolean;
  events: boolean;
  challenges: boolean;
}

export interface ModerationReportView {
  id: string;
  universityId: string;
  reporterName: string;
  targetType: 'post' | 'listing' | 'user' | 'challenge_submission';
  targetId: string;
  targetPreview: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface VerificationRequestView {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  universityId: string;
  universityShortName: string;
  matricOrIdNote: string;
  status: VerificationStatus;
  createdAt: string;
}

export interface AuditLogView {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  universityId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface AdminAnalyticsSummary {
  totalStudents: number;
  verifiedStudents: number;
  activePosts: number;
  activeListings: number;
  openReports: number;
  pendingVerifications: number;
  pendingPodcastRequests?: number;
  academicResources: number;
  activeChallenges: number;
}
