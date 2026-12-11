import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Heart,
  MessageSquare,
  Repeat2,
  Send,
  Share2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AuthenticatedSessionUser, PostCommentView, PostView } from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { Avatar } from './Avatar.tsx';

interface ShortsPlayerModalProps {
  posts: PostView[];
  initialPostId: string;
  currentUser: AuthenticatedSessionUser | null;
  onRequireAuth: () => void;
  onReact: (post: PostView) => Promise<void>;
  onRepost: (post: PostView) => Promise<void>;
  onShare: (post: PostView) => Promise<void>;
  onPostUpdated: (post: PostView) => void;
  onClose: () => void;
}

export const ShortsPlayerModal: React.FC<ShortsPlayerModalProps> = ({
  posts,
  initialPostId,
  currentUser,
  onRequireAuth,
  onReact,
  onRepost,
  onShare,
  onPostUpdated,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const trackedViews = useRef<Set<string>>(new Set());

  const [activeIndex, setActiveIndex] = useState(() => {
    const idx = posts.findIndex((p) => p.id === initialPostId);
    return idx >= 0 ? idx : 0;
  });
  const [muted, setMuted] = useState(false);
  const [commentsOpenFor, setCommentsOpenFor] = useState<string | null>(null);
  const [comments, setComments] = useState<PostCommentView[]>([]);
  const [commentDraft, setCommentDraft] = useState('');

  // Scroll to initial video on mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const idx = posts.findIndex((p) => p.id === initialPostId);
    if (idx > 0) {
      el.scrollTo({ top: idx * el.clientHeight, behavior: 'instant' as ScrollBehavior });
    }
  }, [initialPostId, posts]);

  // Escape key to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Auto-play active video & record view for RSS news personalization
  useEffect(() => {
    const activePost = posts[activeIndex];
    Object.entries(videoRefs.current).forEach(([postId, vid]) => {
      if (!vid) return;
      if (activePost && postId === activePost.id) {
        vid.muted = muted;
        void vid.play().catch(() => {
          vid.muted = true;
          void vid.play().catch(() => {});
        });
      } else {
        vid.pause();
      }
    });

    if (activePost && !trackedViews.current.has(activePost.id)) {
      trackedViews.current.add(activePost.id);
      void api.trackPostView(activePost.id).catch(() => {});
    }
  }, [activeIndex, muted, posts]);

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el || el.clientHeight === 0) return;
    const nextIdx = Math.round(el.scrollTop / el.clientHeight);
    if (nextIdx !== activeIndex && nextIdx >= 0 && nextIdx < posts.length) {
      setActiveIndex(nextIdx);
    }
  };

  const scrollToSlide = (targetIdx: number) => {
    const el = containerRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(posts.length - 1, targetIdx));
    el.scrollTo({ top: clamped * el.clientHeight, behavior: 'smooth' });
  };

  const openCommentsDrawer = async (postId: string) => {
    if (commentsOpenFor === postId) {
      setCommentsOpenFor(null);
      return;
    }
    setCommentsOpenFor(postId);
    try {
      const res = await api.getComments(postId);
      setComments(res.comments);
    } catch {
      setComments([]);
    }
  };

  const submitComment = async (postId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const text = commentDraft.trim();
    if (!text) return;
    const res = await api.addComment(postId, text, null);
    setComments((prev) => [...prev, res.comment]);
    if (res.post) onPostUpdated(res.post);
    setCommentDraft('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Campus Video Shorts"
      className="fixed inset-0 z-50 bg-black text-white flex flex-col"
    >
      {/* Top Overlay Header */}
      <div className="absolute top-0 left-0 right-0 z-20 p-4 flex items-center justify-between bg-gradient-to-b from-black/75 to-transparent pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-3">
          <span className="font-display text-sm font-bold tracking-tight">Campus Shorts</span>
          <span className="text-xs text-neutral-300 tabular-nums">
            {activeIndex + 1} / {posts.length}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-black/60 hover:bg-black/80 border border-white/15"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-black/60 hover:bg-black/80 border border-white/15"
            aria-label="Exit shorts"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Desktop quick navigation arrows */}
      <div className="hidden md:flex flex-col gap-2 fixed right-6 top-1/2 -translate-y-1/2 z-20">
        <button
          type="button"
          onClick={() => scrollToSlide(activeIndex - 1)}
          disabled={activeIndex === 0}
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
          aria-label="Previous short"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => scrollToSlide(activeIndex + 1)}
          disabled={activeIndex >= posts.length - 1}
          className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30"
          aria-label="Next short"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>

      {/* Snap-Scrolling Feed */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto snap-y snap-mandatory"
      >
        {posts.map((post) => {
          const videoMedia = post.media.find((m) => m.type === 'video');
          if (!videoMedia) return null;
          return (
            <section
              key={post.id}
              className="relative h-full w-full snap-start flex items-center justify-center bg-black"
            >
              <video
                ref={(el) => {
                  videoRefs.current[post.id] = el;
                }}
                src={videoMedia.url}
                loop
                playsInline
                muted={muted}
                onClick={(e) => {
                  const vid = e.currentTarget;
                  if (vid.paused) void vid.play();
                  else vid.pause();
                }}
                className="max-h-full max-w-full w-full md:w-auto md:max-w-lg h-full object-contain cursor-pointer"
              />

              {/* Bottom Caption Overlay */}
              <div className="absolute bottom-0 left-0 right-16 p-5 bg-gradient-to-t from-black/90 via-black/40 to-transparent pointer-events-none">
                <div className="max-w-lg mx-auto space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <Avatar name={post.author.displayName} src={post.author.avatarUrl} size="sm" />
                    <span className="text-xs font-bold">{post.author.displayName}</span>
                    <span className="text-[11px] text-neutral-300">
                      @{post.author.handle} · {post.author.universityShortName}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-100 line-clamp-3 leading-relaxed">{post.content}</p>
                </div>
              </div>

              {/* Right Action Rail */}
              <div className="absolute right-3 sm:right-6 bottom-8 flex flex-col items-center gap-4">
                <button
                  type="button"
                  onClick={() => void onReact(post)}
                  className="flex flex-col items-center gap-1"
                  aria-label="Like video"
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center ${
                      post.userReaction ? 'bg-emerald-600 text-white' : 'bg-white/15 hover:bg-white/25'
                    }`}
                  >
                    <Heart className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums">{post.totalReactions}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openCommentsDrawer(post.id)}
                  className="flex flex-col items-center gap-1"
                  aria-label="Open comments"
                >
                  <span className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center">
                    <MessageSquare className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums">{post.commentCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onRepost(post)}
                  className="flex flex-col items-center gap-1"
                  aria-label="Repost"
                >
                  <span
                    className={`w-11 h-11 rounded-full flex items-center justify-center ${
                      post.userReposted ? 'bg-emerald-600 text-white' : 'bg-white/15 hover:bg-white/25'
                    }`}
                  >
                    <Repeat2 className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums">{post.repostCount}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onShare(post)}
                  className="flex flex-col items-center gap-1"
                  aria-label="Share video"
                >
                  <span className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center">
                    <Share2 className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-semibold tabular-nums">{post.shareCount}</span>
                </button>

                <div className="flex flex-col items-center gap-0.5 text-neutral-300">
                  <Eye className="w-4 h-4" />
                  <span className="text-[10px] tabular-nums">{post.viewCount ?? 0}</span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Comments Sheet inside Shorts */}
      {commentsOpenFor && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-neutral-900 border-t border-neutral-800 rounded-t-2xl p-4 max-h-[60vh] flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
            <h3 className="font-display text-xs font-bold text-white">Comments ({comments.length})</h3>
            <button
              type="button"
              onClick={() => setCommentsOpenFor(null)}
              className="p-1 text-neutral-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
            {comments.length === 0 ? (
              <p className="text-xs text-neutral-400">No comments yet. Be the first!</p>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2.5">
                  <Avatar name={c.author.displayName} src={c.author.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1 bg-neutral-800 rounded-xl px-3 py-2">
                    <p className="text-[11px] font-semibold text-white">{c.author.displayName}</p>
                    <p className="text-xs text-neutral-200 mt-0.5">{c.content}</p>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="pt-2 flex gap-2">
            <input
              type="text"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void submitComment(commentsOpenFor);
                }
              }}
              placeholder="Write a comment or @tag someone..."
              className="flex-1 min-h-[40px] px-3 text-xs bg-neutral-800 text-white border border-neutral-700 rounded-xl"
            />
            <button
              type="button"
              onClick={() => void submitComment(commentsOpenFor)}
              className="min-h-[40px] px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl inline-flex items-center gap-1"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
