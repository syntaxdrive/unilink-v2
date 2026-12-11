import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Camera, Laptop, LogOut, Shield, Trash2 } from 'lucide-react';
import type { AuthenticatedSessionUser, DeviceSessionView, ProfileVisibility } from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { Avatar, ResilientImage } from './Avatar.tsx';

interface ProfileViewProps {
  currentUser: AuthenticatedSessionUser | null;
  verificationCodePreview?: string | null;
  onUserUpdated: (user: AuthenticatedSessionUser) => void;
  onLogout: () => void;
  onRequireAuth: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  verificationCodePreview,
  onUserUpdated,
  onLogout,
  onRequireAuth,
}) => {
  const [displayName, setDisplayName] = useState(currentUser?.displayName ?? '');
  const [bio, setBio] = useState(currentUser?.bio ?? '');
  const [level, setLevel] = useState(currentUser?.level ?? 200);
  const [interestsText, setInterestsText] = useState((currentUser?.interests ?? []).join(', '));
  const [visibility, setVisibility] = useState<ProfileVisibility>(currentUser?.visibility ?? 'public');

  const [emailCode, setEmailCode] = useState('');
  const [previewCode, setPreviewCode] = useState<string | null>(verificationCodePreview ?? null);
  const [matricNote, setMatricNote] = useState('');
  const [sessions, setSessions] = useState<DeviceSessionView[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!currentUser) return;
    setDisplayName(currentUser.displayName);
    setBio(currentUser.bio);
    setLevel(currentUser.level);
    setInterestsText(currentUser.interests.join(', '));
    setVisibility(currentUser.visibility);
  }, [currentUser]);

  const loadSessions = useCallback(async () => {
    if (!currentUser) return;
    try {
      const res = await api.getSessions();
      setSessions(res.sessions);
    } catch {
      // Ignore
    }
  }, [currentUser]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  if (!currentUser) {
    return (
      <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center space-y-3">
        <h2 className="font-display text-lg font-bold text-neutral-950">Your Student Profile & Security</h2>
        <p className="text-xs text-neutral-500">Sign in or create an account to manage your campus identity, verification, and active sessions.</p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] px-5 py-2.5 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
        >
          Sign In / Register
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const interests = interestsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.updateProfile({
        displayName,
        bio,
        level,
        interests,
        visibility,
      });
      onUserUpdated(res.user);
      setNotice('Profile saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api.confirmEmailVerification(emailCode);
      onUserUpdated(res.user);
      setEmailCode('');
      setPreviewCode(null);
      setNotice('Email verified successfully.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid verification code.');
    }
  };

  const handleRequestVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api.submitVerificationRequest(matricNote);
      onUserUpdated(res.user);
      setMatricNote('');
      setNotice('Campus ID verification request submitted for review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit verification.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Profile Header Card */}
      <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden">
        <div className="relative">
          <ResilientImage
            src={currentUser.coverUrl}
            alt="Campus profile cover"
            className="w-full h-36 object-cover border-b border-neutral-200"
          />
          <label className="absolute top-3 right-3 min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 bg-black/75 hover:bg-black text-white text-[11px] font-semibold rounded-lg cursor-pointer">
            <Camera className="w-3.5 h-3.5" />
            <span>Change Cover</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setError('');
                try {
                  const uploaded = await api.uploadMedia(file, file.name);
                  const res = await api.updateProfile({ coverUrl: uploaded.url });
                  onUserUpdated(res.user);
                  setNotice('Cover photo updated.');
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Unable to upload cover photo.');
                }
              }}
            />
          </label>
        </div>
        <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <Avatar name={currentUser.displayName} src={currentUser.avatarUrl} size="xl" />
              <label
                title="Change profile photo"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-neutral-950 text-white flex items-center justify-center border-2 border-white cursor-pointer hover:bg-emerald-800"
              >
                <Camera className="w-3.5 h-3.5" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setError('');
                    try {
                      const uploaded = await api.uploadMedia(file, file.name);
                      const res = await api.updateProfile({ avatarUrl: uploaded.url });
                      onUserUpdated(res.user);
                      setNotice('Profile photo updated.');
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to upload profile photo.');
                    }
                  }}
                />
              </label>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-xl font-bold text-neutral-950">{currentUser.displayName}</h1>
                {currentUser.verificationStatus === 'verified' && (
                  <BadgeCheck className="w-5 h-5 text-emerald-700" />
                )}
              </div>
              <p className="text-xs text-neutral-500 mt-0.5">
                @{currentUser.handle} · {currentUser.universityName} · {currentUser.departmentName} · {currentUser.level}L
              </p>
              <p className="text-xs text-neutral-600 mt-1 tabular-nums">
                Role: <span className="font-semibold">{currentUser.role.replace('_', ' ')}</span> ·{' '}
                {currentUser.followerCount} followers · {currentUser.followingCount} following
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 border border-neutral-300 text-neutral-800 text-xs font-semibold rounded-xl hover:bg-neutral-50 self-start sm:self-auto"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Edit Profile Form */}
        <form onSubmit={handleSaveProfile} className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-neutral-950">Academic Profile & Privacy</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Academic Level</label>
              <select
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
              >
                {[100, 200, 300, 400, 500, 600].map((l) => (
                  <option key={l} value={l}>
                    {l} Level
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">Biography</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">Interests (comma-separated)</label>
            <input
              type="text"
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              placeholder="Algorithms, Robotics, Debate"
              className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">Profile Visibility</label>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as ProfileVisibility)}
              className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
            >
              <option value="public">Public across UniLink</option>
              <option value="university_only">My University Only</option>
              <option value="connections_only">Connected Students Only</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-5 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>

        {/* Verification & Device Sessions */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-800" />
              <h2 className="font-display text-base font-bold text-neutral-950">Identity & Verification</h2>
            </div>

            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-700">Email Status</span>
                <span className={currentUser.emailVerified ? 'text-emerald-800 font-semibold' : 'text-amber-700 font-semibold'}>
                  {currentUser.emailVerified ? 'Verified' : 'Unverified'}
                </span>
              </div>
              {!currentUser.emailVerified && (
                <form onSubmit={handleConfirmEmail} className="space-y-2 pt-2 border-t border-neutral-200">
                  {previewCode && (
                    <p className="text-[11px] font-mono text-emerald-800">
                      {previewCode === 'SENT_VIA_EMAIL'
                        ? 'Verification code sent to your inbox.'
                        : `Verification code: ${previewCode}`}
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={emailCode}
                      onChange={(e) => setEmailCode(e.target.value)}
                      placeholder="6-digit code"
                      className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white border border-neutral-300 rounded-lg"
                    />
                    <button type="submit" className="px-3 py-1.5 bg-neutral-950 text-white text-xs font-semibold rounded-lg">
                      Verify
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.requestEmailVerification();
                      setPreviewCode(
                        res.verificationPreviewCode ??
                          (res.emailDelivery && res.emailDelivery !== 'preview' ? 'SENT_VIA_EMAIL' : null),
                      );
                    }}
                    className="text-[11px] font-medium text-emerald-800 hover:underline"
                  >
                    Resend verification code
                  </button>
                </form>
              )}
            </div>

            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-700">Student Campus Badge</span>
                <span className="font-semibold text-neutral-900 capitalize">{currentUser.verificationStatus}</span>
              </div>
              {currentUser.verificationStatus !== 'verified' && currentUser.verificationStatus !== 'pending' && (
                <form onSubmit={handleRequestVerification} className="space-y-2 pt-2 border-t border-neutral-200">
                  <input
                    type="text"
                    required
                    value={matricNote}
                    onChange={(e) => setMatricNote(e.target.value)}
                    placeholder="Matric No. or Institutional ID note"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 bg-emerald-800 text-white text-xs font-semibold rounded-lg"
                  >
                    Request Campus Verification
                  </button>
                </form>
              )}
            </div>
          </div>

          <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-neutral-950">Active Devices & Sessions</h2>
              <button
                type="button"
                onClick={async () => {
                  await api.logoutAll();
                  onLogout();
                }}
                className="text-xs font-medium text-red-700 hover:underline"
              >
                Revoke All
              </button>
            </div>
            <div className="divide-y divide-neutral-100">
              {sessions.map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Laptop className="w-4 h-4 text-neutral-500 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium text-neutral-900 truncate">
                        {s.deviceName} {s.isCurrent ? '(Current)' : ''}
                      </p>
                      <p className="text-[11px] text-neutral-400 tabular-nums">
                        IP: {s.ipAddress} · {new Date(s.lastActiveAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.revokeSession(s.id);
                        void loadSessions();
                      }}
                      className="p-1.5 text-neutral-400 hover:text-red-700"
                      aria-label="Revoke session"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
