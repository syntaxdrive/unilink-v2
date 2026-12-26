import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Camera,
  ExternalLink,
  Globe,
  Laptop,
  Link2,
  LogOut,
  MapPin,
  Plus,
  Shield,
  Trash2,
} from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  CertificationItem,
  DeviceSessionView,
  ProfileVisibility,
  SocialLinkItem,
  SocialPlatform,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { appStore, useAppStore } from '../store/appStore.ts';
import { Avatar, ResilientImage } from './Avatar.tsx';

interface ProfileViewProps {
  currentUser: AuthenticatedSessionUser | null;
  verificationCodePreview?: string | null;
  onUserUpdated: (user: AuthenticatedSessionUser) => void;
  onLogout: () => void;
  onRequireAuth: () => void;
}

const SOCIAL_PLATFORMS: Array<{ value: SocialPlatform; label: string; placeholder: string }> = [
  { value: 'linkedin', label: 'LinkedIn', placeholder: 'https://linkedin.com/in/username' },
  { value: 'github', label: 'GitHub', placeholder: 'https://github.com/username' },
  { value: 'x', label: 'X / Twitter', placeholder: 'https://x.com/username' },
  { value: 'portfolio', label: 'Portfolio / Website', placeholder: 'https://yourname.dev' },
  { value: 'instagram', label: 'Instagram', placeholder: 'https://instagram.com/username' },
  { value: 'youtube', label: 'YouTube', placeholder: 'https://youtube.com/@channel' },
  { value: 'other', label: 'Other Link', placeholder: 'https://example.com' },
];

