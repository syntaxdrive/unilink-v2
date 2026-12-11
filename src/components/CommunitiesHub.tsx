import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Bookmark,
  BookOpen,
  Briefcase,
  Calendar,
  Download,
  ExternalLink,
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  Pin,
  Plus,
  Search,
  Sparkles,
  Star,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {
  AcademicResourceView,
  AuthenticatedSessionUser,
  CampusEventView,
  CommunityCategory,
  CommunityView,
  Department,
  Faculty,
  OpportunityView,
  University,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { Avatar, ResilientImage } from './Avatar.tsx';
import { StudyRoomsView } from './StudyRoomsView.tsx';

type CommunitiesSection = 'communities' | 'studyrooms' | 'library' | 'careers' | 'events';

interface CommunitiesHubProps {
  currentUser: AuthenticatedSessionUser | null;
  universities: University[];
  faculties: Faculty[];
  departments: Department[];
  initialSection?: CommunitiesSection;
  initialStudyRoomId?: string | null;
  onClearInitialStudyRoom?: () => void;
  onNavigateFeed?: () => void;
  onRequireAuth: () => void;
}

const CATEGORY_LABELS: Record<CommunityCategory, string> = {
  departmental: 'Departmental Association',
  faculty: 'Faculty Hub',
  club: 'Campus Club',
  study_group: 'Study Group',
};

export const CommunitiesHub: React.FC<CommunitiesHubProps> = ({
  currentUser,
  universities,
  faculties: _faculties,
  departments,
  initialSection = 'communities',
  initialStudyRoomId = null,
  onClearInitialStudyRoom,
  onNavigateFeed,
  onRequireAuth,
}) => {
  const [section, setSection] = useState<CommunitiesSection>(initialSection);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // Communities & Associations state
  const [communities, setCommunities] = useState<CommunityView[]>([]);
  const [commQuery, setCommQuery] = useState('');
  const [commCategory, setCommCategory] = useState('');
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [showCreateComm, setShowCreateComm] = useState(false);
  const [commName, setCommName] = useState('');
  const [commCatNew, setCommCatNew] = useState<CommunityCategory>('departmental');
  const [commDeptId, setCommDeptId] = useState('');
  const [commDesc, setCommDesc] = useState('');
  const [commCoverUrl, setCommCoverUrl] = useState('');
  const [commUploadingCover, setCommUploadingCover] = useState(false);
  const [commPostText, setCommPostText] = useState('');
  const [commPostAttachment, setCommPostAttachment] = useState<{ url: string; name: string } | null>(null);
  const [commPostPin, setCommPostPin] = useState(false);
  const [commUploadingPostFile, setCommUploadingPostFile] = useState(false);
  const [commSubmitting, setCommSubmitting] = useState(false);

  // Academic Library state
  const [resources, setResources] = useState<AcademicResourceView[]>([]);
  const [libQuery, setLibQuery] = useState('');
  const [libType, setLibType] = useState('');
  const [libDept, setLibDept] = useState('');
  const [showUploadLib, setShowUploadLib] = useState(false);
  const [resTitle, setResTitle] = useState('');
  const [resCourseCode, setResCourseCode] = useState('');
  const [resCourseTitle, setResCourseTitle] = useState('');
  const [resType, setResType] = useState('past_question');
  const [resLevel, setResLevel] = useState(300);
  const [resDesc, setResDesc] = useState('');
  const [resFileMeta, setResFileMeta] = useState<{
    fileUrl: string;
    fileName: string;
    mimeType: string;
    fileSizeKb: number;
  } | null>(null);
  const [resUploadingFile, setResUploadingFile] = useState(false);

  // Modular AI Study Assistant state
  const [showAiPanel, setShowAiPanel] = useState(false);
  const [aiMode, setAiMode] = useState('explain');
  const [aiCourse, setAiCourse] = useState('CSC 301');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiLoading, setAiLoading] = useState(false);

  // Opportunities state
  const [opportunities, setOpportunities] = useState<OpportunityView[]>([]);
  const [oppType, setOppType] = useState('');
  const [showAddOpp, setShowAddOpp] = useState(false);
  const [oppTitle, setOppTitle] = useState('');
  const [oppOrg, setOppOrg] = useState('');
  const [oppTypeNew, setOppTypeNew] = useState('internship');
  const [oppLoc, setOppLoc] = useState('Lagos / Remote');
  const [oppUrl, setOppUrl] = useState('');
  const [oppDesc, setOppDesc] = useState('');

  // Events state
  const [events, setEvents] = useState<CampusEventView[]>([]);
  const [evtCat, setEvtCat] = useState('');
  const [showAddEvt, setShowAddEvt] = useState(false);
  const [evtTitle, setEvtTitle] = useState('');
  const [evtCatNew, setEvtCatNew] = useState<'event' | 'news' | 'announcement'>('event');
  const [evtOrg, setEvtOrg] = useState('');
  const [evtLoc, setEvtLoc] = useState('');
  const [evtDate, setEvtDate] = useState('');
  const [evtDesc, setEvtDesc] = useState('');

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadCommunities = useCallback(async () => {
    try {
      const res = await api.getCommunities({
        category: commCategory || undefined,
        q: commQuery || undefined,
      });
      setCommunities(res.communities);
      if (res.communities.length > 0 && (!selectedCommunityId || !res.communities.some((c) => c.id === selectedCommunityId))) {
        setSelectedCommunityId(res.communities[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load communities.');
    }
  }, [commCategory, commQuery, selectedCommunityId]);

  const loadLibrary = useCallback(async () => {
    try {
      const res = await api.getLibrary({
        q: libQuery || undefined,
        type: libType || undefined,
        departmentId: libDept || undefined,
      });
      setResources(res.resources);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load library.');
    }
  }, [libQuery, libType, libDept]);

  const loadOpportunities = useCallback(async () => {
    try {
      const res = await api.getOpportunities({ type: oppType || undefined });
      setOpportunities(res.opportunities);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load opportunities.');
    }
  }, [oppType]);

  const loadEvents = useCallback(async () => {
    try {
      const res = await api.getEvents({ category: evtCat || undefined });
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load campus events.');
    }
  }, [evtCat]);

  useEffect(() => {
    if (section === 'communities') void loadCommunities();
    if (section === 'library') void loadLibrary();
    if (section === 'careers') void loadOpportunities();
    if (section === 'events') void loadEvents();
  }, [section, loadCommunities, loadLibrary, loadOpportunities, loadEvents]);

  const activeCommunity = communities.find((c) => c.id === selectedCommunityId) ?? communities[0] ?? null;

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCommUploadingCover(true);
    setError('');
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      setCommCoverUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setCommUploadingCover(false);
      e.target.value = '';
    }
  };

  const handleCreateCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setCommSubmitting(true);
    setError('');
    setNotice('');
    try {
      const res = await api.createCommunity({
        name: commName,
        category: commCatNew,
        description: commDesc,
        departmentId: commDeptId || undefined,
        coverUrl: commCoverUrl || undefined,
      });
      setCommunities((prev) => [res.community, ...prev]);
      setSelectedCommunityId(res.community.id);
      setShowCreateComm(false);
      setCommName('');
      setCommDesc('');
      setCommCoverUrl('');
      setCommDeptId('');
      setNotice(`Created "${res.community.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setCommSubmitting(false);
    }
  };

  const handleToggleJoinCommunity = async (communityId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setError('');
    try {
      const res = await api.toggleJoinCommunity(communityId);
      setCommunities((prev) => prev.map((c) => (c.id === communityId ? res.community : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Membership action failed.');
    }
  };

  const handleCommunityAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCommUploadingPostFile(true);
    setError('');
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      setCommPostAttachment({ url: uploaded.url, name: file.name });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setCommUploadingPostFile(false);
      e.target.value = '';
    }
  };

  const handleCreateCommunityPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCommunity) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!commPostText.trim()) return;
    setError('');
    try {
      const res = await api.createCommunityPost(activeCommunity.id, {
        content: commPostText.trim(),
        attachmentUrl: commPostAttachment?.url,
        attachmentName: commPostAttachment?.name,
        isPinned: commPostPin,
      });
      setCommunities((prev) => prev.map((c) => (c.id === activeCommunity.id ? res.community : c)));
      setCommPostText('');
      setCommPostAttachment(null);
      setCommPostPin(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to post to community.');
    }
  };

  const handleTogglePin = async (communityId: string, postId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.togglePinCommunityPost(communityId, postId);
      setCommunities((prev) => prev.map((c) => (c.id === communityId ? res.community : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update pin status.');
    }
  };

  const handleLibraryFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResUploadingFile(true);
    setError('');
    try {
      const uploaded = await api.uploadMedia(file, file.name);
      setResFileMeta({
        fileUrl: uploaded.url,
        fileName: file.name,
        mimeType: uploaded.mimeType,
        fileSizeKb: Math.max(1, Math.round(uploaded.sizeBytes / 1024)),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setResUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleUploadResource = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.uploadResource({
        title: resTitle,
        courseCode: resCourseCode,
        courseTitle: resCourseTitle,
        description: resDesc,
        resourceType: resType,
        level: resLevel,
        fileUrl: resFileMeta?.fileUrl,
        fileName: resFileMeta?.fileName,
        mimeType: resFileMeta?.mimeType,
        fileSizeKb: resFileMeta?.fileSizeKb,
      });
      setResources((prev) => [res.resource, ...prev]);
      setShowUploadLib(false);
      setResTitle('');
      setResCourseCode('');
      setResCourseTitle('');
      setResDesc('');
      setResFileMeta(null);
      setNotice('Study material published to the Academic Library.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setAiLoading(true);
    setError('');
    try {
      const res = await api.askAiStudy({ mode: aiMode, courseCode: aiCourse, prompt: aiPrompt });
      setAiAnswer(res.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Study Assistant unavailable.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmitOpp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api.submitOpportunity({
        title: oppTitle,
        organization: oppOrg,
        type: oppTypeNew,
        location: oppLoc,
        deadlineAt: new Date(Date.now() + 21 * 86400_000).toISOString(),
        description: oppDesc,
        applyUrl: oppUrl,
      });
      setShowAddOpp(false);
      setOppTitle('');
      setOppOrg('');
      setOppUrl('');
      setOppDesc('');
      setNotice(
        res.status === 'approved'
          ? 'Opportunity published immediately.'
          : 'Opportunity submitted for campus moderator approval.',
      );
      void loadOpportunities();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed.');
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.createEvent({
        title: evtTitle,
        category: evtCatNew,
        organizer: evtOrg,
        location: evtLoc,
        startsAt: evtDate ? new Date(evtDate).toISOString() : new Date(Date.now() + 7 * 86400_000).toISOString(),
        description: evtDesc,
      });
      setShowAddEvt(false);
      setEvtTitle('');
      setEvtOrg('');
      setEvtLoc('');
      setEvtDesc('');
      void loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-neutral-950">Academic Hub, Study Rooms & Communities</h1>
          <p className="text-xs text-neutral-500 mt-1">
            Departmental associations, collaborative offline-first study rooms, past questions, careers, and campus updates.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl overflow-x-auto max-w-full">
          {(
            [
              { id: 'communities', label: 'Communities', icon: Users },
              { id: 'studyrooms', label: 'Study Rooms', icon: Video },
              { id: 'library', label: 'Library', icon: BookOpen },
              { id: 'careers', label: 'Careers', icon: Briefcase },
              { id: 'events', label: 'Events', icon: Calendar },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                  section === item.id ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>}

      {/* ---------------- COMMUNITIES & ASSOCIATIONS ---------------- */}
      {section === 'communities' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={commQuery}
                    onChange={(e) => setCommQuery(e.target.value)}
                    placeholder="Search departmental societies, clubs, study circles..."
                    className="w-full min-h-[40px] pl-9 pr-3 text-xs border border-neutral-200 rounded-xl"
                  />
                </div>
                <select
                  value={commCategory}
                  onChange={(e) => setCommCategory(e.target.value)}
                  className="min-h-[40px] px-3 text-xs bg-white border border-neutral-200 rounded-xl"
                >
                  <option value="">All Categories</option>
                  <option value="departmental">Departmental Associations</option>
                  <option value="faculty">Faculty Hubs</option>
                  <option value="club">Campus Clubs & Guilds</option>
                  <option value="study_group">Course Study Groups</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    onRequireAuth();
                    return;
                  }
                  setShowCreateComm((s) => !s);
                }}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Community</span>
              </button>
            </div>

            {showCreateComm && (
              <form onSubmit={handleCreateCommunity} className="pt-4 border-t border-neutral-200 space-y-3">
                <h3 className="font-display text-sm font-bold text-neutral-950">Launch Campus Community or Association</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={commName}
                    onChange={(e) => setCommName(e.target.value)}
                    placeholder="Community name (e.g. UI NACOSS Chapter)"
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />
                  <select
                    value={commCatNew}
                    onChange={(e) => setCommCatNew(e.target.value as CommunityCategory)}
                    className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                  >
                    <option value="departmental">Departmental Association</option>
                    <option value="faculty">Faculty Hub</option>
                    <option value="club">Campus Club</option>
                    <option value="study_group">Study Group</option>
                  </select>
                  <select
                    value={commDeptId}
                    onChange={(e) => setCommDeptId(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                  >
                    <option value="">Optional Department Link</option>
                    {departments
                      .filter((d) => !currentUser || d.universityId === currentUser.universityId)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                  <label className="min-h-[40px] px-3 py-2 border border-dashed border-neutral-300 rounded-xl text-xs text-neutral-700 hover:bg-neutral-50 cursor-pointer flex items-center gap-2">
                    {commUploadingCover ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4 text-emerald-700" />}
                    <span className="truncate">{commCoverUrl ? 'Cover Uploaded' : 'Upload Cover Photo'}</span>
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleCoverUpload(e)} />
                  </label>
                </div>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={commDesc}
                  onChange={(e) => setCommDesc(e.target.value)}
                  placeholder="Purpose, eligibility, meeting schedule, and campus announcements..."
                  className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setShowCreateComm(false)} className="px-3 py-1.5 text-xs text-neutral-600">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={commSubmitting}
                    className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl disabled:opacity-60"
                  >
                    {commSubmitting ? 'Creating...' : 'Publish Community'}
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Communities directory list */}
            <div className="lg:col-span-5 space-y-3">
              {communities.length === 0 ? (
                <div className="bg-white border border-neutral-200 rounded-2xl p-6 text-center text-xs text-neutral-500">
                  No communities matched your filter yet. Start the first group for your department!
                </div>
              ) : (
                communities.map((comm) => {
                  const selected = activeCommunity?.id === comm.id;
                  return (
                    <div
                      key={comm.id}
                      className={`bg-white rounded-2xl border overflow-hidden transition-colors ${
                        selected ? 'border-emerald-700 ring-1 ring-emerald-700/20' : 'border-neutral-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedCommunityId(comm.id)}
                        className="w-full text-left p-4 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-emerald-800">
                              {CATEGORY_LABELS[comm.category]} · {comm.universityShortName ?? 'Campus'}
                              {comm.departmentName ? ` · ${comm.departmentName}` : ''}
                            </p>
                            <h3 className="font-display text-sm font-bold text-neutral-950 mt-0.5 truncate">
                              {comm.name}
                            </h3>
                          </div>
                          <span className="text-xs text-neutral-500 tabular-nums shrink-0">
                            {comm.memberCount} {comm.memberCount === 1 ? 'member' : 'members'}
                          </span>
                        </div>
                        <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">{comm.description}</p>
                      </button>
                      <div className="px-4 pb-3 pt-2 border-t border-neutral-100 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-neutral-500">
                          {comm.recentPosts.length} updates · Led by {comm.creator.displayName}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleToggleJoinCommunity(comm.id)}
                          disabled={comm.isCreator}
                          className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                            comm.isMember
                              ? 'border border-neutral-300 text-neutral-700 hover:bg-neutral-50'
                              : 'bg-emerald-800 text-white hover:bg-emerald-900'
                          } disabled:opacity-60`}
                        >
                          {comm.isCreator ? 'Founder' : comm.isMember ? 'Joined' : 'Join'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Active Community Wall & Composer */}
            <div className="lg:col-span-7">
              {activeCommunity ? (
                <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
                  <ResilientImage
                    src={activeCommunity.coverUrl}
                    alt={activeCommunity.name}
                    className="w-full h-40 object-cover border-b border-neutral-200"
                  />
                  <div className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-emerald-800">
                          {CATEGORY_LABELS[activeCommunity.category]} · {activeCommunity.universityShortName}
                          {activeCommunity.departmentName ? ` · ${activeCommunity.departmentName}` : ''}
                        </p>
                        <h2 className="font-display text-lg font-bold text-neutral-950 mt-0.5">
                          {activeCommunity.name}
                        </h2>
                        <p className="text-xs text-neutral-600 mt-1 leading-relaxed">{activeCommunity.description}</p>
                        <p className="text-[11px] text-neutral-500 mt-2 tabular-nums">
                          {activeCommunity.memberCount} members · Founded by {activeCommunity.creator.displayName} (@
                          {activeCommunity.creator.handle})
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleJoinCommunity(activeCommunity.id)}
                        disabled={activeCommunity.isCreator}
                        className={`min-h-[40px] px-4 py-2 text-xs font-semibold rounded-xl shrink-0 ${
                          activeCommunity.isMember
                            ? 'border border-neutral-300 text-neutral-800 hover:bg-neutral-50'
                            : 'bg-emerald-800 text-white hover:bg-emerald-900'
                        } disabled:opacity-60`}
                      >
                        {activeCommunity.isCreator
                          ? 'Community Lead'
                          : activeCommunity.isMember
                            ? 'Leave Group'
                            : 'Join Community'}
                      </button>
                    </div>

                    {activeCommunity.isMember ? (
                      <form onSubmit={handleCreateCommunityPost} className="pt-4 border-t border-neutral-100 space-y-2.5">
                        <textarea
                          rows={2}
                          required
                          value={commPostText}
                          onChange={(e) => setCommPostText(e.target.value)}
                          placeholder={`Post an announcement, timetable notice, or question in ${activeCommunity.name}...`}
                          className="w-full p-3 text-xs border border-neutral-200 rounded-xl focus:outline-none focus:border-emerald-700"
                        />
                        {commPostAttachment && (
                          <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-neutral-50 border border-neutral-200 text-xs">
                            <span className="truncate flex items-center gap-1.5 text-neutral-700">
                              <FileText className="w-3.5 h-3.5 text-emerald-700" />
                              {commPostAttachment.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCommPostAttachment(null)}
                              className="text-neutral-400 hover:text-neutral-700"
                              aria-label="Remove attachment"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <label className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-neutral-200 rounded-lg text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer">
                              {commUploadingPostFile ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Paperclip className="w-3.5 h-3.5 text-emerald-700" />
                              )}
                              <span>{commUploadingPostFile ? 'Uploading...' : 'Attach PDF / Photo'}</span>
                              <input
                                type="file"
                                accept="image/*,application/pdf"
                                className="hidden"
                                onChange={(e) => void handleCommunityAttachment(e)}
                              />
                            </label>
                            {(activeCommunity.isCreator ||
                              (currentUser && ['moderator', 'university_admin', 'super_admin'].includes(currentUser.role))) && (
                              <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={commPostPin}
                                  onChange={(e) => setCommPostPin(e.target.checked)}
                                  className="rounded border-neutral-300 text-emerald-800"
                                />
                                <span>Pin notice</span>
                              </label>
                            )}
                          </div>
                          <button
                            type="submit"
                            className="min-h-[36px] px-4 py-1.5 bg-neutral-950 text-white text-xs font-semibold rounded-xl hover:bg-neutral-800"
                          >
                            Post Update
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="pt-4 border-t border-neutral-100 text-xs text-neutral-500">
                        Join this community to publish announcements and share departmental documents.
                      </div>
                    )}

                    {/* Recent Community Updates */}
                    <div className="pt-4 border-t border-neutral-200 space-y-3">
                      <h3 className="text-xs font-semibold text-neutral-700">Community Updates & Pinned Notices</h3>
                      {activeCommunity.recentPosts.length === 0 ? (
                        <p className="text-xs text-neutral-500 py-2">No announcements posted in this group yet.</p>
                      ) : (
                        <div className="space-y-3">
                          {activeCommunity.recentPosts.map((post) => {
                            const canPin =
                              activeCommunity.isCreator ||
                              (currentUser && ['moderator', 'university_admin', 'super_admin'].includes(currentUser.role));
                            return (
                              <div
                                key={post.id}
                                className={`p-3.5 rounded-xl border ${
                                  post.isPinned ? 'bg-emerald-50/40 border-emerald-200' : 'bg-neutral-50 border-neutral-200'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Avatar name={post.author.displayName} src={post.author.avatarUrl} size="sm" />
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-neutral-950 truncate">
                                        {post.author.displayName}
                                      </p>
                                      <p className="text-[11px] text-neutral-500">
                                        {post.isPinned ? 'Pinned notice · ' : ''}
                                        {new Date(post.createdAt).toLocaleString([], {
                                          month: 'short',
                                          day: 'numeric',
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}
                                      </p>
                                    </div>
                                  </div>
                                  {canPin && (
                                    <button
                                      type="button"
                                      onClick={() => void handleTogglePin(activeCommunity.id, post.id)}
                                      className={`min-h-[32px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                                        post.isPinned
                                          ? 'border-emerald-700 bg-white text-emerald-800'
                                          : 'border-neutral-200 bg-white text-neutral-600'
                                      }`}
                                    >
                                      <Pin className="w-3 h-3" />
                                      <span>{post.isPinned ? 'Unpin' : 'Pin'}</span>
                                    </button>
                                  )}
                                </div>
                                <p className="text-xs text-neutral-800 mt-2 whitespace-pre-wrap leading-relaxed">
                                  {post.content}
                                </p>
                                {post.attachmentUrl && (
                                  <a
                                    href={post.attachmentUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={post.attachmentName ?? true}
                                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-neutral-200 text-xs font-medium text-emerald-800 hover:bg-neutral-50"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span>{post.attachmentName || 'Download attachment'}</span>
                                  </a>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center text-xs text-neutral-500">
                  Select a campus community to inspect its updates.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------- COLLABORATIVE STUDY ROOMS ---------------- */}
      {section === 'studyrooms' && (
        <StudyRoomsView
          currentUser={currentUser}
          initialRoomId={initialStudyRoomId}
          onClearInitialRoom={onClearInitialStudyRoom}
          onRequireAuth={onRequireAuth}
          onSharedToFeed={onNavigateFeed}
        />
      )}

      {/* ---------------- ACADEMIC LIBRARY ---------------- */}
      {section === 'library' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={libQuery}
                    onChange={(e) => setLibQuery(e.target.value)}
                    placeholder="Search course code (e.g. CSC 301) or title..."
                    className="w-full min-h-[40px] pl-9 pr-3 text-xs border border-neutral-200 rounded-xl"
                  />
                </div>
                <select
                  value={libType}
                  onChange={(e) => setLibType(e.target.value)}
                  className="min-h-[40px] px-3 text-xs bg-white border border-neutral-200 rounded-xl"
                >
                  <option value="">All Resource Types</option>
                  <option value="past_question">Past Questions</option>
                  <option value="lecture_note">Lecture Notes</option>
                  <option value="study_guide">Study Guides</option>
                  <option value="textbook_summary">Textbook Summaries</option>
                </select>
                <select
                  value={libDept}
                  onChange={(e) => setLibDept(e.target.value)}
                  className="min-h-[40px] px-3 text-xs bg-white border border-neutral-200 rounded-xl"
                >
                  <option value="">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({universities.find((u) => u.id === d.universityId)?.shortName})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAiPanel((s) => !s)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-emerald-800 text-emerald-800 hover:bg-emerald-50 text-xs font-semibold rounded-xl whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Study Helper</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onRequireAuth();
                      return;
                    }
                    setShowUploadLib((s) => !s);
                  }}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Upload Note / PDF</span>
                </button>
              </div>
            </div>

            {showAiPanel && (
              <form onSubmit={handleAskAi} className="pt-4 border-t border-neutral-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-neutral-950">Modular AI Academic Assistant</h3>
                  <span className="text-[11px] text-neutral-500">Optional study explainer & note summarizer</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <select
                    value={aiMode}
                    onChange={(e) => setAiMode(e.target.value)}
                    className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                  >
                    <option value="explain">Explain Course Concept</option>
                    <option value="summarize">Summarize Lecture Notes</option>
                    <option value="study_plan">Generate Study Plan</option>
                    <option value="qa">Practice Q&A</option>
                  </select>
                  <input
                    type="text"
                    value={aiCourse}
                    onChange={(e) => setAiCourse(e.target.value)}
                    placeholder="Course Code (e.g. CSC 301)"
                    className="sm:col-span-2 px-3 py-2 text-xs font-mono border border-neutral-300 rounded-xl"
                  />
                </div>
                <textarea
                  rows={3}
                  required
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="Paste a theorem, past question, or topic to explain..."
                  className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={aiLoading}
                    className="px-4 py-2 bg-neutral-950 text-white text-xs font-semibold rounded-xl"
                  >
                    {aiLoading ? 'Generating...' : 'Generate Explanation'}
                  </button>
                </div>
                {aiAnswer && (
                  <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 text-xs text-neutral-800 whitespace-pre-wrap leading-relaxed">
                    {aiAnswer}
                  </div>
                )}
              </form>
            )}

            {showUploadLib && (
              <form onSubmit={handleUploadResource} className="pt-4 border-t border-neutral-200 space-y-3">
                <h3 className="font-display text-sm font-bold text-neutral-950">Share Course Material</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={resTitle}
                    onChange={(e) => setResTitle(e.target.value)}
                    placeholder="Resource title"
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />
                  <input
                    type="text"
                    required
                    value={resCourseCode}
                    onChange={(e) => setResCourseCode(e.target.value)}
                    placeholder="Course Code (e.g. CSC 301)"
                    className="px-3 py-2 text-xs font-mono border border-neutral-300 rounded-xl"
                  />
                  <input
                    type="text"
                    required
                    value={resCourseTitle}
                    onChange={(e) => setResCourseTitle(e.target.value)}
                    placeholder="Course Title"
                    className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={resType}
                      onChange={(e) => setResType(e.target.value)}
                      className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                    >
                      <option value="past_question">Past Question</option>
                      <option value="lecture_note">Lecture Note</option>
                      <option value="study_guide">Study Guide</option>
                      <option value="textbook_summary">Summary</option>
                    </select>
                    <select
                      value={resLevel}
                      onChange={(e) => setResLevel(Number(e.target.value))}
                      className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                    >
                      {[100, 200, 300, 400, 500].map((l) => (
                        <option key={l} value={l}>
                          {l}L
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={resDesc}
                  onChange={(e) => setResDesc(e.target.value)}
                  placeholder="Summary of topics, worked questions, or study tips included..."
                  className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="min-h-[38px] inline-flex items-center gap-2 px-3.5 py-2 border border-dashed border-neutral-300 rounded-xl text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer">
                    {resUploadingFile ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileText className="w-4 h-4 text-emerald-700" />
                    )}
                    <span>
                      {resFileMeta
                        ? `Attached: ${resFileMeta.fileName} (${resFileMeta.fileSizeKb} KB)`
                        : 'Attach PDF or Scanned Note (up to 15 MB)'}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      className="hidden"
                      onChange={(e) => void handleLibraryFileSelect(e)}
                    />
                  </label>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setShowUploadLib(false)} className="px-3 py-1.5 text-xs text-neutral-600">
                      Cancel
                    </button>
                    <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                      Upload Resource
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {resources.map((r) => (
              <div key={r.id} className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <p className="text-xs font-mono text-emerald-800 font-semibold">
                    {r.courseCode} · {r.level}L · {r.universityShortName} · {r.fileSizeKb} KB
                  </p>
                  <h3 className="font-display text-base font-bold text-neutral-950 mt-1">{r.title}</h3>
                  <p className="text-xs text-neutral-600 mt-1.5 leading-relaxed">{r.description}</p>
                  {r.fileName && (
                    <p className="text-[11px] font-mono text-neutral-600 mt-2 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-emerald-700" />
                      <span className="truncate">{r.fileName}</span>
                    </p>
                  )}
                  <p className="text-xs text-neutral-500 mt-2">
                    {r.departmentName} · Uploaded by {r.uploader.displayName} ·{' '}
                    <span className="tabular-nums">{r.downloadCount} downloads</span>
                  </p>
                </div>

                <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={async () => {
                          if (!currentUser) {
                            onRequireAuth();
                            return;
                          }
                          const updated = await api.rateResource(r.id, star);
                          setResources((prev) => prev.map((x) => (x.id === r.id ? updated.resource : x)));
                        }}
                        className="p-1 text-neutral-400 hover:text-amber-500"
                        aria-label={`Rate ${star} stars`}
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            star <= Math.round(r.userRating ?? r.averageRating) ? 'fill-amber-500 text-amber-500' : ''
                          }`}
                        />
                      </button>
                    ))}
                    <span className="text-xs text-neutral-500 ml-1 tabular-nums">
                      {r.averageRating || 'New'} ({r.ratingCount})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        const updated = await api.bookmarkResource(r.id);
                        setResources((prev) => prev.map((x) => (x.id === r.id ? updated.resource : x)));
                      }}
                      className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border ${
                        r.isBookmarked ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-neutral-200 text-neutral-600'
                      }`}
                      aria-label="Bookmark resource"
                    >
                      <Bookmark className="w-4 h-4" />
                    </button>
                    <a
                      href={r.fileUrl}
                      download={r.fileName ?? true}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        setResources((prev) =>
                          prev.map((x) => (x.id === r.id ? { ...x, downloadCount: x.downloadCount + 1 } : x)),
                        )
                      }
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-neutral-950 text-white text-xs font-semibold rounded-xl hover:bg-neutral-800"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download</span>
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- CAREERS & OPPORTUNITIES ---------------- */}
      {section === 'careers' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <select
              value={oppType}
              onChange={(e) => setOppType(e.target.value)}
              className="min-h-[40px] px-3 text-xs bg-white border border-neutral-200 rounded-xl"
            >
              <option value="">All Opportunities</option>
              <option value="internship">Internships</option>
              <option value="scholarship">Scholarships</option>
              <option value="graduate_role">Graduate Roles</option>
              <option value="campus_job">Campus Jobs</option>
            </select>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setShowAddOpp((s) => !s);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Submit Opportunity</span>
            </button>
          </div>

          {showAddOpp && (
            <form onSubmit={handleSubmitOpp} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-neutral-950">Submit Career or Scholarship Opportunity</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={oppTitle}
                  onChange={(e) => setOppTitle(e.target.value)}
                  placeholder="Role or Scholarship Title"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={oppOrg}
                  onChange={(e) => setOppOrg(e.target.value)}
                  placeholder="Organization"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <select
                  value={oppTypeNew}
                  onChange={(e) => setOppTypeNew(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                >
                  <option value="internship">Internship</option>
                  <option value="scholarship">Scholarship</option>
                  <option value="graduate_role">Graduate Role</option>
                  <option value="campus_job">Campus Job</option>
                </select>
                <input
                  type="text"
                  required
                  value={oppLoc}
                  onChange={(e) => setOppLoc(e.target.value)}
                  placeholder="Location"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
              </div>
              <input
                type="url"
                required
                value={oppUrl}
                onChange={(e) => setOppUrl(e.target.value)}
                placeholder="https:// official application link"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <textarea
                rows={3}
                required
                minLength={10}
                value={oppDesc}
                onChange={(e) => setOppDesc(e.target.value)}
                placeholder="Eligibility, compensation/grant details, and deadlines..."
                className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddOpp(false)} className="px-3 py-1.5 text-xs text-neutral-600">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                  Submit
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {opportunities.map((o) => (
              <div key={o.id} className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-emerald-800 font-semibold">
                    {o.type.replace('_', ' ')} · {o.organization} · {o.location}
                  </p>
                  <h3 className="font-display text-base font-bold text-neutral-950">{o.title}</h3>
                  <p className="text-xs text-neutral-600 max-w-2xl">{o.description}</p>
                  <p className="text-[11px] text-neutral-400 tabular-nums">
                    Deadline: {new Date(o.deadlineAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      const res = await api.toggleSaveOpportunity(o.id);
                      setOpportunities((prev) => prev.map((x) => (x.id === o.id ? { ...x, isSaved: res.isSaved } : x)));
                    }}
                    className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 ${
                      o.isSaved ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>{o.isSaved ? 'Saved' : 'Save'}</span>
                  </button>
                  <a
                    href={o.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-neutral-950 text-white text-xs font-semibold rounded-xl hover:bg-neutral-800"
                  >
                    <span>Apply</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------------- CAMPUS NEWS & EVENTS ---------------- */}
      {section === 'events' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <select
              value={evtCat}
              onChange={(e) => setEvtCat(e.target.value)}
              className="min-h-[40px] px-3 text-xs bg-white border border-neutral-200 rounded-xl"
            >
              <option value="">All News & Events</option>
              <option value="announcement">Official Announcements</option>
              <option value="news">Campus News</option>
              <option value="event">Student Events</option>
            </select>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) {
                  onRequireAuth();
                  return;
                }
                setShowAddEvt((s) => !s);
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Post Event / News</span>
            </button>
          </div>

          {showAddEvt && (
            <form onSubmit={handleCreateEvent} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-neutral-950">Publish Campus Event or News</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={evtTitle}
                  onChange={(e) => setEvtTitle(e.target.value)}
                  placeholder="Title"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <select
                  value={evtCatNew}
                  onChange={(e) => setEvtCatNew(e.target.value as 'event' | 'news' | 'announcement')}
                  className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                >
                  <option value="event">Student Event</option>
                  <option value="news">Campus News</option>
                  {currentUser && ['moderator', 'university_admin', 'super_admin'].includes(currentUser.role) && (
                    <option value="announcement">Official Announcement</option>
                  )}
                </select>
                <input
                  type="text"
                  required
                  value={evtOrg}
                  onChange={(e) => setEvtOrg(e.target.value)}
                  placeholder="Organizer (e.g. Faculty of Science)"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="text"
                  required
                  value={evtLoc}
                  onChange={(e) => setEvtLoc(e.target.value)}
                  placeholder="Venue"
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <input
                  type="datetime-local"
                  value={evtDate}
                  onChange={(e) => setEvtDate(e.target.value)}
                  className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
              </div>
              <textarea
                rows={3}
                required
                minLength={10}
                value={evtDesc}
                onChange={(e) => setEvtDesc(e.target.value)}
                placeholder="Event agenda, speakers, or announcement details..."
                className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAddEvt(false)} className="px-3 py-1.5 text-xs text-neutral-600">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
                  Publish
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {events.map((ev) => (
              <div key={ev.id} className="bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col justify-between">
                <div>
                  <ResilientImage src={ev.bannerUrl} alt={ev.title} className="w-full h-36 object-cover border-b border-neutral-200" />
                  <div className="p-4">
                    <p className="text-xs font-medium text-emerald-800">
                      {ev.category} · {ev.universityShortName} · {new Date(ev.startsAt).toLocaleDateString()}
                    </p>
                    <h3 className="font-display text-base font-bold text-neutral-950 mt-1">{ev.title}</h3>
                    <p className="text-xs text-neutral-600 mt-1.5">{ev.description}</p>
                    <p className="text-xs text-neutral-500 mt-2">
                      {ev.organizer} · {ev.location}
                    </p>
                  </div>
                </div>
                <div className="px-4 pb-4 pt-3 border-t border-neutral-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      await api.toggleEventBookmark(ev.id, false);
                      void loadEvents();
                    }}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium ${
                      ev.isBookmarked ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>{ev.isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      await api.toggleEventBookmark(ev.id, true);
                      void loadEvents();
                    }}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium ${
                      ev.reminderEnabled ? 'bg-neutral-950 text-white border-neutral-950' : 'border-neutral-200 text-neutral-700'
                    }`}
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    <span>{ev.reminderEnabled ? 'Reminder On' : 'Remind Me'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
