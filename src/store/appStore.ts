import { useSyncExternalStore } from 'react';
import type {
  AuthenticatedSessionUser,
  ConversationView,
  Department,
  Faculty,
  MessageView,
  NotificationPreferences,
  NotificationView,
  PostView,
  PublicUserProfile,
  ReactionType,
  RssNewsItemView,
  University,
} from '../../shared/types.ts';
import type { WsConnectionStatus } from '../services/ws.ts';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastMessage {
  id: string;
  kind: ToastKind;
  text: string;
}

export interface FeedSlice {
  ids: string[];
  total: number;
  hasMore: boolean;
  fetchedAt: number;
}

export interface AppState {
  currentUser: AuthenticatedSessionUser | null;
  sessionRestored: boolean;
  wsStatus: WsConnectionStatus;
  onlineUserIds: string[];

  // Shared academic directory
  universities: University[];
  faculties: Faculty[];
  departments: Department[];
  academicFetchedAt: number;

  // Normalized entities (single source of truth across views)
  usersById: Record<string, PublicUserProfile>;
  postsById: Record<string, PostView>;
  feedSlices: Record<string, FeedSlice>;
  trendingPostId: string | null;
  trendingPostFetchedAt: number;
  studentsDirectoryIds: string[];
  studentsDirectoryFetchedAt: number;

  // News digest cache
  newsItems: RssNewsItemView[];
  newsLastFetchedAt: string | null;
  newsFetchedAt: number;

  // Messaging normalized cache
  conversationsById: Record<string, ConversationView>;
  conversationOrder: string[];
  conversationsFetchedAt: number;
  messagesByConvId: Record<string, MessageView[]>;

  // Notifications centralized state
  notifications: NotificationView[];
  unreadNotifications: number;
  notificationPrefs: NotificationPreferences;
  notificationsFetchedAt: number;

  // Global toast feedback queue
  toasts: ToastMessage[];
}

const DEFAULT_PREFS: NotificationPreferences = {
  social: true,
  messages: true,
  marketplace: true,
  events: true,
  challenges: true,
};

function createInitialState(): AppState {
  return {
    currentUser: null,
    sessionRestored: false,
    wsStatus: 'disconnected',
    onlineUserIds: [],
    universities: [],
    faculties: [],
    departments: [],
    academicFetchedAt: 0,
    usersById: {},
    postsById: {},
    feedSlices: {},
    trendingPostId: null,
    trendingPostFetchedAt: 0,
    studentsDirectoryIds: [],
    studentsDirectoryFetchedAt: 0,
    newsItems: [],
    newsLastFetchedAt: null,
    newsFetchedAt: 0,
    conversationsById: {},
    conversationOrder: [],
    conversationsFetchedAt: 0,
    messagesByConvId: {},
    notifications: [],
    unreadNotifications: 0,
    notificationPrefs: { ...DEFAULT_PREFS },
    notificationsFetchedAt: 0,
    toasts: [],
  };
}

let state: AppState = createInitialState();
const listeners = new Set<() => void>();
const inflightRequests = new Map<string, Promise<unknown>>();
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function setState(updater: (prev: AppState) => AppState) {
  const next = updater(state);
  if (next === state) return;
  state = next;
  emit();
}

export function applyOptimisticPostReaction(post: PostView, requestedType: ReactionType): PostView {
  const nextCounts = { ...post.reactionCounts };
  const prevType = post.userReaction;
  let nextUserReaction: ReactionType | null = requestedType;

  if (prevType === requestedType) {
    nextCounts[prevType] = Math.max(0, nextCounts[prevType] - 1);
    nextUserReaction = null;
  } else {
    if (prevType) {
      nextCounts[prevType] = Math.max(0, nextCounts[prevType] - 1);
    }
    nextCounts[requestedType] += 1;
  }

  const totalReactions =
    nextCounts.like + nextCounts.celebrate + nextCounts.insightful + nextCounts.support;

  return {
    ...post,
    reactionCounts: nextCounts,
    totalReactions,
    userReaction: nextUserReaction,
  };
}

