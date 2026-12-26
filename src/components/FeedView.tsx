import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Bookmark,
  Check,
  Copy,
  Flag,
  Heart,
  ImagePlus,
  Lightbulb,
  Link2,
  Loader2,
  MessageSquare,
  PenSquare,
  Pencil,
  Repeat2,
  Search,
  Send,
  Share2,
  SmilePlus,
  Sparkles,
  Trash2,
  TrendingUp,
  Video,
  X,
} from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  PostCommentView,
  PostView,
  ReactionType,
  University,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { useDebouncedValue } from '../hooks/useDebouncedValue.ts';
import { applyOptimisticPostReaction, appStore, useAppStore } from '../store/appStore.ts';
import { Avatar, ResilientImage } from './Avatar.tsx';
import { ShortsPlayerModal } from './ShortsPlayerModal.tsx';
import { ArrowUpRight, BookOpen, Maximize2, Newspaper, RefreshCw } from 'lucide-react';

interface FeedViewProps {
  currentUser: AuthenticatedSessionUser | null;
  universities: University[];
  onRequireAuth: () => void;
  onSelectAuthor?: (userId: string) => void;
  onOpenStudyRoom?: (roomId: string) => void;
}

interface PendingAttachment {
  id: string;
  type: 'image' | 'video';
  url: string;
  alt: string;
}

const REACTION_META: Array<{ type: ReactionType; label: string; icon: React.FC<{ className?: string }> }> = [
  { type: 'like', label: 'Like', icon: Heart },
  { type: 'celebrate', label: 'Celebrate', icon: Award },
  { type: 'insightful', label: 'Insightful', icon: Lightbulb },
  { type: 'support', label: 'Support', icon: Sparkles },
];

