import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookMarked,
  CheckCircle2,
  Clock,
  ExternalLink,
  Headphones,
  Heart,
  ImagePlus,
  Mic,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Trophy,
  Upload,
} from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  ChallengeView,
  PodcastCreatorRequestView,
  PodcastEpisodeView,
  PodcastView,
  PublicUserProfile,
  StoryChapterView,
  StoryNodeView,
  StoryView,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { ResilientImage } from './Avatar.tsx';
import type { ActivePodcastTrack } from './PodcastMiniPlayer.tsx';

interface EngagementHubProps {
  currentUser: AuthenticatedSessionUser | null;
  onRequireAuth: () => void;
  initialSection?: 'storymode' | 'podcasts' | 'challenges';
  activePodcastTrack?: ActivePodcastTrack | null;
  isPodcastPlaying?: boolean;
  podcastCurrentTime?: number;
  onPlayPodcastEpisode?: (podcast: PodcastView, episode: PodcastEpisodeView) => void;
}

interface DraftScene {
  id: string;
  title: string;
  narrative: string;
  imageUrl: string;
  isEnding: boolean;
  choices: Array<{ id: string; label: string; nextNodeId: string }>;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const EngagementHub: React.FC<EngagementHubProps> = ({
  currentUser,
  onRequireAuth,
  initialSection = 'storymode',
  activePodcastTrack = null,
  isPodcastPlaying = false,
  podcastCurrentTime = 0,
  onPlayPodcastEpisode,
}) => {
  const [section, setSection] = useState<'storymode' | 'podcasts' | 'challenges'>(initialSection);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // ---------------- STORYMODE STUDIO ----------------
  const [stories, setStories] = useState<StoryView[]>([]);
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const [storyComments, setStoryComments] = useState<
    Array<{ id: string; author: PublicUserProfile; content: string; createdAt: string }>
  >([]);
  const [storyCommentDraft, setStoryCommentDraft] = useState('');
  const [showPublishStory, setShowPublishStory] = useState(false);

  const [storyTitle, setStoryTitle] = useState('');
  const [storySynopsis, setStorySynopsis] = useState('');
  const [storyGenre, setStoryGenre] = useState('Campus Fiction');
  const [storyType, setStoryType] = useState<'interactive' | 'static'>('interactive');
  const [storyCoverUrl, setStoryCoverUrl] = useState('/src/assets/images/storymode_campus_night_1797010984447.jpg');
  const [storyUploading, setStoryUploading] = useState(false);
  const [draftScenes, setDraftScenes] = useState<DraftScene[]>([
    {
      id: 'scene_1',
      title: 'Chapter 1: Midnight at Kenneth Dike Library',
      narrative: '',
      imageUrl: '',
      isEnding: false,
      choices: [{ id: 'ch_1', label: 'Explore the upstairs archive', nextNodeId: 'scene_2' }],
    },
    {
      id: 'scene_2',
      title: 'Chapter 2: The Discovery',
      narrative: '',
      imageUrl: '',
      isEnding: true,
      choices: [],
    },
  ]);

  // ---------------- SPOTIFY-STYLE PODCASTS & CREATOR STUDIO ----------------
  const [podcasts, setPodcasts] = useState<PodcastView[]>([]);
  const [podcastSearch, setPodcastSearch] = useState('');
  const [selectedPodcastId, setSelectedPodcastId] = useState<string | null>(null);
  const [isCreatorApproved, setIsCreatorApproved] = useState(false);
  const [creatorRequest, setCreatorRequest] = useState<PodcastCreatorRequestView | null>(null);
  const [showRequestForm, setShowRequestForm] = useState(false);
  const [reqSampleTopic, setReqSampleTopic] = useState('');
  const [reqConcept, setReqConcept] = useState('');
  const [reqCategory, setReqCategory] = useState('Campus Culture');

  const [showStudioPanel, setShowStudioPanel] = useState(false);
  const [studioMode, setStudioMode] = useState<'new_show' | 'add_episode'>('new_show');
  const [podTitle, setPodTitle] = useState('');
  const [podDesc, setPodDesc] = useState('');
  const [podCat, setPodCat] = useState('Campus Culture');
  const [podCoverUrl, setPodCoverUrl] = useState('/src/assets/images/podcast_campus_studio_1797010985001.jpg');
  const [epTitle, setEpTitle] = useState('');
  const [epDesc, setEpDesc] = useState('');
  const [epAudioUrl, setEpAudioUrl] = useState('');
  const [epAudioName, setEpAudioName] = useState('');
  const [epDurationSec, setEpDurationSec] = useState(180);
  const [targetShowId, setTargetShowId] = useState('');
  const [podcastUploading, setPodcastUploading] = useState(false);

  // ---------------- CHALLENGES ----------------
  const [challenges, setChallenges] = useState<ChallengeView[]>([]);
  const [showCreateChallenge, setShowCreateChallenge] = useState(false);
  const [chlTitle, setChlTitle] = useState('');
  const [chlDesc, setChlDesc] = useState('');
  const [chlPrize, setChlPrize] = useState('₦100,000 Campus Grant');
  const [entryChallengeId, setEntryChallengeId] = useState<string | null>(null);
  const [entryTitle, setEntryTitle] = useState('');
  const [entrySummary, setEntrySummary] = useState('');
  const [entryUrl, setEntryUrl] = useState('');

  const loadStories = useCallback(async () => {
    try {
      const res = await api.getStories();
      setStories(res.stories);
      if (res.stories.length > 0 && !activeStoryId) {
        const first = res.stories[0];
        setActiveStoryId(first.id);
        setActiveNodeId(first.currentProgressNodeId ?? first.startNodeId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load StoryMode.');
    }
  }, [activeStoryId]);

  const loadPodcasts = useCallback(async () => {
    try {
      const res = await api.getPodcasts(podcastSearch.trim() || undefined);
      setPodcasts(res.podcasts);
      if (res.podcasts.length > 0 && !selectedPodcastId) {
        setSelectedPodcastId(res.podcasts[0].id);
      }
      if (currentUser) {
        const status = await api.getPodcastCreatorStatus();
        setIsCreatorApproved(status.approved);
        setCreatorRequest(status.latestRequest);
      } else {
        setIsCreatorApproved(false);
        setCreatorRequest(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load podcasts.');
    }
  }, [podcastSearch, selectedPodcastId, currentUser]);

  const loadChallenges = useCallback(async () => {
    try {
      const res = await api.getChallenges();
      setChallenges(res.challenges);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load challenges.');
    }
  }, []);

  useEffect(() => {
    if (section === 'storymode') void loadStories();
    if (section === 'podcasts') void loadPodcasts();
    if (section === 'challenges') void loadChallenges();
  }, [section, loadStories, loadPodcasts, loadChallenges]);

  useEffect(() => {
    if (!activeStoryId) return;
    api
      .getStoryComments(activeStoryId)
      .then((res) => setStoryComments(res.comments))
      .catch(() => {});
  }, [activeStoryId]);

  // ---------------- STORYMODE ACTIONS ----------------
  const activeStory = stories.find((s) => s.id === activeStoryId) ?? null;
  const activeNode =
    activeStory && activeNodeId ? activeStory.nodes[activeNodeId] ?? activeStory.nodes[activeStory.startNodeId] : null;

  const chooseStoryBranch = async (nextNodeId: string) => {
    if (!activeStory) return;
    setActiveNodeId(nextNodeId);
    if (currentUser) {
      await api.saveStoryProgress(activeStory.id, nextNodeId).catch(() => {});
    }
  };

  const handleUploadStoryImage = async (file: File, target: 'cover' | string) => {
    setStoryUploading(true);
    setError('');
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      if (target === 'cover') {
        setStoryCoverUrl(uploaded.url);
      } else {
        setDraftScenes((prev) => prev.map((sc) => (sc.id === target ? { ...sc, imageUrl: uploaded.url } : sc)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload story artwork.');
    } finally {
      setStoryUploading(false);
    }
  };

  const addDraftScene = () => {
    const nextIdx = draftScenes.length + 1;
    setDraftScenes((prev) => [
      ...prev,
      {
        id: `scene_${nextIdx}_${Date.now().toString(36).slice(-3)}`,
        title: `Chapter ${nextIdx}`,
        narrative: '',
        imageUrl: '',
        isEnding: storyType === 'static',
        choices: [],
      },
    ]);
  };

  const handlePublishStory = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (draftScenes.some((sc) => !sc.title.trim() || !sc.narrative.trim())) {
      setError('Every scene needs a title and narrative text before publishing.');
      return;
    }

    const chapters: StoryChapterView[] = draftScenes.map((sc, idx) => ({
      id: `chap_${idx + 1}`,
      order: idx + 1,
      title: sc.title.trim(),
      summary: sc.narrative.trim().slice(0, 120),
      entryNodeId: sc.id,
    }));

    const nodes: Record<string, StoryNodeView> = {};
    draftScenes.forEach((sc, idx) => {
      const nextScene = draftScenes[idx + 1];
      let choices = sc.choices.filter((c) => c.label.trim() && c.nextNodeId);
      let isEnding = sc.isEnding;

      if (storyType === 'static') {
        isEnding = idx === draftScenes.length - 1;
        choices = nextScene
          ? [{ id: `next_${idx}`, label: `Continue to ${nextScene.title}`, nextNodeId: nextScene.id }]
          : [];
      } else if (choices.length === 0 && !isEnding && nextScene) {
        choices = [{ id: `next_${idx}`, label: `Continue to ${nextScene.title}`, nextNodeId: nextScene.id }];
      }

      nodes[sc.id] = {
        id: sc.id,
        chapterId: `chap_${idx + 1}`,
        title: sc.title.trim(),
        narrative: sc.narrative.trim(),
        imageUrl: sc.imageUrl || null,
        isEnding,
        choices,
      };
    });

    try {
      const created = await api.publishStory({
        title: storyTitle,
        synopsis: storySynopsis,
        genre: storyGenre,
        storyType,
        coverUrl: storyCoverUrl,
        startNodeId: draftScenes[0].id,
        chapters,
        nodes,
      });
      setShowPublishStory(false);
      setStoryTitle('');
      setStorySynopsis('');
      setActiveStoryId(created.id);
      setActiveNodeId(draftScenes[0].id);
      setNotice('Story published to StoryMode Studio.');
      void loadStories();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish story.');
    }
  };

  // ---------------- PODCAST ACTIONS ----------------
  const handleUploadPodcastMedia = async (file: File, kind: 'cover' | 'audio') => {
    setPodcastUploading(true);
    setError('');
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      if (kind === 'cover') {
        setPodCoverUrl(uploaded.url);
      } else {
        setEpAudioUrl(uploaded.url);
        setEpAudioName(file.name);
        // Detect real audio duration client-side when browser decodes metadata
        const tempAudio = new Audio(uploaded.url);
        tempAudio.onloadedmetadata = () => {
          if (Number.isFinite(tempAudio.duration) && tempAudio.duration > 0) {
            setEpDurationSec(Math.round(tempAudio.duration));
          }
        };
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload podcast media.');
    } finally {
      setPodcastUploading(false);
    }
  };

  const handleRequestCreatorAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api.requestPodcastCreatorAccess({
        showConcept: reqConcept,
        sampleTopic: reqSampleTopic,
        category: reqCategory,
      });
      setCreatorRequest(res.request);
      setShowRequestForm(false);
      setReqConcept('');
      setReqSampleTopic('');
      setNotice('Podcast creator request submitted for campus admin approval.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit podcast creator request.');
    }
  };

  const handlePublishPodcast = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (studioMode === 'new_show') {
        await api.publishPodcast({
          title: podTitle,
          description: podDesc,
          category: podCat,
          coverUrl: podCoverUrl,
          episodeTitle: epTitle,
          episodeDescription: epDesc || podDesc,
          audioUrl: epAudioUrl || undefined,
          durationSeconds: epDurationSec,
        });
        setNotice('Podcast show launched with Episode 1.');
      } else {
        const showId = targetShowId || ownedPodcasts[0]?.id;
        if (!showId) {
          setError('Select one of your podcast shows first.');
          return;
        }
        await api.addPodcastEpisode(showId, {
          title: epTitle,
          description: epDesc,
          audioUrl: epAudioUrl || undefined,
          durationSeconds: epDurationSec,
        });
        setNotice('New episode uploaded to your podcast show.');
      }
      setShowStudioPanel(false);
      setPodTitle('');
      setPodDesc('');
      setEpTitle('');
      setEpDesc('');
      setEpAudioUrl('');
      setEpAudioName('');
      void loadPodcasts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish podcast.');
    }
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createChallenge({
        title: chlTitle,
        description: chlDesc,
        category: 'Campus Innovation',
        prizeLabel: chlPrize,
        deadlineAt: new Date(Date.now() + 14 * 86400_000).toISOString(),
      });
      setShowCreateChallenge(false);
      setChlTitle('');
      setChlDesc('');
      void loadChallenges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create challenge.');
    }
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entryChallengeId) return;
    setError('');
    try {
      await api.submitChallengeEntry(entryChallengeId, {
        title: entryTitle,
        summary: entrySummary,
        linkUrl: entryUrl,
      });
      setEntryChallengeId(null);
      setEntryTitle('');
      setEntrySummary('');
      setEntryUrl('');
      void loadChallenges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    }
  };