function sortConversationIds(byId: Record<string, ConversationView>): string[] {
  return Object.values(byId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .map((c) => c.id);
}

export const appStore = {
  getState: (): AppState => state,

  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Deduplicates concurrent identical fetches across mounted components */
  dedupe: <T>(key: string, fetcher: () => Promise<T>): Promise<T> => {
    const existing = inflightRequests.get(key) as Promise<T> | undefined;
    if (existing) return existing;
    const promise = fetcher().finally(() => {
      inflightRequests.delete(key);
    });
    inflightRequests.set(key, promise);
    return promise;
  },

  isFresh: (timestamp: number, ttlMs: number): boolean => timestamp > 0 && Date.now() - timestamp < ttlMs,

  // Session & Presence
  setCurrentUser: (user: AuthenticatedSessionUser | null) => {
    setState((prev) => ({
      ...prev,
      currentUser: user,
      sessionRestored: true,
      usersById: user
        ? {
            ...prev.usersById,
            [user.id]: {
              id: user.id,
              handle: user.handle,
              displayName: user.displayName,
              headline: user.headline,
              pronouns: user.pronouns,
              location: user.location,
              universityId: user.universityId,
              universityName: user.universityName,
              universityShortName: user.universityShortName,
              facultyId: user.facultyId,
              facultyName: user.facultyName,
              departmentId: user.departmentId,
              departmentName: user.departmentName,
              departmentCustom: user.departmentCustom,
              level: user.level,
              bio: user.bio,
              interests: user.interests,
              skills: user.skills,
              socialLinks: user.socialLinks,
              certifications: user.certifications,
              avatarUrl: user.avatarUrl,
              coverUrl: user.coverUrl,
              visibility: user.visibility,
              verificationStatus: user.verificationStatus,
              isPodcastCreator: user.isPodcastCreator,
              role: user.role,
              isSuspended: user.isSuspended,
              followerCount: user.followerCount,
              followingCount: user.followingCount,
              isFollowing: false,
              connectionStatus: 'none',
              isOnline: true,
              createdAt: user.createdAt,
            },
          }
        : prev.usersById,
    }));
  },

  markSessionRestored: () => {
    if (!state.sessionRestored) {
      setState((prev) => ({ ...prev, sessionRestored: true }));
    }
  },

  clearUserScopedState: () => {
    inflightRequests.clear();
    setState((prev) => ({
      ...prev,
      currentUser: null,
      wsStatus: 'disconnected',
      onlineUserIds: [],
      conversationsById: {},
      conversationOrder: [],
      conversationsFetchedAt: 0,
      messagesByConvId: {},
      notifications: [],
      unreadNotifications: 0,
      notificationPrefs: { ...DEFAULT_PREFS },
      notificationsFetchedAt: 0,
      // Drop user-specific feed slices so private bookmarks/following don't leak across accounts
      feedSlices: {},
      trendingPostFetchedAt: 0,
      newsFetchedAt: 0,
    }));
  },

  setWsStatus: (wsStatus: WsConnectionStatus) => {
    if (state.wsStatus === wsStatus) return;
    setState((prev) => ({ ...prev, wsStatus }));
  },

  setOnlineUserIds: (onlineUserIds: string[]) => {
    const onlineSet = new Set(onlineUserIds);
    setState((prev) => {
      const nextUsers = { ...prev.usersById };
      for (const id of Object.keys(nextUsers)) {
        const isOnline = onlineSet.has(id);
        if (nextUsers[id].isOnline !== isOnline) {
          nextUsers[id] = { ...nextUsers[id], isOnline };
        }
      }
      return { ...prev, onlineUserIds, usersById: nextUsers };
    });
  },

  // Academic directory
  setAcademicDirectory: (universities: University[], faculties: Faculty[], departments: Department[]) => {
    setState((prev) => ({
      ...prev,
      universities,
      faculties,
      departments,
      academicFetchedAt: Date.now(),
    }));
  },

  // Normalized User Profiles (syncs follow/connection state across Explore, Feed, Mentions)
  upsertUsers: (profiles: PublicUserProfile[], replaceDirectoryIds = false) => {
    if (profiles.length === 0 && !replaceDirectoryIds) return;
    setState((prev) => {
      const nextUsers = { ...prev.usersById };
      const onlineSet = new Set(prev.onlineUserIds);
      for (const p of profiles) {
        nextUsers[p.id] = {
          ...p,
          isOnline: onlineSet.size > 0 ? onlineSet.has(p.id) : p.isOnline,
        };
      }
      // Keep post.author projections in sync with updated relationship/profile flags
      let nextPosts = prev.postsById;
      for (const postId of Object.keys(prev.postsById)) {
        const post = prev.postsById[postId];
        const freshAuthor = nextUsers[post.author.id];
        if (
          freshAuthor &&
          (freshAuthor.isFollowing !== post.author.isFollowing ||
            freshAuthor.connectionStatus !== post.author.connectionStatus ||
            freshAuthor.displayName !== post.author.displayName ||
            freshAuthor.avatarUrl !== post.author.avatarUrl ||
            freshAuthor.headline !== post.author.headline ||
            freshAuthor.departmentName !== post.author.departmentName)
        ) {
          if (nextPosts === prev.postsById) nextPosts = { ...prev.postsById };
          nextPosts[postId] = { ...post, author: freshAuthor };
        }
      }
      return {
        ...prev,
        usersById: nextUsers,
        postsById: nextPosts,
        studentsDirectoryIds: replaceDirectoryIds ? profiles.map((p) => p.id) : prev.studentsDirectoryIds,
        studentsDirectoryFetchedAt: replaceDirectoryIds ? Date.now() : prev.studentsDirectoryFetchedAt,
      };
    });
  },

  // Normalized Posts & Feed Slices
  upsertPost: (post: PostView, prependToSliceKeys?: string[]) => {
    setState((prev) => {
      const nextPosts = { ...prev.postsById, [post.id]: post };
      const nextUsers = { ...prev.usersById, [post.author.id]: post.author };
      let nextSlices = prev.feedSlices;
      if (prependToSliceKeys && prependToSliceKeys.length > 0) {
        nextSlices = { ...prev.feedSlices };
        for (const key of prependToSliceKeys) {
          const slice = nextSlices[key];
          if (!slice) continue;
          if (!slice.ids.includes(post.id)) {
            nextSlices[key] = {
              ...slice,
              ids: [post.id, ...slice.ids],
              total: slice.total + 1,
            };
          }
        }
      }
      return { ...prev, postsById: nextPosts, usersById: nextUsers, feedSlices: nextSlices };
    });
  },

  setFeedSlice: (key: string, posts: PostView[], total: number, hasMore: boolean, append: boolean) => {
    setState((prev) => {
      const nextPosts = { ...prev.postsById };
      const nextUsers = { ...prev.usersById };
      const incomingIds: string[] = [];
      for (const p of posts) {
        nextPosts[p.id] = p;
        nextUsers[p.author.id] = p.author;
        incomingIds.push(p.id);
      }
      const prevIds = append ? prev.feedSlices[key]?.ids ?? [] : [];
      const seen = new Set(prevIds);
      const mergedIds = [...prevIds];
      for (const id of incomingIds) {
        if (!seen.has(id)) {
          seen.add(id);
          mergedIds.push(id);
        }
      }
      return {
        ...prev,
        postsById: nextPosts,
        usersById: nextUsers,
        feedSlices: {
          ...prev.feedSlices,
          [key]: { ids: mergedIds, total, hasMore, fetchedAt: Date.now() },
        },
      };
    });
  },

  setTrendingPost: (post: PostView | null) => {
    setState((prev) => ({
      ...prev,
      trendingPostId: post?.id ?? null,
      trendingPostFetchedAt: Date.now(),
      postsById: post ? { ...prev.postsById, [post.id]: post } : prev.postsById,
      usersById: post ? { ...prev.usersById, [post.author.id]: post.author } : prev.usersById,
    }));
  },

  removePost: (postId: string) => {
    setState((prev) => {
      const nextPosts = { ...prev.postsById };
      delete nextPosts[postId];
      const nextSlices: Record<string, FeedSlice> = {};
      for (const [key, slice] of Object.entries(prev.feedSlices)) {
        const filtered = slice.ids.filter((id) => id !== postId);
        nextSlices[key] =
          filtered.length !== slice.ids.length
            ? { ...slice, ids: filtered, total: Math.max(0, slice.total - 1) }
            : slice;
      }
      return {
        ...prev,
        postsById: nextPosts,
        feedSlices: nextSlices,
        trendingPostId: prev.trendingPostId === postId ? null : prev.trendingPostId,
      };
    });
  },

  // RSS News Digest cache
  setNews: (items: RssNewsItemView[], lastFetchedAt: string | null) => {
    setState((prev) => ({
      ...prev,
      newsItems: items,
      newsLastFetchedAt: lastFetchedAt,
      newsFetchedAt: Date.now(),
    }));
  },

  // Conversations & Messages (idempotent merges prevent WS duplicate frames)
  setConversations: (conversations: ConversationView[]) => {
    setState((prev) => {
      const byId: Record<string, ConversationView> = {};
      for (const c of conversations) {
        byId[c.id] = c;
      }
      return {
        ...prev,
        conversationsById: byId,
        conversationOrder: sortConversationIds(byId),
        conversationsFetchedAt: Date.now(),
      };
    });
  },

  upsertConversation: (conv: ConversationView) => {
    setState((prev) => {
      const byId = { ...prev.conversationsById, [conv.id]: conv };
      return {
        ...prev,
        conversationsById: byId,
        conversationOrder: sortConversationIds(byId),
      };
    });
  },

  markConversationReadLocal: (conversationId: string) => {
    setState((prev) => {
      const existing = prev.conversationsById[conversationId];
      if (!existing || existing.unreadCount === 0) return prev;
      return {
        ...prev,
        conversationsById: {
          ...prev.conversationsById,
          [conversationId]: { ...existing, unreadCount: 0 },
        },
      };
    });
  },

  setConversationMessages: (conversationId: string, messages: MessageView[]) => {
    setState((prev) => ({
      ...prev,
      messagesByConvId: {
        ...prev.messagesByConvId,
        [conversationId]: messages,
      },
    }));
  },

  appendMessageIdempotent: (conversationId: string, message: MessageView, currentUserId?: string) => {
    setState((prev) => {
      const current = prev.messagesByConvId[conversationId] ?? [];
      const alreadyExists = current.some((m) => m.id === message.id);
      const nextMsgs = alreadyExists ? current : [...current, message];

      const conv = prev.conversationsById[conversationId];
      let nextById = prev.conversationsById;
      let nextOrder = prev.conversationOrder;
      if (conv) {
        const shouldBumpUnread = !alreadyExists && currentUserId && message.senderId !== currentUserId;
        nextById = {
          ...prev.conversationsById,
          [conversationId]: {
            ...conv,
            lastMessage: message,
            updatedAt: message.createdAt,
            unreadCount: shouldBumpUnread ? conv.unreadCount + 1 : conv.unreadCount,
          },
        };
        nextOrder = sortConversationIds(nextById);
      }

      return {
        ...prev,
        messagesByConvId: { ...prev.messagesByConvId, [conversationId]: nextMsgs },
        conversationsById: nextById,
        conversationOrder: nextOrder,
      };
    });
  },

  markMessageReadByUser: (conversationId: string, userId: string) => {
    setState((prev) => {
      const list = prev.messagesByConvId[conversationId];
      if (!list) return prev;
      return {
        ...prev,
        messagesByConvId: {
          ...prev.messagesByConvId,
          [conversationId]: list.map((m) =>
            m.readByUserIds.includes(userId)
              ? m
              : { ...m, readByUserIds: [...m.readByUserIds, userId] },
          ),
        },
      };
    });
  },

  markMessageDeleted: (conversationId: string, messageId: string) => {
    setState((prev) => {
      const list = prev.messagesByConvId[conversationId];
      if (!list) return prev;
      return {
        ...prev,
        messagesByConvId: {
          ...prev.messagesByConvId,
          [conversationId]: list.map((m) =>
            m.id === messageId
              ? { ...m, content: 'Message deleted', deletedAt: new Date().toISOString() }
              : m,
          ),
        },
      };
    });
  },

  // Notifications
  setNotificationsSnapshot: (
    notifications: NotificationView[],
    unreadCount: number,
    preferences: NotificationPreferences,
  ) => {
    setState((prev) => ({
      ...prev,
      notifications,
      unreadNotifications: unreadCount,
      notificationPrefs: preferences,
      notificationsFetchedAt: Date.now(),
    }));
  },

  prependNotification: (notification: NotificationView) => {
    setState((prev) => {
      if (prev.notifications.some((n) => n.id === notification.id)) return prev;
      return {
        ...prev,
        notifications: [notification, ...prev.notifications],
        unreadNotifications: prev.unreadNotifications + (notification.isRead ? 0 : 1),
      };
    });
  },

  markNotificationReadLocal: (id: string) => {
    setState((prev) => {
      const target = prev.notifications.find((n) => n.id === id);
      if (!target || target.isRead) return prev;
      return {
        ...prev,
        notifications: prev.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
        unreadNotifications: Math.max(0, prev.unreadNotifications - 1),
      };
    });
  },

  markAllNotificationsReadLocal: () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
      unreadNotifications: 0,
    }));
  },

  setNotificationPrefsLocal: (prefs: NotificationPreferences) => {
    setState((prev) => ({ ...prev, notificationPrefs: prefs }));
  },

  // Global Toast Feedback Bus
  toast: (text: string, kind: ToastKind = 'info', durationMs = 3600) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setState((prev) => ({
      ...prev,
      toasts: [...prev.toasts.slice(-3), { id, kind, text }],
    }));
    const timer = setTimeout(() => {
      appStore.dismissToast(id);
    }, durationMs);
    toastTimers.set(id, timer);
    return id;
  },

  dismissToast: (id: string) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    setState((prev) => {
      const next = prev.toasts.filter((t) => t.id !== id);
      return next.length === prev.toasts.length ? prev : { ...prev, toasts: next };
    });
  },
};

export function useAppStore<T>(selector: (state: AppState) => T): T {
  return useSyncExternalStore(
    appStore.subscribe,
    () => selector(appStore.getState()),
    () => selector(appStore.getState()),
  );
}
