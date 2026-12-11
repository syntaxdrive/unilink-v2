import React, { useCallback, useEffect, useState } from 'react';
import { Check, ShieldAlert, Trash2, X } from 'lucide-react';
import type {
  AdminAnalyticsSummary,
  AuditLogView,
  AuthenticatedSessionUser,
  ModerationReportView,
  PodcastCreatorRequestView,
  PublicUserProfile,
  UserRole,
  VerificationRequestView,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';

interface AdminConsoleViewProps {
  currentUser: AuthenticatedSessionUser | null;
  onUniversitiesUpdated: () => void;
}

export const AdminConsoleView: React.FC<AdminConsoleViewProps> = ({ currentUser, onUniversitiesUpdated }) => {
  const [analytics, setAnalytics] = useState<AdminAnalyticsSummary | null>(null);
  const [reports, setReports] = useState<ModerationReportView[]>([]);
  const [verifications, setVerifications] = useState<VerificationRequestView[]>([]);
  const [podcastRequests, setPodcastRequests] = useState<PodcastCreatorRequestView[]>([]);
  const [students, setStudents] = useState<PublicUserProfile[]>([]);
  const [pendingOpps, setPendingOpps] = useState<
    Array<{ id: string; title: string; organization: string; type: string; description: string }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogView[]>([]);
  const [tab, setTab] = useState<'moderation' | 'verifications' | 'podcasts' | 'students' | 'universities' | 'audit'>('moderation');
  const [error, setError] = useState('');

  // New university form (Super Admin only)
  const [uniName, setUniName] = useState('');
  const [uniShort, setUniShort] = useState('');
  const [uniCity, setUniCity] = useState('');
  const [uniDomain, setUniDomain] = useState('');
  const [uniMotto, setUniMotto] = useState('');

  const load = useCallback(async () => {
    if (!currentUser || !['moderator', 'university_admin', 'super_admin'].includes(currentUser.role)) return;
    setError('');
    try {
      const res = await api.getAdminOverview();
      setAnalytics(res.analytics);
      setReports(res.reports);
      setVerifications(res.verifications);
      setPodcastRequests(res.podcastCreatorRequests ?? []);
      setStudents(res.students);
      setPendingOpps(res.pendingOpportunities);
      setAuditLogs(res.auditLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load administration console.');
    }
  }, [currentUser]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!currentUser || !['moderator', 'university_admin', 'super_admin'].includes(currentUser.role)) {
    return (
      <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-2">
        <ShieldAlert className="w-7 h-7 text-neutral-500 mx-auto" />
        <h2 className="font-display text-base font-bold text-neutral-950">Restricted Administration Area</h2>
        <p className="text-xs text-neutral-500">Only authorized Moderators, University Administrators, and Super Administrators may access this console.</p>
      </div>
    );
  }

  const handleCreateUni = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createUniversity({
        name: uniName,
        shortName: uniShort,
        city: uniCity,
        country: 'Nigeria',
        domain: uniDomain,
        motto: uniMotto,
      });
      setUniName('');
      setUniShort('');
      setUniCity('');
      setUniDomain('');
      setUniMotto('');
      onUniversitiesUpdated();
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create university.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-neutral-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-neutral-950">Campus Administration & Governance</h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            {currentUser.role === 'super_admin'
              ? 'Platform-wide multi-university administration'
              : `Scoped to ${currentUser.universityName} (${currentUser.role.replace('_', ' ')})`}
          </p>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

      {/* KPI Strip */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Total Students', val: analytics.totalStudents },
            { label: 'Verified Students', val: analytics.verifiedStudents },
            { label: 'Open Reports', val: analytics.openReports },
            { label: 'Pending Verifications', val: analytics.pendingVerifications },
            { label: 'Podcast Requests', val: analytics.pendingPodcastRequests ?? 0 },
          ].map((kpi) => (
            <div key={kpi.label} className="bg-white border border-neutral-200 rounded-2xl p-4">
              <p className="text-xs text-neutral-500">{kpi.label}</p>
              <p className="font-display text-2xl font-bold text-neutral-950 mt-1 tabular-nums">{kpi.val}</p>
            </div>
          ))}
        </div>
      )}

      {/* Admin Sub-tabs */}
      <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-xl overflow-x-auto">
        {(
          [
            { id: 'moderation', label: 'Moderation' },
            { id: 'verifications', label: 'Verifications' },
            {
              id: 'podcasts',
              label: `Podcast Creators (${analytics?.pendingPodcastRequests ?? 0})`,
            },
            { id: 'students', label: 'Students & Roles' },
            ...(currentUser.role === 'super_admin' ? [{ id: 'universities' as const, label: 'Universities' }] : []),
            { id: 'audit', label: 'Audit Logs' },
          ] as Array<{
            id: 'moderation' | 'verifications' | 'podcasts' | 'students' | 'universities' | 'audit';
            label: string;
          }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
              tab === t.id ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Moderation Queue */}
      {tab === 'moderation' && (
        <div className="space-y-4">
          <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold text-neutral-950">Content & Listing Reports</h2>
            {reports.length === 0 ? (
              <p className="text-xs text-neutral-500">No reports filed yet.</p>
            ) : (
              <div className="divide-y divide-neutral-100">
                {reports.map((r) => (
                  <div key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-950">
                        {r.targetType.toUpperCase()} · Status: {r.status} · Reported by {r.reporterName}
                      </p>
                      <p className="text-xs text-neutral-600 mt-0.5">Reason: {r.reason}</p>
                      <p className="text-[11px] text-neutral-400 mt-0.5 truncate max-w-xl">Preview: {r.targetPreview}</p>
                    </div>
                    {r.status === 'open' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.resolveReport(r.id, 'resolve', true);
                            void load();
                          }}
                          className="px-3 py-1.5 bg-red-700 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove Target</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.resolveReport(r.id, 'dismiss', false);
                            void load();
                          }}
                          className="px-3 py-1.5 border border-neutral-200 text-neutral-700 text-xs font-medium rounded-lg"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {pendingOpps.length > 0 && (
            <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold text-neutral-950">Pending Career Opportunities</h2>
              <div className="divide-y divide-neutral-100">
                {pendingOpps.map((o) => (
                  <div key={o.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-neutral-950">
                        {o.title} — {o.organization}
                      </p>
                      <p className="text-xs text-neutral-500 mt-0.5">{o.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.moderateOpportunity(o.id, 'approved');
                          void load();
                        }}
                        className="px-3 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.moderateOpportunity(o.id, 'rejected');
                          void load();
                        }}
                        className="px-3 py-1.5 border border-neutral-200 text-xs rounded-lg"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Verifications Queue */}
      {tab === 'verifications' && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-neutral-950">Student Identity Verification Requests</h2>
          {verifications.length === 0 ? (
            <p className="text-xs text-neutral-500">No verification requests yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {verifications.map((v) => (
                <div key={v.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-neutral-950">
                      {v.userName} (@{v.userHandle}) · {v.universityShortName} · {v.status}
                    </p>
                    <p className="text-xs font-mono text-neutral-600 mt-0.5">ID Note: {v.matricOrIdNote}</p>
                  </div>
                  {v.status === 'pending' && currentUser.role !== 'moderator' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.decideVerification(v.id, 'verified');
                          void load();
                        }}
                        className="px-3 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.decideVerification(v.id, 'rejected');
                          void load();
                        }}
                        className="px-3 py-1.5 border border-neutral-200 text-neutral-700 text-xs rounded-lg inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Podcast Creator Requests Queue */}
      {tab === 'podcasts' && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-neutral-950">Podcast Creator Access Applications</h2>
          {podcastRequests.length === 0 ? (
            <p className="text-xs text-neutral-500">No student podcast creator applications submitted yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {podcastRequests.map((pr) => (
                <div key={pr.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-neutral-950">
                      {pr.userName} (@{pr.userHandle}) · {pr.universityShortName} · {pr.category} · {pr.status}
                    </p>
                    <p className="text-xs text-neutral-700 font-medium">Sample Episode: {pr.sampleTopic}</p>
                    <p className="text-xs text-neutral-500 max-w-2xl">{pr.showConcept}</p>
                  </div>
                  {pr.status === 'pending' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.decidePodcastRequest(pr.id, 'approved');
                          void load();
                        }}
                        className="min-h-[36px] px-3 py-1.5 bg-emerald-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve Creator</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.decidePodcastRequest(pr.id, 'rejected');
                          void load();
                        }}
                        className="min-h-[36px] px-3 py-1.5 border border-neutral-200 text-neutral-700 text-xs rounded-lg inline-flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Decline</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Students & Roles */}
      {tab === 'students' && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 text-neutral-500">
                <th className="py-2 pr-4 font-medium">Student</th>
                <th className="py-2 pr-4 font-medium">Campus</th>
                <th className="py-2 pr-4 font-medium">Role</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {students.map((st) => (
                <tr key={st.id} className="hover:bg-neutral-50">
                  <td className="py-2.5 pr-4 font-medium text-neutral-950">
                    {st.displayName} <span className="text-neutral-400">@{st.handle}</span>
                  </td>
                  <td className="py-2.5 pr-4 text-neutral-600">{st.universityShortName}</td>
                  <td className="py-2.5 pr-4">
                    {currentUser.role === 'super_admin' && st.id !== currentUser.id ? (
                      <select
                        value={st.role}
                        onChange={async (e) => {
                          await api.updateUserRole(st.id, e.target.value as UserRole);
                          void load();
                        }}
                        className="px-2 py-1 border border-neutral-200 rounded-lg bg-white"
                      >
                        <option value="student">student</option>
                        <option value="moderator">moderator</option>
                        <option value="university_admin">university_admin</option>
                        <option value="super_admin">super_admin</option>
                      </select>
                    ) : (
                      <span>{st.role}</span>
                    )}
                  </td>
                  <td className="py-2.5 pr-4">{st.isSuspended ? 'Suspended' : 'Active'}</td>
                  <td className="py-2.5 text-right">
                    {currentUser.role !== 'moderator' && st.id !== currentUser.id && st.role !== 'super_admin' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.suspendUser(st.id, !st.isSuspended);
                          void load();
                        }}
                        className={`px-2.5 py-1 rounded-lg font-medium ${
                          st.isSuspended
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {st.isSuspended ? 'Reinstate' : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Universities Management (Super Admin) */}
      {tab === 'universities' && currentUser.role === 'super_admin' && (
        <form onSubmit={handleCreateUni} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold text-neutral-950">Onboard New University</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={uniName}
              onChange={(e) => setUniName(e.target.value)}
              placeholder="University Full Name"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              required
              value={uniShort}
              onChange={(e) => setUniShort(e.target.value)}
              placeholder="Short Name (e.g. ABU)"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              required
              value={uniCity}
              onChange={(e) => setUniCity(e.target.value)}
              placeholder="City"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <input
              type="text"
              required
              value={uniDomain}
              onChange={(e) => setUniDomain(e.target.value)}
              placeholder="Official Domain (e.g. abu.edu.ng)"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
          </div>
          <input
            type="text"
            value={uniMotto}
            onChange={(e) => setUniMotto(e.target.value)}
            placeholder="University Motto"
            className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
          />
          <button type="submit" className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl">
            Add University
          </button>
        </form>
      )}

      {/* Audit Logs */}
      {tab === 'audit' && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-2">
          <h2 className="font-display text-sm font-bold text-neutral-950">Immutable Governance Audit Trail</h2>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-neutral-500">No administrative actions logged yet.</p>
          ) : (
            <div className="divide-y divide-neutral-100">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-semibold text-neutral-900">
                      <span className="font-mono text-emerald-800">{log.action}</span> · {log.details}
                    </p>
                    <p className="text-[11px] text-neutral-500">
                      By {log.actorName} ({log.actorRole})
                    </p>
                  </div>
                  <span className="text-[11px] text-neutral-400 tabular-nums shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