function formatRelativeTime(iso: string): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export const FeedView: React.FC<FeedViewProps> = ({
  currentUser,
  universities,
  onRequireAuth,
  onOpenStudyRoom,
}) => {
  const [sharedPost, setSharedPost] = useState<PostView | null>(null);
  const [filter, setFilter] = useState<'all' | 'campus' | 'videos' | 'following' | 'bookmarks'>('all');
  const [hashtag, setHashtag] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 250);

  const uniKey = currentUser?.universityId ?? universities[0]?.id ?? '';
  const sliceKey = `${filter}|${hashtag}|${debouncedSearch}|${uniKey}`;

  const postsById = useAppStore((s) => s.postsById);
  const activeSlice = useAppStore((s) => s.feedSlices[sliceKey]);
  const trendingPostId = useAppStore((s) => s.trendingPostId);
  const newsItems = useAppStore((s) => s.newsItems);
  const newsLastFetched = useAppStore((s) => s.newsLastFetchedAt);
  const usersById = useAppStore((s) => s.usersById);
  const studentsDirectoryIds = useAppStore((s) => s.studentsDirectoryIds);

  const trendingPost = trendingPostId ? postsById[trendingPostId] ?? null : null;

  const posts = useMemo(
    () => (activeSlice ? activeSlice.ids.map((id) => postsById[id]).filter(Boolean) : []),
    [activeSlice, postsById],
  );
  const visiblePosts = useMemo(() => {
    const showTrendingBanner = Boolean(trendingPost && !sharedPost && !hashtag && !debouncedSearch);
    if (showTrendingBanner && filter === 'all' && trendingPost) {
      return posts.filter((p) => p.id !== trendingPost.id);
    }
    return posts;
  }, [posts, trendingPost, sharedPost, hashtag, debouncedSearch, filter]);
  const hasMore = activeSlice?.hasMore ?? false;
  const mentionDirectory = useMemo(
    () => studentsDirectoryIds.map((id) => usersById[id]).filter(Boolean),
    [studentsDirectoryIds, usersById],
  );

  const [loading, setLoading] = useState(() => !activeSlice);
  const [error, setError] = useState('');

  // Composer modal state
  const [showComposerModal, setShowComposerModal] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [showUrlInput, setShowUrlInput] = useState(false);
  const [externalMediaUrl, setExternalMediaUrl] = useState('');
  const [externalMediaType, setExternalMediaType] = useState<'image' | 'video'>('video');
  const [posting, setPosting] = useState(false);

  // Daily RSS Personalized News Digest
  const [refreshingNews, setRefreshingNews] = useState(false);

  // @Mention autocomplete
  const [activeMentionQuery, setActiveMentionQuery] = useState<string | null>(null);

  // Shorts Vertical Modal
  const [shortsStartPostId, setShortsStartPostId] = useState<string | null>(null);
  const lastVideoTapRef = useRef<{ postId: string; time: number } | null>(null);

  // Interactions state
  const pendingActionKeys = useRef<Set<string>>(new Set());
  const [openReactionMenuPostId, setOpenReactionMenuPostId] = useState<string | null>(null);
  const [openShareMenuPostId, setOpenShareMenuPostId] = useState<string | null>(null);
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, PostCommentView[]>>({});
  const [commentDraftByPost, setCommentDraftByPost] = useState<Record<string, string>>({});
  const [commentMentionTarget, setCommentMentionTarget] = useState<{ postId: string; query: string } | null>(null);
  const [replyTargetByPost, setReplyTargetByPost] = useState<Record<string, { id: string; authorName: string } | null>>({});
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadPosts = useCallback(
    async (offset = 0, append = false, signal?: AbortSignal) => {
      const existingSlice = appStore.getState().feedSlices[sliceKey];
      // Show cached posts immediately (stale-while-revalidate) when switching back to a visited filter
      if (!append && !existingSlice) {
        setLoading(true);
      } else if (!append) {
        setLoading(false);
      }
      setError('');
      try {
        const res = await api.getPosts(
          {
            filter,
            hashtag: hashtag || undefined,
            q: debouncedSearch || undefined,
            universityId: uniKey || undefined,
            offset,
            limit: 15,
          },
          signal,
        );
        if (signal?.aborted) return;
        appStore.setFeedSlice(sliceKey, res.posts, res.total, res.hasMore, append);
      } catch (err) {
        if ((err instanceof DOMException && err.name === 'AbortError') || signal?.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load campus feed.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [sliceKey, filter, hashtag, debouncedSearch, uniKey],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPosts(0, false, controller.signal);
    return () => controller.abort();
  }, [loadPosts]);

  // Load Trending spotlight post, Daily RSS News & student handles using shared deduped cache
  useEffect(() => {
    const state = appStore.getState();
    if (!appStore.isFresh(state.trendingPostFetchedAt, 60_000)) {
      void appStore
        .dedupe(`posts:trending:${uniKey}`, () => api.getTrendingPost(uniKey || undefined))
        .then((res) => {
          appStore.setTrendingPost(res.post);
        })
        .catch(() => {});
    }

    if (!appStore.isFresh(state.newsFetchedAt, 5 * 60_000)) {
      void appStore
        .dedupe('news:digest', () => api.getRssNews())
        .then((res) => {
          appStore.setNews(res.items, res.lastFetchedAt);
        })
        .catch(() => {});
    }

    if (!appStore.isFresh(state.studentsDirectoryFetchedAt, 60_000) || state.studentsDirectoryIds.length === 0) {
      void appStore
        .dedupe('students:dir', () => api.discoverStudents({}))
        .then((res) => {
          appStore.upsertUsers(res.students, true);
        })
        .catch(() => {});
    }
  }, [currentUser?.id, uniKey]);

  // Close Create Post modal on Escape
  useEffect(() => {
    if (!showComposerModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowComposerModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showComposerModal]);

  // Support deep links like /?post=post_123 when someone opens a shared post link
  useEffect(() => {
    const sharedId = new URLSearchParams(window.location.search).get('post');
    if (!sharedId) return;
    api
      .getPost(sharedId)
      .then((res) => {
        appStore.upsertPost(res.post);
        setSharedPost(res.post);
        setOpenCommentsPostId(res.post.id);
        return api.getComments(res.post.id).then((cRes) => {
          setCommentsByPost((prev) => ({ ...prev, [res.post.id]: cRes.comments }));
        });
      })
      .catch(() => {});
  }, []);

  const syncPostInState = (updated: PostView) => {
    appStore.upsertPost(updated);
    setSharedPost((prev) => (prev && prev.id === updated.id ? updated : prev));
  };

  const extractTrailingMentionQuery = (text: string): string | null => {
    const match = text.match(/(?:^|\s)@([a-zA-Z0-9_]{0,24})$/);
    return match ? match[1].toLowerCase() : null;
  };

  const getSuggestedMentions = (query: string) =>
    mentionDirectory
      .filter((s) => !query || s.handle.toLowerCase().includes(query) || s.displayName.toLowerCase().includes(query))
      .slice(0, 5);

  const insertComposerMention = (handle: string) => {
    setNewContent((prev) => prev.replace(/(?:^|\s)@[a-zA-Z0-9_]*$/, (m) => `${m.startsWith(' ') ? ' ' : ''}@${handle} `));
    setActiveMentionQuery(null);
  };

  const insertCommentMention = (postId: string, handle: string) => {
    setCommentDraftByPost((prev) => ({
      ...prev,
      [postId]: (prev[postId] ?? '').replace(/(?:^|\s)@[a-zA-Z0-9_]*$/, (m) => `${m.startsWith(' ') ? ' ' : ''}@${handle} `),
    }));
    setCommentMentionTarget(null);
  };

  const handleVideoTap = (postId: string) => {
    const now = Date.now();
    if (lastVideoTapRef.current && lastVideoTapRef.current.postId === postId && now - lastVideoTapRef.current.time < 320) {
      lastVideoTapRef.current = null;
      setShortsStartPostId(postId);
      return;
    }
    lastVideoTapRef.current = { postId, time: now };
  };

  const renderRichText = (text: string) => {
    const parts = text.split(/(#[a-zA-Z0-9_]{2,32}|@[a-zA-Z0-9_]{2,32})/g);
    return parts.map((part, idx) => {
      if (part.startsWith('#')) {
        const tag = part.slice(1);
        return (
          <button
            key={idx}
            type="button"
            onClick={() => setHashtag(tag)}
            className="text-emerald-800 font-medium hover:underline"
          >
            {part}
          </button>
        );
      }
      if (part.startsWith('@')) {
        const handle = part.slice(1);
        return (
          <button
            key={idx}
            type="button"
            onClick={() => setSearchQuery(handle)}
            className="text-emerald-800 font-semibold hover:underline"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const handleMediaFiles = async (e: React.ChangeEvent<HTMLInputElement>, expectedKind: 'image' | 'video') => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    if (!currentUser) {
      onRequireAuth();
      return;
    }

    const availableSlots = Math.max(0, 4 - attachments.length);
    if (availableSlots === 0) {
      setError('You can attach up to 4 images or videos per post.');
      return;
    }

    setError('');
    setUploadingMedia(true);
    try {
      for (const file of files.slice(0, availableSlots)) {
        if (expectedKind === 'image' && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          throw new Error('Only PNG, JPEG, or WebP images are supported.');
        }
        if (expectedKind === 'video' && !['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) {
          throw new Error('Only MP4, WebM, or MOV videos are supported.');
        }
        if (expectedKind === 'image' && file.size > 5 * 1024 * 1024) {
          throw new Error('Each image must be 5MB or smaller.');
        }
        if (expectedKind === 'video' && file.size > 15 * 1024 * 1024) {
          throw new Error('Videos must be 15MB or smaller for fast mobile streaming.');
        }

        const uploaded = await api.uploadMedia(file, file.name);
        const mediaKind: 'image' | 'video' = uploaded.type === 'video' ? 'video' : 'image';
        setAttachments((prev) => [
          ...prev,
          {
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: mediaKind,
            url: uploaded.url,
            alt: file.name || (mediaKind === 'video' ? 'Campus post video' : 'Campus post image'),
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleAddExternalUrl = () => {
    const trimmed = externalMediaUrl.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) {
      setError('Enter a valid https:// media URL.');
      return;
    }
    if (attachments.length >= 4) {
      setError('Maximum 4 media attachments per post.');
      return;
    }
    setAttachments((prev) => [
      ...prev,
      {
        id: `ext_${Date.now()}`,
        type: externalMediaType,
        url: trimmed,
        alt: externalMediaType === 'video' ? 'Campus video attachment' : 'Campus image attachment',
      },
    ]);
    setExternalMediaUrl('');
    setShowUrlInput(false);
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!newContent.trim() && attachments.length === 0) return;
    setPosting(true);
    setError('');
    try {
      const res = await api.createPost({
        content: newContent,
        media: attachments.map((a) => ({ type: a.type, url: a.url, alt: a.alt })),
      });
      const prependKeys = [sliceKey, `all|||${uniKey}`, `campus|||${uniKey}`];
      appStore.upsertPost(res.post, prependKeys);
      setNewContent('');
      setAttachments([]);
      setShowUrlInput(false);
      setActiveMentionQuery(null);
      setShowComposerModal(false);
      appStore.toast('Post published.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to publish post.';
      setError(msg);
      appStore.toast(msg, 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleReaction = async (post: PostView, requestedType: ReactionType) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const lockKey = `react:${post.id}`;
    if (pendingActionKeys.current.has(lockKey)) return;
    pendingActionKeys.current.add(lockKey);
    setOpenReactionMenuPostId(null);

    const snapshot = post;
    syncPostInState(applyOptimisticPostReaction(post, requestedType));
    try {
      const res = await api.reactPost(post.id, requestedType);
      syncPostInState(res.post);
    } catch (err) {
      syncPostInState(snapshot);
      const msg = err instanceof Error ? err.message : 'Reaction failed';
      setError(msg);
      appStore.toast(msg, 'error');
    } finally {
      pendingActionKeys.current.delete(lockKey);
    }
  };

  const handleRepost = async (post: PostView) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const lockKey = `repost:${post.id}`;
    if (pendingActionKeys.current.has(lockKey)) return;
    pendingActionKeys.current.add(lockKey);

    const snapshot = post;
    syncPostInState({
      ...post,
      userReposted: !post.userReposted,
      repostCount: Math.max(0, post.repostCount + (post.userReposted ? -1 : 1)),
    });
    try {
      const res = await api.repostPost(post.id);
      syncPostInState(res.post);
    } catch (err) {
      syncPostInState(snapshot);
      setError(err instanceof Error ? err.message : 'Repost failed');
    } finally {
      pendingActionKeys.current.delete(lockKey);
    }
  };

  const handleShareAction = async (post: PostView, mode: 'native' | 'copy') => {
    const shareUrl = `${window.location.origin}/?post=${post.id}`;
    setOpenShareMenuPostId(null);

    if (mode === 'native' && typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: `${post.author.displayName} on UniLink`,
          text: post.content.slice(0, 140) || 'Check out this campus update on UniLink',
          url: shareUrl,
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        await navigator.clipboard?.writeText(shareUrl).catch(() => {});
        setCopiedId(post.id);
        setTimeout(() => setCopiedId(null), 1800);
      }
    } else {
      await navigator.clipboard?.writeText(shareUrl).catch(() => {});
      setCopiedId(post.id);
      setTimeout(() => setCopiedId(null), 1800);
    }

    try {
      const res = await api.sharePost(post.id);
      syncPostInState(res.post);
    } catch {
      // Non-blocking telemetry failure
    }
  };

  const handleBookmark = async (post: PostView) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.bookmarkPost(post.id);
      syncPostInState(res.post);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bookmark failed');
    }
  };

  const toggleComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    try {
      const res = await api.getComments(postId);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
    } catch {
      // Ignore error
    }
  };

  const submitComment = async (postId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const draft = (commentDraftByPost[postId] ?? '').trim();
    if (!draft) return;
    const replyTarget = replyTargetByPost[postId];
    try {
      const res = await api.addComment(postId, draft, replyTarget?.id ?? null);
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: [...(prev[postId] ?? []), res.comment],
      }));
      if (res.post) {
        syncPostInState(res.post);
      } else {
        const current = appStore.getState().postsById[postId];
        if (current) appStore.upsertPost({ ...current, commentCount: current.commentCount + 1 });
      }
      setCommentDraftByPost((prev) => ({ ...prev, [postId]: '' }));
      setReplyTargetByPost((prev) => ({ ...prev, [postId]: null }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Comment failed';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    try {
      const res = await api.deleteComment(postId, commentId);
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] ?? []).filter((c) => c.id !== commentId && c.parentCommentId !== commentId),
      }));
      if (res.post) {
        syncPostInState(res.post);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to delete comment';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const submitEdit = async (postId: string) => {
    if (!editDraft.trim()) return;
    try {
      const res = await api.editPost(postId, editDraft);
      syncPostInState(res.post);
      setEditingPostId(null);
      appStore.toast('Post updated.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Edit failed';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleDelete = async (postId: string) => {
    try {
      await api.deletePost(postId);
      appStore.removePost(postId);
      setSharedPost((prev) => (prev && prev.id === postId ? null : prev));
      appStore.toast('Post deleted.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const submitReport = async (postId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.submitReport({ targetType: 'post', targetId: postId, reason: reportReason });
      setReportingPostId(null);
      setReportReason('');
      appStore.toast('Report submitted for moderation.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Report failed';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const openComposer = () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setShowComposerModal(true);
  };

  const renderPostCard = (post: PostView, variant: 'default' | 'shared' | 'trending' = 'default') => {
    const isAuthor = currentUser?.id === post.author.id;
    const canModerate = currentUser && ['moderator', 'university_admin', 'super_admin'].includes(currentUser.role);
    const activeReaction = post.userReaction
      ? REACTION_META.find((r) => r.type === post.userReaction) ?? REACTION_META[0]
      : REACTION_META[0];
    const ActiveReactionIcon = activeReaction.icon;

    const allComments = commentsByPost[post.id] ?? [];
    const topComments = allComments.filter((c) => !c.parentCommentId);
    const repliesByParent = new Map<string, PostCommentView[]>();
    for (const c of allComments) {
      if (c.parentCommentId) {
        const list = repliesByParent.get(c.parentCommentId) ?? [];
        list.push(c);
        repliesByParent.set(c.parentCommentId, list);
      }
    }

    const activeBreakdown = REACTION_META.filter((r) => post.reactionCounts[r.type] > 0);
    const replyTarget = replyTargetByPost[post.id];
    const highlighted = variant === 'shared' || variant === 'trending';

    return (
      <article
        key={variant === 'default' ? post.id : `${variant}-${post.id}`}
        className={`bg-white rounded-2xl p-4 sm:p-5 border ${
          highlighted ? 'border-emerald-700 ring-1 ring-emerald-700/15' : 'border-neutral-200'
        }`}
      >
        {variant === 'shared' && (
          <div className="mb-3 pb-2 border-b border-emerald-100 flex items-center justify-between gap-2 text-xs text-emerald-800 font-semibold">
            <span>Shared Campus Post</span>
            <button
              type="button"
              onClick={() => {
                setSharedPost(null);
                const url = new URL(window.location.href);
                url.searchParams.delete('post');
                window.history.replaceState({}, '', url.pathname + url.search);
              }}
              className="text-neutral-500 hover:text-neutral-900 font-medium"
            >
              Dismiss
            </button>
          </div>
        )}

        {variant === 'trending' && (
          <div className="mb-3 pb-2.5 border-b border-emerald-100 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-900">
              <TrendingUp className="w-4 h-4 text-emerald-700" />
              <span>Trending on Campus</span>
            </div>
            <span className="text-[11px] font-medium text-neutral-500 tabular-nums">
              {post.totalReactions + post.commentCount + post.repostCount} interactions
            </span>
          </div>
        )}

        {post.repostedBy && post.repostedBy.length > 0 && (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-neutral-500">
            <Repeat2 className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              Reposted by {post.repostedBy[0].displayName}
              {post.repostCount > 1 ? ` and ${post.repostCount - 1} other${post.repostCount > 2 ? 's' : ''}` : ''}
            </span>
          </div>
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Avatar name={post.author.displayName} src={post.author.avatarUrl} size="md" online={post.author.isOnline} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-display text-sm font-semibold text-neutral-950 truncate">
                  {post.author.displayName}
                </span>
                {post.author.verificationStatus === 'verified' && (
                  <BadgeCheck className="w-4 h-4 text-emerald-700 shrink-0" aria-label="Verified student" />
                )}
              </div>
              <p className="text-xs text-neutral-500 truncate">
                @{post.author.handle} · {post.author.universityShortName} · {post.author.departmentName} · {formatRelativeTime(post.createdAt)}
                {post.isEdited ? ' · Edited' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isAuthor && (
              <button
                type="button"
                onClick={() => {
                  setEditingPostId(post.id);
                  setEditDraft(post.content);
                }}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100"
                aria-label="Edit post"
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
            {(isAuthor || canModerate) && (
              <button
                type="button"
                onClick={() => void handleDelete(post.id)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-red-700 hover:bg-red-50"
                aria-label="Delete post"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            {!isAuthor && (
              <button
                type="button"
                onClick={() => setReportingPostId(reportingPostId === post.id ? null : post.id)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-neutral-900 hover:bg-neutral-100"
                aria-label="Report post"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {editingPostId === post.id ? (
          <div className="mt-3 space-y-2">
            <textarea
              rows={3}
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              className="w-full p-2.5 text-sm border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingPostId(null)}
                className="px-3 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitEdit(post.id)}
                className="px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
              >
                Save Edit
              </button>
            </div>
          </div>
        ) : (
          post.content && (
            <p className="mt-3 text-sm leading-relaxed text-neutral-800 whitespace-pre-wrap">
              {renderRichText(post.content)}
            </p>
          )
        )}

        {post.studyRoomId && (
          <div className="mt-3 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3">
            <div className="min-w-0 flex items-center gap-2.5">
              <BookOpen className="w-4 h-4 text-emerald-800 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-emerald-950 truncate">Live Collaborative Study Room</p>
                <p className="text-[11px] text-emerald-800 truncate">
                  Shared whiteboard, voice notes, docs &amp; offline study canvas
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenStudyRoom?.(post.studyRoomId!)}
              className="min-h-[36px] px-3 py-1.5 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
            >
              Join Room
            </button>
          </div>
        )}

        {post.media.length > 0 && (
          <div className={`mt-3 grid gap-2 ${post.media.length > 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
            {post.media.map((m) =>
              m.type === 'video' ? (
                <div
                  key={m.id}
                  onDoubleClick={() => setShortsStartPostId(post.id)}
                  onTouchEnd={() => handleVideoTap(post.id)}
                  className="relative group"
                >
                  <video
                    src={m.url}
                    controls
                    playsInline
                    preload="metadata"
                    onPlay={() => void api.trackPostView(post.id).catch(() => {})}
                    className="w-full max-h-96 rounded-xl border border-neutral-200 bg-black"
                  />
                  <button
                    type="button"
                    onClick={() => setShortsStartPostId(post.id)}
                    className="absolute top-2.5 right-2.5 min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/75 hover:bg-black text-white text-[11px] font-semibold"
                    title="Double-tap video or click for vertical Shorts scroll"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Shorts</span>
                  </button>
                </div>
              ) : (
                <ResilientImage
                  key={m.id}
                  src={m.url}
                  alt={m.alt}
                  className="w-full max-h-80 object-cover rounded-xl border border-neutral-200"
                />
              ),
            )}
          </div>
        )}

        {activeBreakdown.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
            {activeBreakdown.map((item) => {
              const Icon = item.icon;
              return (
                <span key={item.type} className="inline-flex items-center gap-1 tabular-nums">
                  <Icon className="w-3 h-3 text-emerald-700" />
                  <span>
                    {item.label}: {post.reactionCounts[item.type]}
                  </span>
                </span>
              );
            })}
          </div>
        )}

        {/* Report inline drawer */}
        {reportingPostId === post.id && (
          <div className="mt-3 p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
            <label className="block text-xs font-medium text-neutral-700">Report reason</label>
            <input
              type="text"
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Describe spam, harassment, or misinformation..."
              className="w-full px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReportingPostId(null)} className="px-2.5 py-1 text-xs text-neutral-600">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitReport(post.id)}
                className="px-3 py-1 text-xs font-semibold bg-neutral-900 text-white rounded-lg"
              >
                Submit Report
              </button>
            </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="mt-3 pt-3 border-t border-neutral-100 flex items-center justify-between gap-2 text-xs text-neutral-600 relative">
          <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
            {/* Primary Reaction Toggle + Picker Trigger */}
            <div className="relative inline-flex items-center">
              <button
                type="button"
                onClick={() => void handleReaction(post, post.userReaction ?? 'like')}
                className={`min-h-[42px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-l-lg transition-colors ${
                  post.userReaction ? 'text-emerald-800 font-semibold bg-emerald-50' : 'hover:bg-neutral-100'
                }`}
                aria-label={post.userReaction ? `Remove ${activeReaction.label}` : 'Like post'}
              >
                <ActiveReactionIcon className="w-4 h-4" />
                <span className="tabular-nums">{post.totalReactions}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setOpenReactionMenuPostId(openReactionMenuPostId === post.id ? null : post.id)
                }
                className={`min-h-[42px] px-1.5 rounded-r-lg transition-colors ${
                  post.userReaction ? 'text-emerald-800 bg-emerald-50 hover:bg-emerald-100' : 'hover:bg-neutral-100'
                }`}
                aria-label="Choose reaction"
              >
                <SmilePlus className="w-3.5 h-3.5" />
              </button>

              {openReactionMenuPostId === post.id && (
                <div className="absolute left-0 bottom-12 z-20 flex items-center gap-1 p-1.5 bg-white border border-neutral-200 rounded-xl shadow-lg">
                  {REACTION_META.map((item) => {
                    const Icon = item.icon;
                    const selected = post.userReaction === item.type;
                    return (
                      <button
                        key={item.type}
                        type="button"
                        onClick={() => void handleReaction(post, item.type)}
                        className={`min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                          selected ? 'bg-emerald-800 text-white' : 'text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void toggleComments(post.id)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-colors ${
                openCommentsPostId === post.id ? 'bg-neutral-100 text-neutral-950 font-semibold' : 'hover:bg-neutral-100'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span className="tabular-nums">{post.commentCount}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRepost(post)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg transition-colors ${
                post.userReposted ? 'text-emerald-800 font-semibold bg-emerald-50' : 'hover:bg-neutral-100'
              }`}
              aria-label="Repost"
            >
              <Repeat2 className="w-4 h-4" />
              <span className="tabular-nums">{post.repostCount}</span>
            </button>
          </div>

          <div className="flex items-center gap-1 relative">
            <button
              type="button"
              onClick={() => void handleBookmark(post)}
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg transition-colors ${
                post.userBookmarked ? 'text-emerald-800 bg-emerald-50' : 'hover:bg-neutral-100'
              }`}
              aria-label="Bookmark post"
            >
              <Bookmark className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof navigator !== 'undefined' && 'share' in navigator) {
                  void handleShareAction(post, 'native');
                } else {
                  setOpenShareMenuPostId(openShareMenuPostId === post.id ? null : post.id);
                }
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-2.5 rounded-lg hover:bg-neutral-100"
              aria-label="Share post"
            >
              {copiedId === post.id ? (
                <Check className="w-4 h-4 text-emerald-800" />
              ) : (
                <Share2 className="w-4 h-4" />
              )}
              {post.shareCount > 0 && <span className="tabular-nums">{post.shareCount}</span>}
              {copiedId === post.id && <span className="text-[11px] text-emerald-800 font-medium">Copied</span>}
            </button>

            {openShareMenuPostId === post.id && (
              <div className="absolute right-0 bottom-12 z-20 w-44 bg-white border border-neutral-200 rounded-xl shadow-lg p-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => void handleShareAction(post, 'copy')}
                  className="w-full min-h-[38px] flex items-center gap-2 px-2.5 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 rounded-lg text-left"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy post link</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Comments Section (Nested Replies + Delete) */}
        {openCommentsPostId === post.id && (
          <div className="mt-3 pt-3 border-t border-neutral-100 space-y-3">
            {topComments.length === 0 ? (
              <p className="text-xs text-neutral-500">No comments yet. Start the discussion below.</p>
            ) : (
              topComments.map((c) => {
                const replies = repliesByParent.get(c.id) ?? [];
                const canDeleteTop =
                  currentUser && (currentUser.id === c.author.id || isAuthor || canModerate);
                return (
                  <div key={c.id} className="space-y-2">
                    <div className="flex gap-2.5">
                      <Avatar name={c.author.displayName} src={c.author.avatarUrl} size="sm" />
                      <div className="flex-1 bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-neutral-900">{c.author.displayName}</span>
                          <span className="text-neutral-400">{formatRelativeTime(c.createdAt)}</span>
                        </div>
                        <p className="text-xs text-neutral-700 mt-1 whitespace-pre-wrap">
                          {renderRichText(c.content)}
                        </p>
                        <div className="mt-1.5 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTargetByPost((prev) => ({
                                ...prev,
                                [post.id]: { id: c.id, authorName: c.author.displayName },
                              }))
                            }
                            className="text-[11px] font-medium text-emerald-800 hover:underline"
                          >
                            Reply
                          </button>
                          {canDeleteTop && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteComment(post.id, c.id)}
                              className="text-[11px] font-medium text-neutral-400 hover:text-red-700"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {replies.map((reply) => {
                      const canDeleteReply =
                        currentUser && (currentUser.id === reply.author.id || isAuthor || canModerate);
                      return (
                        <div key={reply.id} className="flex gap-2.5 ml-8">
                          <Avatar name={reply.author.displayName} src={reply.author.avatarUrl} size="sm" />
                          <div className="flex-1 bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-neutral-900">{reply.author.displayName}</span>
                              <span className="text-neutral-400">{formatRelativeTime(reply.createdAt)}</span>
                            </div>
                            <p className="text-xs text-neutral-700 mt-1 whitespace-pre-wrap">
                              {renderRichText(reply.content)}
                            </p>
                            {canDeleteReply && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(post.id, reply.id)}
                                className="mt-1 text-[11px] font-medium text-neutral-400 hover:text-red-700"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })
            )}

            {replyTarget && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                <span>Replying to {replyTarget.authorName}</span>
                <button
                  type="button"
                  onClick={() => setReplyTargetByPost((prev) => ({ ...prev, [post.id]: null }))}
                  className="font-medium hover:underline"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="relative">
              {commentMentionTarget?.postId === post.id && getSuggestedMentions(commentMentionTarget.query).length > 0 && (
                <div className="mb-1.5 bg-white border border-neutral-200 rounded-xl shadow-md p-1 space-y-0.5">
                  {getSuggestedMentions(commentMentionTarget.query).map((student) => (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => insertCommentMention(post.id, student.handle)}
                      className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50 rounded-lg flex items-center justify-between"
                    >
                      <span className="font-semibold text-neutral-900">{student.displayName}</span>
                      <span className="text-neutral-500">@{student.handle}</span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentDraftByPost[post.id] ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCommentDraftByPost((prev) => ({ ...prev, [post.id]: val }));
                    const mq = extractTrailingMentionQuery(val);
                    setCommentMentionTarget(mq !== null ? { postId: post.id, query: mq } : null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void submitComment(post.id);
                    }
                  }}
                  placeholder={replyTarget ? `Reply to ${replyTarget.authorName}...` : 'Add a comment or @tag someone...'}
                  className="flex-1 min-h-[42px] px-3 py-1.5 text-xs border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
                />
                <button
                  type="button"
                  onClick={() => void submitComment(post.id)}
                  className="min-h-[42px] px-4 py-1.5 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl"
                >
                  {replyTarget ? 'Reply' : 'Post'}
                </button>
              </div>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-5">
      {/* Shared Deep-Linked Post */}
      {sharedPost && renderPostCard(sharedPost, 'shared')}

      {/* Trending Post Spotlight (first thing students see) */}
      {!sharedPost && !hashtag && !debouncedSearch && trendingPost && renderPostCard(trendingPost, 'trending')}

      {/* Accessible Quick Create Post Bar (opens full composer modal) */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-3 sm:p-4 flex flex-wrap sm:flex-nowrap items-center gap-3">
        <Avatar name={currentUser?.displayName ?? 'Guest Student'} src={currentUser?.avatarUrl} size="md" />
        <button
          type="button"
          onClick={openComposer}
          className="flex-1 min-w-[160px] min-h-[42px] px-4 py-2 text-left text-xs sm:text-sm text-neutral-500 bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 rounded-xl transition-colors"
        >
          {currentUser
            ? `Share an update with ${currentUser.universityShortName ?? 'campus'}...`
            : 'Sign in to share an update, photo, or video...'}
        </button>
        <div className="flex items-center gap-1.5 w-full sm:w-auto justify-end">
          <button
            type="button"
            onClick={openComposer}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-xl transition-colors"
          >
            <ImagePlus className="w-4 h-4 text-emerald-700" />
            <span className="hidden sm:inline">Photo</span>
          </button>
          <button
            type="button"
            onClick={openComposer}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-xl transition-colors"
          >
            <Video className="w-4 h-4 text-emerald-700" />
            <span className="hidden sm:inline">Video</span>
          </button>
          <button
            type="button"
            onClick={openComposer}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
          >
            <PenSquare className="w-3.5 h-3.5" />
            <span>Create Post</span>
          </button>
        </div>
      </div>

      {/* Focused Create Post Modal */}
      {showComposerModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowComposerModal(false)}
        >
          <form
            onSubmit={handleCreatePost}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xl bg-white border border-neutral-200 rounded-t-2xl sm:rounded-2xl shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
              <div className="flex items-center gap-2.5">
                <Avatar name={currentUser?.displayName ?? 'Student'} src={currentUser?.avatarUrl} size="sm" />
                <div>
                  <h2 className="font-display text-sm font-bold text-neutral-950">Create Post</h2>
                  <p className="text-[11px] text-neutral-500">
                    {currentUser?.universityShortName ?? 'UniLink'} · Type @ to tag or # for topics
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowComposerModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
                aria-label="Close post composer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <textarea
                rows={4}
                autoFocus
                maxLength={1500}
                value={newContent}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewContent(val);
                  setActiveMentionQuery(extractTrailingMentionQuery(val));
                }}
                placeholder={`What's happening at ${currentUser?.universityShortName ?? 'campus'}?`}
                className="w-full resize-none text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none"
              />

              {activeMentionQuery !== null && getSuggestedMentions(activeMentionQuery).length > 0 && (
                <div className="mt-1 bg-white border border-neutral-200 rounded-xl shadow-md p-1.5 space-y-0.5">
                  <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                    Tag a student (sends notification)
                  </p>
                  {getSuggestedMentions(activeMentionQuery).map((student) => (
                    <button
                      key={student.id}
                      type="button"
                      onClick={() => insertComposerMention(student.handle)}
                      className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-emerald-50 rounded-lg flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-neutral-900 truncate">{student.displayName}</span>
                      <span className="text-neutral-500 shrink-0">
                        @{student.handle} · {student.universityShortName}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {attachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {attachments.map((att) => (
                  <div key={att.id} className="relative rounded-xl overflow-hidden border border-neutral-200 bg-neutral-100">
                    {att.type === 'video' ? (
                      <video
                        src={att.url}
                        controls
                        playsInline
                        muted
                        preload="metadata"
                        className="w-full max-h-56 bg-black"
                      />
                    ) : (
                      <ResilientImage src={att.url} alt={att.alt} className="w-full max-h-56 object-cover" />
                    )}
                    <button
                      type="button"
                      onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                      className="absolute top-2 right-2 min-h-[32px] min-w-[32px] flex items-center justify-center bg-black/80 text-white rounded-lg"
                      aria-label="Remove attachment"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {showUrlInput && (
              <div className="p-2.5 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row gap-2">
                <select
                  value={externalMediaType}
                  onChange={(e) => setExternalMediaType(e.target.value as 'image' | 'video')}
                  className="px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                >
                  <option value="video">Video URL</option>
                  <option value="image">Image URL</option>
                </select>
                <input
                  type="url"
                  value={externalMediaUrl}
                  onChange={(e) => setExternalMediaUrl(e.target.value)}
                  placeholder="https://example.com/campus-clip.mp4"
                  className="flex-1 px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                />
                <button
                  type="button"
                  onClick={handleAddExternalUrl}
                  className="px-3 py-1.5 bg-neutral-900 text-white text-xs font-semibold rounded-lg"
                >
                  Attach
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-neutral-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <label className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer transition-colors">
                  <ImagePlus className="w-4 h-4 text-emerald-700" />
                  <span>Photo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    onChange={(e) => void handleMediaFiles(e, 'image')}
                    className="hidden"
                  />
                </label>

                <label className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 rounded-lg cursor-pointer transition-colors">
                  <Video className="w-4 h-4 text-emerald-700" />
                  <span>Video</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    onChange={(e) => void handleMediaFiles(e, 'video')}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowUrlInput((s) => !s)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-100 rounded-lg transition-colors"
                >
                  <Link2 className="w-4 h-4" />
                  <span className="hidden sm:inline">Media Link</span>
                </button>

                {uploadingMedia && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 font-medium px-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Uploading...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] text-neutral-400 tabular-nums">{newContent.length}/1500</span>
                <button
                  type="submit"
                  disabled={posting || uploadingMedia || (!newContent.trim() && attachments.length === 0)}
                  className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-xs font-semibold rounded-xl transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{posting ? 'Publishing...' : 'Publish Post'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Daily Personalized RSS Web & Campus News Digest */}
      {newsItems.length > 0 && (
        <section className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper className="w-4 h-4 text-emerald-800 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold text-neutral-950 truncate">
                  Daily Web &amp; Academic Digest
                </h2>
                <p className="text-[11px] text-neutral-500 truncate">
                  Refreshed daily from curated RSS feeds · Personalized from your department &amp; video activity
                  {newsLastFetched ? ` · ${new Date(newsLastFetched).toLocaleDateString()}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={refreshingNews}
              onClick={async () => {
                setRefreshingNews(true);
                try {
                  await api.refreshRssNews();
                  const next = await api.getRssNews();
                  appStore.setNews(next.items, next.lastFetchedAt);
                } catch (err) {
                  appStore.toast(err instanceof Error ? err.message : 'Unable to refresh digest.', 'error');
                } finally {
                  setRefreshingNews(false);
                }
              }}
              className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 border border-neutral-200 rounded-lg shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingNews ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {newsItems.slice(0, 4).map((item) => (
              <a
                key={item.id}
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                className="group p-3.5 rounded-xl border border-neutral-200 hover:border-emerald-700 bg-neutral-50/50 hover:bg-emerald-50/20 transition-colors flex flex-col justify-between gap-2"
              >
                <div>
                  <p className="text-[11px] font-medium text-emerald-800">
                    {item.source} · {item.category}
                  </p>
                  <h3 className="text-xs font-bold text-neutral-950 group-hover:text-emerald-900 mt-1 line-clamp-2 flex items-start justify-between gap-2">
                    <span>{item.title}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-neutral-400 group-hover:text-emerald-800" />
                  </h3>
                  <p className="text-[11px] text-neutral-600 mt-1 line-clamp-2">{item.summary}</p>
                </div>
                {item.relevanceReason && (
                  <p className="text-[10px] text-neutral-500 pt-1 border-t border-neutral-100">
                    {item.relevanceReason}
                  </p>
                )}
              </a>
            ))}
          </div>
        </section>
      )}

      {/* Feed Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl overflow-x-auto">
          {(
            [
              { id: 'all', label: 'For You' },
              { id: 'campus', label: 'My Campus' },
              { id: 'videos', label: 'Videos' },
              { id: 'following', label: 'Following' },
              { id: 'bookmarks', label: 'Saved' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                if ((tab.id === 'following' || tab.id === 'bookmarks') && !currentUser) {
                  onRequireAuth();
                  return;
                }
                setFilter(tab.id);
              }}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search posts or #tags..."
            className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
          />
        </div>
      </div>

      {hashtag && (
        <div className="flex items-center justify-between px-4 py-2 bg-neutral-100 rounded-xl text-xs">
          <span>
            Filtering by topic <strong className="font-semibold text-emerald-800">#{hashtag}</strong>
          </span>
          <button type="button" onClick={() => setHashtag('')} className="text-neutral-600 hover:text-neutral-950 font-medium">
            Clear topic
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {/* Feed List */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-white border border-neutral-200 rounded-2xl p-5 animate-pulse space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-neutral-200" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-36 bg-neutral-200 rounded" />
                  <div className="h-3 w-48 bg-neutral-100 rounded" />
                </div>
              </div>
              <div className="h-4 w-full bg-neutral-100 rounded" />
              <div className="h-4 w-3/4 bg-neutral-100 rounded" />
            </div>
          ))}
        </div>
      ) : visiblePosts.length === 0 && !trendingPost ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center">
          <h3 className="font-display text-base font-semibold text-neutral-900">No posts match this view yet</h3>
          <p className="text-xs text-neutral-500 mt-1">Be the first student to start a conversation or switch your feed filter.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {visiblePosts.map((post) => renderPostCard(post, 'default'))}

          {hasMore && (
            <button
              type="button"
              onClick={() => void loadPosts(posts.length, true)}
              className="w-full min-h-[44px] py-2.5 text-xs font-semibold text-neutral-700 bg-white border border-neutral-200 rounded-xl hover:bg-neutral-50"
            >
              Load older updates
            </button>
          )}
        </div>
      )}

      {/* Persistent Floating Create Post Button */}
      <button
        type="button"
        onClick={openComposer}
        aria-label="Create new post"
        className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-30 min-h-[48px] inline-flex items-center gap-2 px-4 py-3 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-2xl shadow-lg hover:shadow-xl transition-all"
      >
        <PenSquare className="w-4 h-4" />
        <span>New Post</span>
      </button>

      {/* Fullscreen Vertical Social Shorts Player (double-tap any video) */}
      {shortsStartPostId && (
        <ShortsPlayerModal
          posts={posts.filter((p) => p.media.some((m) => m.type === 'video'))}
          initialPostId={shortsStartPostId}
          currentUser={currentUser}
          onRequireAuth={onRequireAuth}
          onReact={(post) => handleReaction(post, post.userReaction ?? 'like')}
          onRepost={(post) => handleRepost(post)}
          onShare={(post) => handleShareAction(post, 'native')}
          onPostUpdated={syncPostInState}
          onClose={() => setShortsStartPostId(null)}
        />
      )}
    </div>
  );
};