function getPlatformLabel(platform: SocialPlatform): string {
  return SOCIAL_PLATFORMS.find((p) => p.value === platform)?.label ?? 'Link';
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  verificationCodePreview,
  onUserUpdated,
  onLogout,
  onRequireAuth,
}) => {
  const faculties = useAppStore((s) => s.faculties);
  const departments = useAppStore((s) => s.departments);

  const [displayName, setDisplayName] = useState(currentUser?.displayName ?? '');
  const [headline, setHeadline] = useState(currentUser?.headline ?? '');
  const [pronouns, setPronouns] = useState(currentUser?.pronouns ?? '');
  const [location, setLocation] = useState(currentUser?.location ?? '');
  const [bio, setBio] = useState(currentUser?.bio ?? '');
  const [facultyId, setFacultyId] = useState(currentUser?.facultyId ?? '');
  const [departmentId, setDepartmentId] = useState(currentUser?.departmentId ?? '');
  const [departmentCustom, setDepartmentCustom] = useState(currentUser?.departmentCustom ?? '');
  const [level, setLevel] = useState(currentUser?.level ?? 200);
  const [interestsText, setInterestsText] = useState((currentUser?.interests ?? []).join(', '));
  const [skillsText, setSkillsText] = useState((currentUser?.skills ?? []).join(', '));
  const [socialLinks, setSocialLinks] = useState<SocialLinkItem[]>(currentUser?.socialLinks ?? []);
  const [certifications, setCertifications] = useState<CertificationItem[]>(currentUser?.certifications ?? []);
  const [visibility, setVisibility] = useState<ProfileVisibility>(currentUser?.visibility ?? 'public');

  // Inline add controls for social links & certifications
  const [newPlatform, setNewPlatform] = useState<SocialPlatform>('linkedin');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const [newCertTitle, setNewCertTitle] = useState('');
  const [newCertIssuer, setNewCertIssuer] = useState('');
  const [newCertYear, setNewCertYear] = useState(String(new Date().getFullYear()));
  const [newCertUrl, setNewCertUrl] = useState('');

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
    setHeadline(currentUser.headline ?? '');
    setPronouns(currentUser.pronouns ?? '');
    setLocation(currentUser.location ?? '');
    setBio(currentUser.bio);
    setFacultyId(currentUser.facultyId);
    setDepartmentId(currentUser.departmentId);
    setDepartmentCustom(currentUser.departmentCustom ?? '');
    setLevel(currentUser.level);
    setInterestsText(currentUser.interests.join(', '));
    setSkillsText((currentUser.skills ?? []).join(', '));
    setSocialLinks(currentUser.socialLinks ?? []);
    setCertifications(currentUser.certifications ?? []);
    setVisibility(currentUser.visibility);
  }, [currentUser]);

  const uniFaculties = useMemo(
    () => (currentUser ? faculties.filter((f) => f.universityId === currentUser.universityId) : []),
    [faculties, currentUser],
  );
  const filteredDepartments = useMemo(() => {
    if (!currentUser) return [];
    return departments.filter(
      (d) => d.universityId === currentUser.universityId && (!facultyId || d.facultyId === facultyId),
    );
  }, [departments, currentUser, facultyId]);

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

  const handleAddSocialLink = () => {
    const raw = newLinkUrl.trim();
    if (!raw) return;
    const normalized = !/^https?:\/\//i.test(raw) && raw.includes('.') ? `https://${raw}` : raw;
    if (!/^https?:\/\//i.test(normalized)) {
      appStore.toast('Enter a valid website URL (e.g. https://github.com/you).', 'error');
      return;
    }
    if (socialLinks.length >= 8) {
      appStore.toast('You can add up to 8 social links.', 'error');
      return;
    }
    setSocialLinks((prev) => [
      ...prev,
      {
        platform: newPlatform,
        label: newLinkLabel.trim() || undefined,
        url: normalized,
      },
    ]);
    setNewLinkLabel('');
    setNewLinkUrl('');
  };

  const handleAddCertification = () => {
    const title = newCertTitle.trim();
    const issuer = newCertIssuer.trim();
    if (!title || !issuer) {
      appStore.toast('Enter both certification title and issuer.', 'error');
      return;
    }
    if (certifications.length >= 12) {
      appStore.toast('You can add up to 12 certifications.', 'error');
      return;
    }
    const rawUrl = newCertUrl.trim();
    const normalizedUrl =
      rawUrl && !/^https?:\/\//i.test(rawUrl) && rawUrl.includes('.') ? `https://${rawUrl}` : rawUrl;
    setCertifications((prev) => [
      ...prev,
      {
        id: `cert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
        issuer,
        year: newCertYear.trim() || String(new Date().getFullYear()),
        credentialUrl: normalizedUrl && /^https?:\/\//i.test(normalizedUrl) ? normalizedUrl : undefined,
      },
    ]);
    setNewCertTitle('');
    setNewCertIssuer('');
    setNewCertUrl('');
  };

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
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.updateProfile({
        displayName,
        headline,
        pronouns,
        location,
        bio,
        facultyId: facultyId || undefined,
        departmentId: departmentId || undefined,
        departmentCustom: departmentCustom.trim(),
        level,
        interests,
        skills,
        socialLinks,
        certifications,
        visibility,
      });
      onUserUpdated(res.user);
      setNotice('Profile saved.');
      appStore.toast('Profile updated.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save profile.';
      setError(msg);
      appStore.toast(msg, 'error');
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
            className="w-full h-36 sm:h-40 object-cover border-b border-neutral-200"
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

        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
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
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-xl font-bold text-neutral-950">{currentUser.displayName}</h1>
                  {currentUser.verificationStatus === 'verified' && (
                    <BadgeCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                  )}
                  {currentUser.pronouns && (
                    <span className="text-xs text-neutral-500">({currentUser.pronouns})</span>
                  )}
                </div>
                {currentUser.headline && (
                  <p className="text-sm font-medium text-neutral-800 mt-0.5">{currentUser.headline}</p>
                )}
                <p className="text-xs text-neutral-500 mt-0.5">
                  @{currentUser.handle} · {currentUser.universityName} · {currentUser.departmentName} · {currentUser.level}L
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600 mt-1 tabular-nums">
                  <span>
                    Role: <span className="font-semibold capitalize">{currentUser.role.replace('_', ' ')}</span>
                  </span>
                  <span>
                    {currentUser.followerCount} followers · {currentUser.followingCount} following
                  </span>
                  {currentUser.location && (
                    <span className="inline-flex items-center gap-1 text-neutral-500">
                      <MapPin className="w-3.5 h-3.5" />
                      {currentUser.location}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 border border-neutral-300 text-neutral-800 text-xs font-semibold rounded-xl hover:bg-neutral-50 self-start shrink-0"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>

          {/* Live preview of Social Links, Skills & Certifications */}
          {((currentUser.socialLinks?.length ?? 0) > 0 ||
            (currentUser.skills?.length ?? 0) > 0 ||
            (currentUser.certifications?.length ?? 0) > 0) && (
            <div className="pt-4 border-t border-neutral-100 space-y-3">
              {currentUser.socialLinks && currentUser.socialLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {currentUser.socialLinks.map((link, idx) => (
                    <a
                      key={`${link.platform}-${idx}`}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-50 hover:bg-emerald-50 border border-neutral-200 hover:border-emerald-700 text-xs font-medium text-neutral-800 rounded-lg transition-colors"
                    >
                      <Globe className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                      <span>{link.label || getPlatformLabel(link.platform)}</span>
                      <ExternalLink className="w-3 h-3 text-neutral-400" />
                    </a>
                  ))}
                </div>
              )}

              {currentUser.skills && currentUser.skills.length > 0 && (
                <p className="text-xs text-neutral-600">
                  <span className="font-semibold text-neutral-800">Skills:</span>{' '}
                  {currentUser.skills.join(' · ')}
                </p>
              )}

              {currentUser.certifications && currentUser.certifications.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {currentUser.certifications.map((cert) => (
                    <div
                      key={cert.id}
                      className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 flex items-start gap-2.5"
                    >
                      <Award className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-neutral-950 truncate">{cert.title}</p>
                        <p className="text-[11px] text-neutral-500 tabular-nums">
                          {cert.issuer} · {cert.year}
                        </p>
                        {cert.credentialUrl && (
                          <a
                            href={cert.credentialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 hover:underline mt-0.5"
                          >
                            <span>View credential</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {error && <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Edit Profile Form */}
        <form onSubmit={handleSaveProfile} className="lg:col-span-7 bg-white border border-neutral-200 rounded-2xl p-5 space-y-5">
          <div>
            <h2 className="font-display text-base font-bold text-neutral-950">Academic & Professional Profile</h2>
            <p className="text-xs text-neutral-500 mt-0.5">
              Customize your department, headline, social links, skills, and certifications. Click <strong>Save Changes</strong> when done.
            </p>
          </div>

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
              <label className="block text-xs font-medium text-neutral-700 mb-1">Headline / Role</label>
              <input
                type="text"
                maxLength={120}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="e.g. Software Builder · Course Rep"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Pronouns</label>
              <input
                type="text"
                maxLength={32}
                value={pronouns}
                onChange={(e) => setPronouns(e.target.value)}
                placeholder="e.g. she/her, he/him"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">City / Campus Hall</label>
              <input
                type="text"
                maxLength={80}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Mellanby Hall, Ibadan"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
          </div>

          {/* Academic Details */}
          <div className="pt-3 border-t border-neutral-100 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Academic Details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Faculty</label>
                <select
                  value={facultyId}
                  onChange={(e) => {
                    const nextFac = e.target.value;
                    setFacultyId(nextFac);
                    const firstDept = departments.find(
                      (d) => d.universityId === currentUser.universityId && d.facultyId === nextFac,
                    );
                    if (firstDept) setDepartmentId(firstDept.id);
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                >
                  {uniFaculties.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Department</label>
                <select
                  value={departmentId}
                  onChange={(e) => {
                    setDepartmentId(e.target.value);
                    setDepartmentCustom('');
                  }}
                  className="w-full px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
                >
                  {filteredDepartments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Custom Department (optional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={departmentCustom}
                  onChange={(e) => setDepartmentCustom(e.target.value)}
                  placeholder="Type if your department isn't listed"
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
                  {[100, 200, 300, 400, 500, 600, 700].map((l) => (
                    <option key={l} value={l}>
                      {l} Level
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">Biography</label>
            <textarea
              rows={3}
              maxLength={500}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell peers what you study, build, or care about..."
              className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              <label className="block text-xs font-medium text-neutral-700 mb-1">Skills (comma-separated)</label>
              <input
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="Python, UI Design, Research"
                className="w-full px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
            </div>
          </div>

          {/* Social Links Manager */}
          <div className="pt-3 border-t border-neutral-100 space-y-3">
            <div className="flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-emerald-800" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Social & Portfolio Links</h3>
            </div>

            {socialLinks.length > 0 && (
              <div className="space-y-1.5">
                {socialLinks.map((link, idx) => (
                  <div
                    key={`${link.platform}-${link.url}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-neutral-900">
                        {link.label || getPlatformLabel(link.platform)}
                      </span>
                      <span className="text-neutral-500 ml-2 truncate inline-block max-w-[200px] sm:max-w-xs align-bottom">
                        {link.url}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSocialLinks((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-neutral-400 hover:text-red-700 shrink-0"
                      aria-label="Remove social link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as SocialPlatform)}
                className="sm:col-span-3 px-2.5 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
              >
                {SOCIAL_PLATFORMS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newLinkLabel}
                onChange={(e) => setNewLinkLabel(e.target.value)}
                placeholder="Label (optional)"
                className="sm:col-span-3 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <input
                type="text"
                value={newLinkUrl}
                onChange={(e) => setNewLinkUrl(e.target.value)}
                placeholder={SOCIAL_PLATFORMS.find((p) => p.value === newPlatform)?.placeholder}
                className="sm:col-span-4 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <button
                type="button"
                onClick={handleAddSocialLink}
                className="sm:col-span-2 min-h-[36px] inline-flex items-center justify-center gap-1 px-3 py-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* Certifications Manager */}
          <div className="pt-3 border-t border-neutral-100 space-y-3">
            <div className="flex items-center gap-1.5">
              <Award className="w-4 h-4 text-emerald-800" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">Certifications & Credentials</h3>
            </div>

            {certifications.length > 0 && (
              <div className="space-y-1.5">
                {certifications.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-neutral-50 border border-neutral-200 rounded-xl text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-neutral-900 truncate">{cert.title}</p>
                      <p className="text-[11px] text-neutral-500 tabular-nums">
                        {cert.issuer} · {cert.year}
                        {cert.credentialUrl ? ' · Verified link attached' : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCertifications((prev) => prev.filter((c) => c.id !== cert.id))}
                      className="p-1 text-neutral-400 hover:text-red-700 shrink-0"
                      aria-label="Remove certification"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newCertTitle}
                onChange={(e) => setNewCertTitle(e.target.value)}
                placeholder="Certificate title (e.g. AWS Cloud Practitioner)"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <input
                type="text"
                value={newCertIssuer}
                onChange={(e) => setNewCertIssuer(e.target.value)}
                placeholder="Issuer (e.g. Coursera, Google, AWS)"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <input
                type="text"
                value={newCertYear}
                onChange={(e) => setNewCertYear(e.target.value)}
                placeholder="Year (e.g. 2026)"
                className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newCertUrl}
                  onChange={(e) => setNewCertUrl(e.target.value)}
                  placeholder="Credential URL (optional)"
                  className="flex-1 min-w-0 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
                />
                <button
                  type="button"
                  onClick={handleAddCertification}
                  className="min-h-[36px] inline-flex items-center gap-1 px-3 py-2 bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-neutral-100">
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
            className="min-h-[42px] px-6 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl"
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
