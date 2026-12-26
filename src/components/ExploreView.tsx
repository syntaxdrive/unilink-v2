import React, { useCallback, useEffect, useState } from 'react';
import { Award, BadgeCheck, Check, ExternalLink, MessageSquare, Search, UserCheck, UserPlus, X } from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  Department,
  Faculty,
  PublicUserProfile,
  University,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { useDebouncedValue } from '../hooks/useDebouncedValue.ts';
import { appStore } from '../store/appStore.ts';
import { Avatar } from './Avatar.tsx';

interface ExploreViewProps {
  currentUser: AuthenticatedSessionUser | null;
  universities: University[];
  faculties: Faculty[];
  departments: Department[];
  onRequireAuth: () => void;
  onStartDirectMessage: (targetUserId: string) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  currentUser,
  universities,
  faculties,
  departments,
  onRequireAuth,
  onStartDirectMessage,
}) => {
  const [students, setStudents] = useState<PublicUserProfile[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<
    Array<{ id: string; requester: PublicUserProfile; createdAt: string }>
  >([]);
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 250);
  const [universityId, setUniversityId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadStudents = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const hasFilters = Boolean(debouncedQ || universityId || facultyId || departmentId);
      const res = await api.discoverStudents(
        {
          q: debouncedQ || undefined,
          universityId: universityId || undefined,
          facultyId: facultyId || undefined,
          departmentId: departmentId || undefined,
        },
        signal,
      );
      if (signal?.aborted) return;
      setStudents(res.students);
      setIncomingRequests(res.incomingRequests);
      appStore.upsertUsers(res.students, !hasFilters);
    } catch (err) {
      if ((err instanceof DOMException && err.name === 'AbortError') || signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Unable to discover students.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [debouncedQ, universityId, facultyId, departmentId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  const handleFollow = async (targetUserId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleFollow(targetUserId);
      setStudents((prev) => prev.map((s) => (s.id === targetUserId ? res.profile : s)));
      appStore.upsertUsers([res.profile]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Action failed.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleConnect = async (targetUserId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.requestConnection(targetUserId);
      setStudents((prev) => prev.map((s) => (s.id === targetUserId ? res.profile : s)));
      appStore.upsertUsers([res.profile]);
      appStore.toast('Connection request sent.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection request failed.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleRespondRequest = async (connectionId: string, action: 'accept' | 'decline') => {
    try {
      await api.respondConnection(connectionId, action);
      appStore.toast(action === 'accept' ? 'Connection accepted.' : 'Connection declined.', 'info');
      await loadStudents();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to respond.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const filteredFaculties = universityId ? faculties.filter((f) => f.universityId === universityId) : faculties;
  const filteredDepts = facultyId
    ? departments.filter((d) => d.facultyId === facultyId)
    : universityId
    ? departments.filter((d) => d.universityId === universityId)
    : departments;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-neutral-200 rounded-2xl p-5">
        <h1 className="font-display text-xl font-bold text-neutral-950">Discover Students & Peers</h1>
        <p className="text-xs text-neutral-500 mt-1">
          Find coursemates, faculty builders, and study partners by university, department, or shared academic interests.
        </p>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Name, @handle, or interest..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          <select
            value={universityId}
            onChange={(e) => {
              setUniversityId(e.target.value);
              setFacultyId('');
              setDepartmentId('');
            }}
            className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="">All Universities</option>
            {universities.map((u) => (
              <option key={u.id} value={u.id}>
                {u.shortName} — {u.name}
              </option>
            ))}
          </select>

          <select
            value={facultyId}
            onChange={(e) => {
              setFacultyId(e.target.value);
              setDepartmentId('');
            }}
            className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="">All Faculties</option>
            {filteredFaculties.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-700"
          >
            <option value="">All Departments</option>
            {filteredDepts.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {/* Incoming Connection Requests */}
      {incomingRequests.length > 0 && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5">
          <h2 className="font-display text-sm font-bold text-neutral-950">Pending Connection Requests</h2>
          <div className="mt-3 divide-y divide-neutral-100">
            {incomingRequests.map((reqItem) => (
              <div key={reqItem.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={reqItem.requester.displayName} src={reqItem.requester.avatarUrl} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-neutral-950 truncate">{reqItem.requester.displayName}</p>
                    <p className="text-xs text-neutral-500 truncate">
                      {reqItem.requester.universityShortName} · {reqItem.requester.departmentName}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRespondRequest(reqItem.id, 'accept')}
                    className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRespondRequest(reqItem.id, 'decline')}
                    className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 border border-neutral-200 text-neutral-700 text-xs font-medium rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Decline</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Directory Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="bg-white border border-neutral-200 rounded-2xl p-5 animate-pulse space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-neutral-200" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-4 w-32 bg-neutral-200 rounded" />
                  <div className="h-3 w-48 bg-neutral-100 rounded" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : students.length === 0 ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center">
          <h3 className="font-display text-base font-semibold text-neutral-900">No students match those filters</h3>
          <p className="text-xs text-neutral-500 mt-1">Try broadening your faculty, department, or search keyword.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {students.map((student) => (
            <div key={student.id} className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start gap-3">
                  <Avatar name={student.displayName} src={student.avatarUrl} size="lg" online={student.isOnline} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-display text-sm font-bold text-neutral-950 truncate">
                        {student.displayName}
                      </h3>
                      {student.verificationStatus === 'verified' && (
                        <BadgeCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-neutral-500 truncate">
                      @{student.handle} · {student.universityShortName} · {student.level}L
                    </p>
                    <p className="text-xs text-neutral-600 mt-0.5 truncate">
                      {student.departmentName} · {student.facultyName}
                    </p>
                  </div>
                </div>

                {student.headline && (
                  <p className="text-xs font-medium text-neutral-900 mt-2.5 line-clamp-1">{student.headline}</p>
                )}

                <p className="text-xs text-neutral-700 mt-2 line-clamp-2 leading-relaxed">{student.bio}</p>

                {(student.skills?.length ?? 0) > 0 && (
                  <p className="text-xs text-neutral-600 mt-2 truncate">
                    <span className="font-medium text-neutral-800">Skills:</span> {student.skills!.join(' · ')}
                  </p>
                )}

                {student.interests.length > 0 && (
                  <p className="text-xs text-neutral-500 mt-1.5 truncate">
                    {student.interests.join(' · ')}
                  </p>
                )}

                {((student.socialLinks?.length ?? 0) > 0 || (student.certifications?.length ?? 0) > 0) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    {student.certifications && student.certifications.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-neutral-600 font-medium tabular-nums">
                        <Award className="w-3.5 h-3.5 text-emerald-800" />
                        {student.certifications.length} cert{student.certifications.length === 1 ? '' : 's'}
                      </span>
                    )}
                    {student.socialLinks?.slice(0, 3).map((link, idx) => (
                      <a
                        key={`${link.platform}-${idx}`}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-medium text-emerald-800 hover:underline capitalize"
                      >
                        <span>{link.label || link.platform}</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-neutral-100 flex items-center justify-between gap-2">
                <span className="text-xs text-neutral-500 tabular-nums">
                  {student.followerCount} followers · {student.followingCount} following
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleFollow(student.id)}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors ${
                      student.isFollowing
                        ? 'bg-neutral-100 text-neutral-900 hover:bg-neutral-200'
                        : 'bg-emerald-800 text-white hover:bg-emerald-900'
                    }`}
                  >
                    {student.isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                    <span>{student.isFollowing ? 'Following' : 'Follow'}</span>
                  </button>

                  {student.connectionStatus === 'none' && (
                    <button
                      type="button"
                      onClick={() => void handleConnect(student.id)}
                      className="min-h-[38px] px-3 py-1.5 text-xs font-medium border border-neutral-200 text-neutral-700 hover:bg-neutral-50 rounded-xl"
                    >
                      Connect
                    </button>
                  )}
                  {student.connectionStatus === 'pending_sent' && (
                    <span className="text-xs text-neutral-500 px-2">Requested</span>
                  )}
                  {student.connectionStatus === 'connected' && (
                    <span className="text-xs font-medium text-emerald-800 px-2">Connected</span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!currentUser) {
                        onRequireAuth();
                        return;
                      }
                      onStartDirectMessage(student.id);
                    }}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center border border-neutral-200 text-neutral-700 hover:bg-neutral-50 rounded-xl"
                    aria-label={`Message ${student.displayName}`}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