  const selectedPodcast = podcasts.find((p) => p.id === selectedPodcastId) ?? podcasts[0] ?? null;
  const ownedPodcasts = currentUser
    ? podcasts.filter(
        (p) => p.creator.id === currentUser.id || ['university_admin', 'super_admin'].includes(currentUser.role),
      )
    : [];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-neutral-950">Campus Media &amp; Challenges</h1>
          <p className="text-xs text-neutral-500 mt-1">
            StoryMode Studio, Spotify-style student podcasts, and live campus hackathons.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSection('storymode')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              section === 'storymode' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5" />
            <span>StoryMode</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('podcasts')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              section === 'podcasts' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            <Headphones className="w-3.5 h-3.5" />
            <span>Podcasts</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('challenges')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              section === 'challenges' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Challenges</span>
          </button>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>
      )}

      {/* ---------------- STORYMODE STUDIO ---------------- */}
      {section === 'storymode' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {stories.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveStoryId(s.id);
                    setActiveNodeId(s.currentProgressNodeId ?? s.startNodeId);
                  }}
                  className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-xl border whitespace-nowrap ${
                    activeStoryId === s.id
                      ? 'bg-neutral-950 text-white border-neutral-950'
                      : 'bg-white text-neutral-700 border-neutral-200'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setShowPublishStory((s) => !s);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Story Studio</span>
            </button>
          </div>

          {showPublishStory && (
            <form onSubmit={handlePublishStory} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-3">
                <div>
                  <h2 className="font-display text-base font-bold text-neutral-950">StoryMode Creator Studio</h2>
                  <p className="text-xs text-neutral-500">
                    Build interactive choice-driven adventures or illustrated multi-chapter stories with scene artwork.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setStoryType('interactive')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                      storyType === 'interactive' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    Interactive Choices
                  </button>
                  <button
                    type="button"
                    onClick={() => setStoryType('static')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                      storyType === 'static' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                    }`}
                  >
                    Static Illustrated
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={storyTitle}
                  onChange={(e) => setStoryTitle(e.target.value)}
                  placeholder="Story Title"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={storyGenre}
                  onChange={(e) => setStoryGenre(e.target.value)}
                  placeholder="Genre (e.g. Campus Mystery)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <label className="min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium border border-neutral-300 rounded-xl cursor-pointer hover:bg-neutral-50">
                  <ImagePlus className="w-4 h-4 text-emerald-800" />
                  <span>{storyUploading ? 'Uploading...' : 'Upload Cover Image'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadStoryImage(f, 'cover');
                    }}
                  />
                </label>
              </div>

              <input
                type="text"
                required
                value={storySynopsis}
                onChange={(e) => setStorySynopsis(e.target.value)}
                placeholder="One-line story synopsis..."
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />

              <div className="space-y-3">
                {draftScenes.map((scene, sIdx) => (
                  <div key={scene.id} className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-neutral-800">
                        Scene {sIdx + 1} {sIdx === 0 ? '(Opening)' : ''}
                      </span>
                      <div className="flex items-center gap-2">
                        <label className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-neutral-300 rounded-lg text-[11px] font-medium cursor-pointer hover:bg-neutral-50">
                          <ImagePlus className="w-3.5 h-3.5 text-emerald-800" />
                          <span>{scene.imageUrl ? 'Replace Scene Image' : 'Add Scene Image'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleUploadStoryImage(f, scene.id);
                            }}
                          />
                        </label>
                        {draftScenes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setDraftScenes((prev) => prev.filter((x) => x.id !== scene.id))}
                            className="p-1.5 text-neutral-500 hover:text-red-700"
                            aria-label="Remove scene"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {scene.imageUrl && (
                      <img
                        src={scene.imageUrl}
                        alt={scene.title}
                        className="w-full max-h-44 object-cover rounded-lg border border-neutral-200"
                      />
                    )}

                    <input
                      type="text"
                      required
                      value={scene.title}
                      onChange={(e) =>
                        setDraftScenes((prev) =>
                          prev.map((x) => (x.id === scene.id ? { ...x, title: e.target.value } : x)),
                        )
                      }
                      placeholder="Scene / Chapter Title"
                      className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                    />
                    <textarea
                      rows={3}
                      required
                      value={scene.narrative}
                      onChange={(e) =>
                        setDraftScenes((prev) =>
                          prev.map((x) => (x.id === scene.id ? { ...x, narrative: e.target.value } : x)),
                        )
                      }
                      placeholder="Write the scene narrative..."
                      className="w-full p-2.5 text-xs bg-white border border-neutral-300 rounded-xl"
                    />

                    {storyType === 'interactive' && (
                      <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between">
                          <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700">
                            <input
                              type="checkbox"
                              checked={scene.isEnding}
                              onChange={(e) =>
                                setDraftScenes((prev) =>
                                  prev.map((x) => (x.id === scene.id ? { ...x, isEnding: e.target.checked } : x)),
                                )
                              }
                            />
                            <span>Mark as Story Ending</span>
                          </label>
                          {!scene.isEnding && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftScenes((prev) =>
                                  prev.map((x) =>
                                    x.id === scene.id
                                      ? {
                                          ...x,
                                          choices: [
                                            ...x.choices,
                                            {
                                              id: `opt_${Date.now().toString(36).slice(-4)}`,
                                              label: '',
                                              nextNodeId: draftScenes[0]?.id ?? scene.id,
                                            },
                                          ],
                                        }
                                      : x,
                                  ),
                                )
                              }
                              className="text-xs font-semibold text-emerald-800 hover:underline"
                            >
                              + Add Choice Branch
                            </button>
                          )}
                        </div>

                        {!scene.isEnding &&
                          scene.choices.map((ch) => (
                            <div key={ch.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <input
                                type="text"
                                value={ch.label}
                                onChange={(e) =>
                                  setDraftScenes((prev) =>
                                    prev.map((x) =>
                                      x.id === scene.id
                                        ? {
                                            ...x,
                                            choices: x.choices.map((c) =>
                                              c.id === ch.id ? { ...c, label: e.target.value } : c,
                                            ),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                placeholder="Choice button label..."
                                className="sm:col-span-7 px-3 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                              />
                              <select
                                value={ch.nextNodeId}
                                onChange={(e) =>
                                  setDraftScenes((prev) =>
                                    prev.map((x) =>
                                      x.id === scene.id
                                        ? {
                                            ...x,
                                            choices: x.choices.map((c) =>
                                              c.id === ch.id ? { ...c, nextNodeId: e.target.value } : c,
                                            ),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                                className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                              >
                                {draftScenes.map((target, idx) => (
                                  <option key={target.id} value={target.id}>
                                    Go to Scene {idx + 1}: {target.title.slice(0, 22)}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftScenes((prev) =>
                                    prev.map((x) =>
                                      x.id === scene.id
                                        ? { ...x, choices: x.choices.filter((c) => c.id !== ch.id) }
                                        : x,
                                    ),
                                  )
                                }
                                className="sm:col-span-1 text-neutral-400 hover:text-red-700 justify-self-end"
                                aria-label="Delete choice"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                ))}

                <button
                  type="button"
                  onClick={addDraftScene}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 border border-neutral-300 bg-white hover:bg-neutral-50 rounded-xl text-xs font-semibold text-neutral-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Scene / Chapter</span>
                </button>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setShowPublishStory(false)}
                  className="px-3 py-1.5 text-xs text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={storyUploading}
                  className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                >
                  Publish to StoryMode
                </button>
              </div>
            </form>
          )}

          {activeStory && activeNode && (
            <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-neutral-200">
                <ResilientImage
                  src={activeStory.coverUrl}
                  alt={activeStory.title}
                  className="w-full h-56 lg:h-full object-cover"
                />
              </div>
              <div className="lg:col-span-8 p-5 sm:p-6 flex flex-col justify-between space-y-5">
                <div>
                  <p className="text-xs text-emerald-800 font-semibold">
                    {activeStory.storyType === 'static' ? 'Illustrated Story' : 'Interactive Story'} · {activeStory.genre}{' '}
                    · By {activeStory.author.displayName}
                  </p>
                  <h2 className="font-display text-xl font-bold text-neutral-950 mt-1">{activeStory.title}</h2>
                  <p className="text-xs text-neutral-500 mt-1">{activeStory.synopsis}</p>

                  {activeStory.chapters.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto mt-3 pb-1">
                      {activeStory.chapters.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => void chooseStoryBranch(ch.entryNodeId)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border whitespace-nowrap ${
                            activeNode.chapterId === ch.id
                              ? 'bg-neutral-950 text-white border-neutral-950'
                              : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100'
                          }`}
                        >
                          {ch.title}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mt-4 pt-4 border-t border-neutral-100 space-y-3">
                    {activeNode.imageUrl && (
                      <ResilientImage
                        src={activeNode.imageUrl}
                        alt={activeNode.title}
                        className="w-full max-h-64 object-cover rounded-xl border border-neutral-200"
                      />
                    )}
                    <h3 className="font-display text-base font-bold text-neutral-900">{activeNode.title}</h3>
                    <p className="text-sm text-neutral-800 leading-relaxed whitespace-pre-wrap">{activeNode.narrative}</p>

                    {activeNode.isEnding || activeNode.choices.length === 0 ? (
                      <div className="mt-5 p-4 rounded-xl bg-neutral-50 border border-neutral-200 flex items-center justify-between gap-3">
                        <span className="text-xs font-semibold text-neutral-900">
                          {activeStory.storyType === 'static'
                            ? 'Story complete. Want to read from Chapter 1 again?'
                            : 'Ending reached. Want to explore another branch?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void chooseStoryBranch(activeStory.startNodeId)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-950 text-white text-xs font-semibold rounded-lg"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restart Story</span>
                        </button>
                      </div>
                    ) : (
                      <div className="mt-5 space-y-2.5">
                        <p className="text-xs font-semibold text-neutral-600">
                          {activeStory.storyType === 'static' ? 'Next chapter:' : 'Make your choice:'}
                        </p>
                        {activeNode.choices.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => void chooseStoryBranch(ch.nextNodeId)}
                            className="w-full min-h-[44px] text-left px-4 py-3 border border-neutral-300 hover:border-emerald-800 hover:bg-emerald-50/40 rounded-xl text-xs font-semibold text-neutral-900 transition-colors"
                          >
                            {ch.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-neutral-100 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        await api.likeStory(activeStory.id);
                        void loadStories();
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg ${
                        activeStory.userLiked ? 'bg-emerald-50 text-emerald-800 font-semibold' : 'text-neutral-600 hover:bg-neutral-100'
                      }`}
                    >
                      <Heart className="w-4 h-4" />
                      <span className="tabular-nums">{activeStory.likeCount} likes</span>
                    </button>
                    <span className="text-neutral-500 tabular-nums">{storyComments.length} reader comments</span>
                  </div>

                  {storyComments.slice(0, 3).map((c) => (
                    <p key={c.id} className="text-xs text-neutral-700 bg-neutral-50 px-3 py-2 rounded-lg">
                      <strong>{c.author.displayName}:</strong> {c.content}
                    </p>
                  ))}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={storyCommentDraft}
                      onChange={(e) => setStoryCommentDraft(e.target.value)}
                      placeholder="Share your thoughts on this chapter..."
                      className="flex-1 min-h-[38px] px-3 text-xs border border-neutral-300 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        if (!storyCommentDraft.trim()) return;
                        await api.addStoryComment(activeStory.id, storyCommentDraft);
                        setStoryCommentDraft('');
                        const updated = await api.getStoryComments(activeStory.id);
                        setStoryComments(updated.comments);
                      }}
                      className="min-h-[38px] px-3.5 bg-neutral-900 text-white text-xs font-semibold rounded-xl"
                    >
                      Comment
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------------- SPOTIFY-STYLE PODCASTS & CREATOR STUDIO ---------------- */}
      {section === 'podcasts' && (
        <div className="space-y-5">
          {/* Spotify-inspired dark featured stage + creator gate */}
          <div className="bg-neutral-950 text-white rounded-2xl overflow-hidden border border-neutral-800">
            <div className="p-5 sm:p-6 bg-gradient-to-br from-emerald-950/90 via-neutral-950 to-neutral-950 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
              <div className="flex items-start sm:items-center gap-4 min-w-0">
                <ResilientImage
                  src={selectedPodcast?.coverUrl || '/src/assets/images/podcast_campus_studio_1797010985001.jpg'}
                  alt={selectedPodcast?.title || 'Campus Podcasts'}
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl object-cover shadow-lg border border-neutral-700 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                    {selectedPodcast ? `${selectedPodcast.category} · Campus Podcast` : 'UniLink Audio'}
                  </p>
                  <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white mt-1 truncate">
                    {selectedPodcast?.title || 'Student Podcasts & Audio Lectures'}
                  </h2>
                  <p className="text-xs text-neutral-300 mt-1 line-clamp-2 max-w-2xl">
                    {selectedPodcast
                      ? `${selectedPodcast.creator.displayName} · ${selectedPodcast.description}`
                      : 'Listen seamlessly across campus while browsing feeds, rooms, and study resources.'}
                  </p>
                  {selectedPodcast && selectedPodcast.episodes[0] && (
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onPlayPodcastEpisode?.(selectedPodcast, selectedPodcast.episodes[0])}
                        className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-bold transition-colors"
                      >
                        {activePodcastTrack?.episode.id === selectedPodcast.episodes[0].id && isPodcastPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current" />
                        )}
                        <span>
                          {activePodcastTrack?.episode.id === selectedPodcast.episodes[0].id && isPodcastPlaying
                            ? 'Pause Show'
                            : 'Play Latest'}
                        </span>
                      </button>
                      <span className="text-[11px] text-neutral-400 tabular-nums">
                        {selectedPodcast.episodes.length} episode{selectedPodcast.episodes.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!currentUser ? (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-white text-neutral-950 text-xs font-semibold rounded-xl"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Sign in to Host</span>
                  </button>
                ) : isCreatorApproved ? (
                  <button
                    type="button"
                    onClick={() => setShowStudioPanel((s) => !s)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-neutral-950 text-xs font-bold rounded-xl"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>{showStudioPanel ? 'Close Creator Studio' : 'Podcast Creator Studio'}</span>
                  </button>
                ) : creatorRequest?.status === 'pending' ? (
                  <div className="px-3.5 py-2 rounded-xl bg-neutral-900 border border-neutral-700 text-xs text-amber-300 flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Creator Request Pending Admin Review</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowRequestForm((s) => !s)}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-neutral-200 text-neutral-950 text-xs font-semibold rounded-xl"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Request Creator Access</span>
                  </button>
                )}
              </div>
            </div>

            {/* Search bar */}
            <div className="px-5 py-3 bg-neutral-900/90 border-t border-neutral-800 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] max-w-md">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={podcastSearch}
                  onChange={(e) => setPodcastSearch(e.target.value)}
                  placeholder="Search campus podcasts, topics, or hosts..."
                  className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-neutral-950 text-white placeholder-neutral-500 border border-neutral-700 rounded-xl"
                />
              </div>
              {isCreatorApproved && (
                <span className="text-[11px] text-emerald-400 font-medium inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Verified Campus Podcast Creator
                </span>
              )}
            </div>
          </div>

          {/* Creator Request Form (Student -> Admin Approval) */}
          {showRequestForm && !isCreatorApproved && (
            <form
              onSubmit={handleRequestCreatorAccess}
              className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3"
            >
              <h3 className="font-display text-sm font-bold text-neutral-950">
                Apply for Podcast Creator &amp; Audio Hosting Access
              </h3>
              <p className="text-xs text-neutral-500">
                Campus administrators review podcast pitches to keep audio channels helpful and safe. Once approved, you
                can launch shows and upload MP3/M4A/WAV episodes.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={reqSampleTopic}
                  onChange={(e) => setReqSampleTopic(e.target.value)}
                  placeholder="Proposed Show / First Episode Topic"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={reqCategory}
                  onChange={(e) => setReqCategory(e.target.value)}
                  placeholder="Category (e.g. Tech, Campus Culture, Study Prep)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
              </div>
              <textarea
                rows={3}
                required
                minLength={10}
                value={reqConcept}
                onChange={(e) => setReqConcept(e.target.value)}
                placeholder="Describe your podcast format, target audience, and weekly schedule..."
                className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRequestForm(false)}
                  className="px-3 py-1.5 text-xs text-neutral-600"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                  Submit for Admin Approval
                </button>
              </div>
            </form>
          )}

          {/* Approved Creator Studio Dashboard */}
          {showStudioPanel && isCreatorApproved && (
            <form onSubmit={handlePublishPodcast} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-neutral-950">Podcast Creator Hosting Dashboard</h3>
                  <p className="text-xs text-neutral-500">
                    Host podcast audio files (MP3, M4A, WAV, OGG up to 25MB) and manage episodes.
                  </p>
                </div>
                {ownedPodcasts.length > 0 && (
                  <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setStudioMode('new_show')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                        studioMode === 'new_show' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      New Show
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStudioMode('add_episode');
                        if (!targetShowId && ownedPodcasts[0]) setTargetShowId(ownedPodcasts[0].id);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                        studioMode === 'add_episode' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                      }`}
                    >
                      Add Episode
                    </button>
                  </div>
                )}
              </div>

              {studioMode === 'new_show' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      value={podTitle}
                      onChange={(e) => setPodTitle(e.target.value)}
                      placeholder="Podcast Show Title"
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      value={podCat}
                      onChange={(e) => setPodCat(e.target.value)}
                      placeholder="Category"
                      className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                    />
                    <label className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-neutral-300 rounded-xl cursor-pointer hover:bg-neutral-50">
                      <ImagePlus className="w-4 h-4 text-emerald-800" />
                      <span>Upload Cover Art</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadPodcastMedia(f, 'cover');
                        }}
                      />
                    </label>
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={podDesc}
                    onChange={(e) => setPodDesc(e.target.value)}
                    placeholder="Show description..."
                    className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
                  />
                </div>
              ) : (
                <select
                  value={targetShowId || ownedPodcasts[0]?.id || ''}
                  onChange={(e) => setTargetShowId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl bg-white"
                >
                  {ownedPodcasts.map((show) => (
                    <option key={show.id} value={show.id}>
                      {show.title} ({show.episodes.length} episodes)
                    </option>
                  ))}
                </select>
              )}

              <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
                <p className="text-xs font-bold text-neutral-900">Episode Audio &amp; Metadata</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={epTitle}
                    onChange={(e) => setEpTitle(e.target.value)}
                    placeholder="Episode Title"
                    className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                  />
                  <label className="min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold bg-white border border-neutral-300 rounded-xl cursor-pointer hover:border-emerald-800">
                    <Upload className="w-4 h-4 text-emerald-800" />
                    <span className="truncate">
                      {podcastUploading
                        ? 'Uploading Audio...'
                        : epAudioName
                        ? `Uploaded: ${epAudioName}`
                        : 'Upload Episode Audio (MP3/M4A/WAV)'}
                    </span>
                    <input
                      type="file"
                      accept="audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadPodcastMedia(f, 'audio');
                      }}
                    />
                  </label>
                </div>
                <textarea
                  rows={2}
                  value={epDesc}
                  onChange={(e) => setEpDesc(e.target.value)}
                  placeholder="Episode show notes..."
                  className="w-full p-2.5 text-xs bg-white border border-neutral-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowStudioPanel(false)}
                  className="px-3 py-1.5 text-xs text-neutral-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={podcastUploading}
                  className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl disabled:opacity-50"
                >
                  {studioMode === 'new_show' ? 'Publish Show & Episode 1' : 'Upload Episode'}
                </button>
              </div>
            </form>
          )}

          {/* Spotify-style Show & Tracklist Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Shows Shelf */}
            <div className="lg:col-span-5 space-y-3">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-neutral-500">
                Campus Shows ({podcasts.length})
              </h3>
              <div className="space-y-2.5">
                {podcasts.map((pod) => {
                  const selected = selectedPodcast?.id === pod.id;
                  return (
                    <button
                      key={pod.id}
                      type="button"
                      onClick={() => setSelectedPodcastId(pod.id)}
                      className={`w-full text-left p-3.5 rounded-2xl border flex items-center gap-3.5 transition-colors ${
                        selected
                          ? 'bg-neutral-950 text-white border-neutral-950'
                          : 'bg-white text-neutral-900 border-neutral-200 hover:border-neutral-300'
                      }`}
                    >
                      <ResilientImage
                        src={pod.coverUrl}
                        alt={pod.title}
                        className="w-16 h-16 rounded-xl object-cover shrink-0 border border-neutral-700/30"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`text-[11px] font-semibold ${selected ? 'text-emerald-400' : 'text-emerald-800'}`}>
                          {pod.category} · {pod.episodes.length} ep
                        </p>
                        <h4 className="font-display text-sm font-bold truncate mt-0.5">{pod.title}</h4>
                        <p className={`text-xs truncate mt-0.5 ${selected ? 'text-neutral-400' : 'text-neutral-500'}`}>
                          {pod.creator.displayName}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Show Tracklist (Spotify-inspired queue) */}
            <div className="lg:col-span-7">
              {selectedPodcast ? (
                <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-neutral-950">{selectedPodcast.title}</h3>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        Hosted by {selectedPodcast.creator.displayName} · Persistent playback runs in bottom player
                      </p>
                    </div>
                    <Music className="w-4 h-4 text-emerald-800" />
                  </div>

                  <div className="divide-y divide-neutral-100">
                    {selectedPodcast.episodes.map((ep, idx) => {
                      const isCurrent = activePodcastTrack?.episode.id === ep.id;
                      const progress = isCurrent ? podcastCurrentTime : ep.progressSeconds;
                      const pct = Math.min(100, Math.round((progress / Math.max(1, ep.durationSeconds)) * 100));
                      return (
                        <div
                          key={ep.id}
                          className={`py-3.5 px-2 rounded-xl transition-colors ${
                            isCurrent ? 'bg-emerald-50/60' : 'hover:bg-neutral-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="font-mono text-xs text-neutral-400 w-5 text-right shrink-0 tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <div className="min-w-0">
                                <p
                                  className={`text-xs font-bold truncate ${
                                    isCurrent ? 'text-emerald-900' : 'text-neutral-950'
                                  }`}
                                >
                                  {ep.title}
                                </p>
                                <p className="text-[11px] text-neutral-500 truncate mt-0.5">{ep.description}</p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="hidden sm:inline text-[11px] text-neutral-400 tabular-nums">
                                {formatDuration(ep.durationSeconds)}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!currentUser) {
                                    onRequireAuth();
                                    return;
                                  }
                                  await api.likeEpisode(ep.id);
                                  void loadPodcasts();
                                }}
                                className={`min-h-[36px] inline-flex items-center gap-1 px-2 rounded-lg text-xs ${
                                  ep.userLiked
                                    ? 'text-emerald-800 bg-emerald-50'
                                    : 'text-neutral-500 hover:bg-neutral-100'
                                }`}
                              >
                                <Heart className="w-3.5 h-3.5" />
                                <span className="tabular-nums">{ep.likeCount}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onPlayPodcastEpisode?.(selectedPodcast, ep)}
                                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-neutral-950 text-white hover:bg-emerald-800 transition-colors"
                                aria-label={isCurrent && isPodcastPlaying ? 'Pause episode' : 'Play episode'}
                              >
                                {isCurrent && isPodcastPlaying ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4 ml-0.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="mt-2 pl-8 flex items-center gap-2 text-[11px] text-neutral-400 tabular-nums">
                            <div className="flex-1 h-1 bg-neutral-200 rounded-full overflow-hidden">
                              <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            <span>
                              {formatDuration(progress)} / {formatDuration(ep.durationSeconds)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center text-xs text-neutral-500">
                  No podcasts matched your filter.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- CAMPUS CHALLENGES ---------------- */}
      {section === 'challenges' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setShowCreateChallenge((s) => !s);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Challenge</span>
            </button>
          </div>

          {showCreateChallenge && (
            <form onSubmit={handleCreateChallenge} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-neutral-950">Launch Campus Challenge</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={chlTitle}
                  onChange={(e) => setChlTitle(e.target.value)}
                  placeholder="Challenge Title"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={chlPrize}
                  onChange={(e) => setChlPrize(e.target.value)}
                  placeholder="Prize / Recognition"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
              </div>
              <textarea
                rows={3}
                required
                minLength={10}
                value={chlDesc}
                onChange={(e) => setChlDesc(e.target.value)}
                placeholder="Challenge rules, judging criteria, and submission format..."
                className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateChallenge(false)}
                  className="px-3 py-1.5 text-xs text-neutral-600"
                >
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                  Launch Challenge
                </button>
              </div>
            </form>
          )}

          {challenges.map((chl) => (
            <div key={chl.id} className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
              <ResilientImage
                src={chl.bannerUrl}
                alt={chl.title}
                className="w-full h-44 object-cover border-b border-neutral-200"
              />
              <div className="p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-emerald-800 font-semibold">
                      {chl.category} · {chl.prizeLabel} · {chl.status.toUpperCase()}
                    </p>
                    <h2 className="font-display text-lg font-bold text-neutral-950 mt-1">{chl.title}</h2>
                    <p className="text-xs text-neutral-600 mt-1.5 max-w-2xl">{chl.description}</p>
                    <p className="text-[11px] text-neutral-400 mt-1 tabular-nums">
                      Deadline: {new Date(chl.deadlineAt).toLocaleDateString()}
                    </p>
                  </div>
                  {chl.status === 'open' && !chl.userHasSubmitted && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        setEntryChallengeId(entryChallengeId === chl.id ? null : chl.id);
                      }}
                      className="min-h-[40px] px-4 py-2 bg-neutral-950 text-white text-xs font-semibold rounded-xl shrink-0"
                    >
                      Submit Entry
                    </button>
                  )}
                </div>

                {entryChallengeId === chl.id && (
                  <form onSubmit={handleSubmitEntry} className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
                    <h4 className="font-display text-xs font-bold text-neutral-900">Your Competition Submission</h4>
                    <input
                      type="text"
                      required
                      value={entryTitle}
                      onChange={(e) => setEntryTitle(e.target.value)}
                      placeholder="Project / Entry Title"
                      className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                    />
                    <input
                      type="url"
                      value={entryUrl}
                      onChange={(e) => setEntryUrl(e.target.value)}
                      placeholder="https:// demo or repository link"
                      className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                    />
                    <textarea
                      rows={2}
                      required
                      minLength={10}
                      value={entrySummary}
                      onChange={(e) => setEntrySummary(e.target.value)}
                      placeholder="Describe what you built..."
                      className="w-full p-2.5 text-xs bg-white border border-neutral-300 rounded-xl"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEntryChallengeId(null)}
                        className="px-3 py-1.5 text-xs text-neutral-600"
                      >
                        Cancel
                      </button>
                      <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                        Submit Entry
                      </button>
                    </div>
                  </form>
                )}

                <div className="pt-3 border-t border-neutral-100 space-y-2">
                  <h3 className="font-display text-xs font-bold text-neutral-900">
                    Live Leaderboard ({chl.submissions.length} entries)
                  </h3>
                  {chl.submissions.length === 0 ? (
                    <p className="text-xs text-neutral-500">No entries submitted yet. Be the first builder!</p>
                  ) : (
                    <div className="divide-y divide-neutral-100">
                      {chl.submissions.map((sub, idx) => (
                        <div key={sub.id} className="py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-neutral-950">
                              <span className="font-mono text-emerald-800 mr-2">#{idx + 1}</span>
                              {sub.title}
                            </p>
                            <p className="text-xs text-neutral-600 mt-0.5">{sub.summary}</p>
                            <p className="text-[11px] text-neutral-400 mt-0.5">
                              By {sub.author.displayName} · {sub.author.universityShortName}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {sub.linkUrl && (
                              <a
                                href={sub.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center border border-neutral-200 rounded-lg text-neutral-600 hover:bg-neutral-50"
                                aria-label="View entry link"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                if (!currentUser) {
                                  onRequireAuth();
                                  return;
                                }
                                try {
                                  await api.voteChallengeEntry(chl.id, sub.id);
                                  void loadChallenges();
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Unable to vote.');
                                }
                              }}
                              className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                                sub.userVoted
                                  ? 'bg-emerald-800 text-white border-emerald-800'
                                  : 'bg-white text-neutral-800 border-neutral-200 hover:bg-neutral-50'
                              }`}
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span className="tabular-nums">{sub.voteCount}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
