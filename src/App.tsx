/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Compass,
  Home,
  MessageSquare,
  Shield,
  ShoppingBag,
  Sparkles,
  User,
} from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  AuthTokensResponse,
  Department,
  Faculty,
  PodcastEpisodeView,
  PodcastView,
  University,
} from '../shared/types.ts';
import { api, getAccessToken, setSessionTokens } from './services/api.ts';
import { realtimeClient } from './services/ws.ts';
import { Avatar } from './components/Avatar.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { FeedView } from './components/FeedView.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { CommunitiesHub } from './components/CommunitiesHub.tsx';
import { EngagementHub } from './components/EngagementHub.tsx';
import { MarketplaceView } from './components/MarketplaceView.tsx';
import { MessagesView } from './components/MessagesView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { AdminConsoleView } from './components/AdminConsoleView.tsx';
import { OfflineIndicator, PWAInstallButton, PWAInstallCard } from './components/PWAInstallPrompt.tsx';
import { PodcastMiniPlayer, type ActivePodcastTrack } from './components/PodcastMiniPlayer.tsx';

type NavTab =
  | 'home'
  | 'explore'
  | 'communities'
  | 'engagement'
  | 'marketplace'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'admin';

type CommunitiesSection = 'communities' | 'studyrooms' | 'library' | 'careers' | 'events';
type EngagementSection = 'storymode' | 'podcasts' | 'challenges';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [communitiesSection, setCommunitiesSection] = useState<CommunitiesSection>('communities');
  const [pendingStudyRoomId, setPendingStudyRoomId] = useState<string | null>(null);
  const [engagementSection, setEngagementSection] = useState<EngagementSection>('storymode');

  const [currentUser, setCurrentUser] = useState<AuthenticatedSessionUser | null>(null);
  const [verificationCodePreview, setVerificationCodePreview] = useState<string | null>(null);

  const [universities, setUniversities] = useState<University[]>([]);
  const [faculties, setFaculties] = useState<Faculty[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('register');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [dmTargetUserId, setDmTargetUserId] = useState<string | null>(null);

  // Global minimized podcast player state (persists across tabs)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingResumeSecondsRef = useRef<number>(0);
  const lastSavedProgressAtRef = useRef<number>(0);
  const [activePodcastTrack, setActivePodcastTrack] = useState<ActivePodcastTrack | null>(null);
  const [isPodcastPlaying, setIsPodcastPlaying] = useState(false);
  const [podcastCurrentTime, setPodcastCurrentTime] = useState(0);
  const [podcastDuration, setPodcastDuration] = useState(0);

  const loadAcademicDirectory = useCallback(async () => {
    try {
      const res = await api.getUniversities();
      setUniversities(res.universities);
      setFaculties(res.faculties);
      setDepartments(res.departments);
    } catch {
      // Directory retry handled gracefully
    }
  }, []);

  useEffect(() => {
    void loadAcademicDirectory();
    api
      .restoreSession()
      .then((user) => {
        if (user) {
          setCurrentUser(user);
        }
      })
      .catch(() => {});

    // Handle direct Study Room invite links (?room=<id>)
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get('room');
      if (roomParam) {
        setPendingStudyRoomId(roomParam);
        setCommunitiesSection('studyrooms');
        setActiveTab('communities');
      }
    } catch {
      // Ignore query parse failures
    }
  }, [loadAcademicDirectory]);

  // Connect WebSocket when authenticated
  useEffect(() => {
    const token = getAccessToken();
    if (!currentUser || !token) {
      realtimeClient.disconnect();
      return;
    }

    realtimeClient.connect(token);
    api
      .getNotifications()
      .then((res) => setUnreadNotifications(res.unreadCount))
      .catch(() => {});

    const unsub = realtimeClient.subscribe((evt) => {
      if (evt.type === 'presence:sync') {
        setOnlineUserIds(evt.onlineUserIds);
      } else if (evt.type === 'notification:new') {
        setUnreadNotifications((c) => c + 1);
      }
    });

    return () => {
      unsub();
    };
  }, [currentUser]);

  const persistEpisodeProgress = useCallback(
    (episodeId: string, seconds: number) => {
      if (!currentUser || !episodeId) return;
      void api.saveEpisodeProgress(episodeId, Math.max(0, Math.floor(seconds))).catch(() => {});
    },
    [currentUser],
  );

  const handlePlayPodcastEpisode = useCallback(
    (podcast: PodcastView, episode: PodcastEpisodeView) => {
      const audio = audioRef.current;
      if (activePodcastTrack?.episode.id === episode.id && audio) {
        if (isPodcastPlaying) {
          audio.pause();
          setIsPodcastPlaying(false);
          persistEpisodeProgress(episode.id, audio.currentTime);
        } else {
          void audio.play().then(() => setIsPodcastPlaying(true)).catch(() => {});
        }
        return;
      }

      if (activePodcastTrack && audio) {
        persistEpisodeProgress(activePodcastTrack.episode.id, audio.currentTime);
      }

      const initialSeek =
        episode.progressSeconds > 0 && episode.progressSeconds < Math.max(episode.durationSeconds - 3, 1)
          ? episode.progressSeconds
          : 0;
      pendingResumeSecondsRef.current = initialSeek;
      setPodcastCurrentTime(initialSeek);
      setPodcastDuration(episode.durationSeconds || 0);
      setActivePodcastTrack({ podcast, episode });

      if (audio) {
        audio.src = episode.audioUrl;
        audio.load();
        void audio.play().then(() => setIsPodcastPlaying(true)).catch(() => setIsPodcastPlaying(false));
      }
    },
    [activePodcastTrack, isPodcastPlaying, persistEpisodeProgress],
  );

  const handleTogglePodcastPlay = () => {
    const audio = audioRef.current;
    if (!audio || !activePodcastTrack) return;
    if (isPodcastPlaying) {
      audio.pause();
      setIsPodcastPlaying(false);
      persistEpisodeProgress(activePodcastTrack.episode.id, audio.currentTime);
    } else {
      void audio.play().then(() => setIsPodcastPlaying(true)).catch(() => {});
    }
  };

  const handleSeekPodcast = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !activePodcastTrack) return;
    const target = Math.max(0, Math.min(seconds, podcastDuration || activePodcastTrack.episode.durationSeconds || 1));
    audio.currentTime = target;
    setPodcastCurrentTime(target);
  };

  const handleSkipPodcast = (deltaSeconds: number) => {
    const audio = audioRef.current;
    if (!audio || !activePodcastTrack) return;
    const maxDur = podcastDuration || activePodcastTrack.episode.durationSeconds || 0;
    const next = Math.max(0, Math.min((audio.currentTime || 0) + deltaSeconds, maxDur || 99999));
    audio.currentTime = next;
    setPodcastCurrentTime(next);
  };

  const handleDismissMiniPlayer = () => {
    const audio = audioRef.current;
    if (audio && activePodcastTrack) {
      persistEpisodeProgress(activePodcastTrack.episode.id, audio.currentTime);
      audio.pause();
    }
    setIsPodcastPlaying(false);
    setActivePodcastTrack(null);
  };

  const handleAuthenticated = (auth: AuthTokensResponse, codePreview?: string) => {
    setSessionTokens(auth.accessToken);
    setCurrentUser(auth.user);
    setVerificationCodePreview(codePreview ?? null);
    setShowAuthModal(false);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // Clear local session regardless
    }
    setSessionTokens(null);
    realtimeClient.disconnect();
    setCurrentUser(null);
    setUnreadNotifications(0);
    setActiveTab('home');
  };

  const openDirectMessage = (targetUserId: string) => {
    setDmTargetUserId(targetUserId);
    setActiveTab('messages');
  };

  const handleOpenStudyRoom = (roomId: string) => {
    setPendingStudyRoomId(roomId);
    setCommunitiesSection('studyrooms');
    setActiveTab('communities');
  };

  const handleNavigateFromNotification = (targetTab: string, targetId?: string | null) => {
    if (targetTab === 'study_room') {
      if (targetId) setPendingStudyRoomId(targetId);
      setCommunitiesSection('studyrooms');
      setActiveTab('communities');
      return;
    }
    if (targetTab === 'podcasts') {
      setEngagementSection('podcasts');
      setActiveTab('engagement');
      return;
    }
    if (targetTab === 'communities') {
      setCommunitiesSection('communities');
      setActiveTab('communities');
      return;
    }
    setActiveTab((targetTab as NavTab) || 'home');
  };

  const isAdmin = Boolean(
    currentUser && ['moderator', 'university_admin', 'super_admin'].includes(currentUser.role),
  );

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-950 flex flex-col">
      {/* Persistent Global Audio Element for Podcasts */}
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (pendingResumeSecondsRef.current > 0 && pendingResumeSecondsRef.current < (el.duration || 999999)) {
            el.currentTime = pendingResumeSecondsRef.current;
            pendingResumeSecondsRef.current = 0;
          }
          if (Number.isFinite(el.duration) && el.duration > 0) {
            setPodcastDuration(el.duration);
          }
        }}
        onTimeUpdate={(e) => {
          const now = e.currentTarget.currentTime;
          setPodcastCurrentTime(now);
          if (activePodcastTrack && Date.now() - lastSavedProgressAtRef.current > 10_000) {
            lastSavedProgressAtRef.current = Date.now();
            persistEpisodeProgress(activePodcastTrack.episode.id, now);
          }
        }}
        onEnded={() => {
          if (activePodcastTrack) {
            persistEpisodeProgress(activePodcastTrack.episode.id, podcastDuration || activePodcastTrack.episode.durationSeconds);
          }
          setIsPodcastPlaying(false);
        }}
        onPause={() => {
          setIsPodcastPlaying(false);
        }}
        onPlay={() => {
          setIsPodcastPlaying(true);
        }}
      />

      {/* Desktop & Mobile Top Navigation Bar (Strict 3-zone contract) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-neutral-200 px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="font-display text-lg font-extrabold tracking-tight text-neutral-950 whitespace-nowrap shrink-0 flex items-center gap-2"
        >
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-800" aria-hidden="true" />
          <span>UniLink</span>
        </button>

        {/* Zone 2: Desktop Single-Line Navigation Links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-neutral-600">
          {(
            [
              { id: 'home', label: 'Home' },
              { id: 'explore', label: 'Explore' },
              { id: 'communities', label: 'Study & Communities' },
              { id: 'engagement', label: 'Stories & Podcasts' },
              { id: 'marketplace', label: 'Marketplace' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                activeTab === item.id
                  ? 'text-emerald-800 border-emerald-800 font-semibold'
                  : 'border-transparent hover:text-neutral-950'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {currentUser ? (
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className="min-h-[40px] inline-flex items-center gap-2 px-2.5 py-1 rounded-xl hover:bg-neutral-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Avatar name={currentUser.displayName} src={currentUser.avatarUrl} size="sm" />
              <span className="hidden sm:inline text-xs font-semibold text-neutral-900 max-w-[120px] truncate">
                {currentUser.displayName}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
              className="min-h-[40px] px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 transition-colors"
            >
              Join Campus
            </button>
          )}
        </div>
      </header>

      {/* Main Responsive Workspace */}
      <div
        className={`flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 ${
          activePodcastTrack ? 'pb-40 lg:pb-24' : 'pb-24 lg:pb-8'
        }`}
      >
        {/* Desktop Left Navigation Rail */}
        <aside className="hidden lg:block lg:col-span-3">
          <div className="sticky top-20 space-y-4">
            <div className="bg-white border border-neutral-200 rounded-2xl p-2 space-y-1">
              {(
                [
                  { id: 'home', label: 'Home Feed', icon: Home },
                  { id: 'explore', label: 'Students & Peers', icon: Compass },
                  { id: 'communities', label: 'Communities, Rooms & Library', icon: BookOpen },
                  { id: 'engagement', label: 'Stories, Podcasts & Prizes', icon: Sparkles },
                  { id: 'marketplace', label: 'Campus Marketplace', icon: ShoppingBag },
                  { id: 'messages', label: 'Messages', icon: MessageSquare },
                  {
                    id: 'notifications',
                    label: unreadNotifications > 0 ? `Notifications (${unreadNotifications})` : 'Notifications',
                    icon: Bell,
                  },
                  { id: 'profile', label: 'Profile & Security', icon: User },
                  ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin Console', icon: Shield }] : []),
                ] as const
              ).map((nav) => {
                const Icon = nav.icon;
                const active = activeTab === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setActiveTab(nav.id)}
                    className={`w-full min-h-[42px] flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                      active ? 'bg-emerald-800 text-white font-semibold' : 'text-neutral-700 hover:bg-neutral-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{nav.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active University Context Card */}
            <div className="bg-white border border-neutral-200 rounded-2xl p-4 space-y-1.5">
              <p className="text-xs font-semibold text-neutral-950">
                {currentUser?.universityName ?? 'University of Ibadan'}
              </p>
              <p className="text-xs text-neutral-500">
                {currentUser
                  ? `${currentUser.facultyName} · ${currentUser.departmentName}`
                  : 'Launching across Nigerian & African university campuses'}
              </p>
              {!currentUser && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthModalMode('login');
                    setShowAuthModal(true);
                  }}
                  className="mt-2 w-full min-h-[36px] py-1.5 text-xs font-semibold text-emerald-800 border border-emerald-800 rounded-xl hover:bg-emerald-50"
                >
                  Sign In
                </button>
              )}
            </div>

            <PWAInstallCard />
          </div>
        </aside>

        {/* Main Content Viewport */}
        <main className="lg:col-span-9 min-w-0">
          {/* Mobile Quick Section Strip for sub-hubs not on the 5-item bottom bar */}
          <div className="flex lg:hidden items-center gap-2 overflow-x-auto pb-3 mb-3 border-b border-neutral-200">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => {
                setCommunitiesSection('studyrooms');
                setActiveTab('communities');
              }}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                activeTab === 'communities' && communitiesSection === 'studyrooms'
                  ? 'bg-neutral-950 text-white border-neutral-950'
                  : 'bg-white text-neutral-700 border-neutral-200'
              }`}
            >
              Study Rooms
            </button>
            <button
              type="button"
              onClick={() => {
                setEngagementSection('podcasts');
                setActiveTab('engagement');
              }}
              className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                activeTab === 'engagement' && engagementSection === 'podcasts'
                  ? 'bg-neutral-950 text-white border-neutral-950'
                  : 'bg-white text-neutral-700 border-neutral-200'
              }`}
            >
              Podcasts & Stories
            </button>
            {(
              [
                { id: 'notifications', label: unreadNotifications > 0 ? `Alerts (${unreadNotifications})` : 'Alerts' },
                { id: 'profile', label: 'Profile' },
                ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin' }] : []),
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setActiveTab(chip.id)}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                  activeTab === chip.id
                    ? 'bg-neutral-950 text-white border-neutral-950'
                    : 'bg-white text-neutral-700 border-neutral-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {activeTab === 'home' && (
            <FeedView
              currentUser={currentUser}
              universities={universities}
              onOpenStudyRoom={handleOpenStudyRoom}
              onRequireAuth={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
            />
          )}

          {activeTab === 'explore' && (
            <ExploreView
              currentUser={currentUser}
              universities={universities}
              faculties={faculties}
              departments={departments}
              onRequireAuth={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
              onStartDirectMessage={openDirectMessage}
            />
          )}

          {activeTab === 'communities' && (
            <CommunitiesHub
              currentUser={currentUser}
              universities={universities}
              faculties={faculties}
              departments={departments}
              initialSection={communitiesSection}
              initialStudyRoomId={pendingStudyRoomId}
              onClearInitialStudyRoom={() => setPendingStudyRoomId(null)}
              onNavigateFeed={() => setActiveTab('home')}
              onRequireAuth={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
            />
          )}

          {activeTab === 'engagement' && (
            <EngagementHub
              currentUser={currentUser}
              initialSection={engagementSection}
              activePodcastTrack={activePodcastTrack}
              isPodcastPlaying={isPodcastPlaying}
              podcastCurrentTime={podcastCurrentTime}
              onPlayPodcastEpisode={handlePlayPodcastEpisode}
              onRequireAuth={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
            />
          )}

          {activeTab === 'marketplace' && (
            <MarketplaceView
              currentUser={currentUser}
              universities={universities}
              onRequireAuth={() => {
                setAuthModalMode('register');
                setShowAuthModal(true);
              }}
              onContactSeller={openDirectMessage}
            />
          )}

          {activeTab === 'messages' && (
            <MessagesView
              currentUser={currentUser}
              initialTargetUserId={dmTargetUserId}
              onlineUserIds={onlineUserIds}
              onRequireAuth={() => {
                setAuthModalMode('login');
                setShowAuthModal(true);
              }}
              onClearInitialTarget={() => setDmTargetUserId(null)}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              currentUser={currentUser}
              onRequireAuth={() => {
                setAuthModalMode('login');
                setShowAuthModal(true);
              }}
              onNavigateTab={handleNavigateFromNotification}
              onUnreadCountChange={setUnreadNotifications}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileView
              currentUser={currentUser}
              verificationCodePreview={verificationCodePreview}
              onUserUpdated={(u) => setCurrentUser(u)}
              onLogout={() => void handleLogout()}
              onRequireAuth={() => {
                setAuthModalMode('login');
                setShowAuthModal(true);
              }}
            />
          )}

          {activeTab === 'admin' && (
            <AdminConsoleView
              currentUser={currentUser}
              onUniversitiesUpdated={() => void loadAcademicDirectory()}
            />
          )}
        </main>
      </div>

      {/* Global Minimized Podcast Mini-Player */}
      <PodcastMiniPlayer
        track={activePodcastTrack}
        isPlaying={isPodcastPlaying}
        currentTime={podcastCurrentTime}
        duration={podcastDuration}
        onTogglePlay={handleTogglePodcastPlay}
        onSeek={handleSeekPodcast}
        onSkip={handleSkipPodcast}
        onOpenPodcasts={() => {
          setEngagementSection('podcasts');
          setActiveTab('engagement');
        }}
        onClose={handleDismissMiniPlayer}
      />

      {/* Mobile Fixed Bottom Thumb Navigation Bar (5 primary destinations, compact height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-neutral-200 grid grid-cols-5 items-center">
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'explore', label: 'Explore', icon: Compass },
            { id: 'communities', label: 'Hubs', icon: BookOpen },
            { id: 'marketplace', label: 'Market', icon: ShoppingBag },
            { id: 'messages', label: 'Messages', icon: MessageSquare },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
                active ? 'text-emerald-800' : 'text-neutral-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal
        isOpen={showAuthModal}
        initialMode={authModalMode}
        universities={universities}
        faculties={faculties}
        departments={departments}
        onClose={() => setShowAuthModal(false)}
        onAuthenticated={handleAuthenticated}
      />
      <OfflineIndicator />
    </div>
  );
}
