import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, ArrowRight, KeyRound } from 'lucide-react';
import type { AuthTokensResponse, Department, Faculty, University } from '../../shared/types.ts';
import { api } from '../services/api.ts';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: 'login' | 'register' | 'reset' | 'claim_admin';
  universities: University[];
  faculties: Faculty[];
  departments: Department[];
  onClose: () => void;
  onAuthenticated: (auth: AuthTokensResponse, verificationCodePreview?: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  initialMode = 'register',
  universities,
  faculties,
  departments,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset' | 'claim_admin'>(initialMode);
  const [hasSuperAdmin, setHasSuperAdmin] = useState<boolean>(true);
  const [requiresPasscodeEnv, setRequiresPasscodeEnv] = useState<boolean>(false);

  // Form fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [universityId, setUniversityId] = useState(universities[0]?.id ?? 'uni_ui');
  const [facultyId, setFacultyId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [level, setLevel] = useState(200);
  const [passcode, setPasscode] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetPreview, setResetPreview] = useState<string | null>(null);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    api
      .getBootstrapStatus()
      .then((res) => {
        setHasSuperAdmin(res.hasSuperAdmin);
        setRequiresPasscodeEnv(res.requiresPasscodeEnv);
      })
      .catch(() => {});
  }, [isOpen]);

  const uniFaculties = faculties.filter((f) => f.universityId === universityId);
  const activeFacultyId = uniFaculties.some((f) => f.id === facultyId) ? facultyId : (uniFaculties[0]?.id ?? '');
  const facDepartments = departments.filter((d) => d.facultyId === activeFacultyId && d.universityId === universityId);
  const activeDeptId = facDepartments.some((d) => d.id === departmentId) ? departmentId : (facDepartments[0]?.id ?? '');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        onAuthenticated(res);
      } else if (mode === 'register') {
        const res = await api.register({
          email,
          displayName,
          handle: handle || undefined,
          password,
          universityId,
          facultyId: activeFacultyId,
          departmentId: activeDeptId,
          level,
        });
        onAuthenticated(
          res,
          res.verificationPreviewCode ??
            (res.emailDelivery && res.emailDelivery !== 'preview' ? 'SENT_VIA_EMAIL' : undefined),
        );
      } else if (mode === 'claim_admin') {
        const res = await api.claimAdmin({
          email,
          displayName,
          password,
          passcode: requiresPasscodeEnv ? passcode : undefined,
          universityId,
        });
        onAuthenticated(res);
      } else if (mode === 'reset') {
        if (resetStep === 'request') {
          const res = await api.requestPasswordReset(email);
          setResetPreview(res.resetPreviewCode ?? null);
          setInfo(res.message);
          setResetStep('confirm');
        } else {
          await api.confirmPasswordReset({ email, code: resetCode, newPassword: password });
          setInfo('Password updated. You can now sign in with your new password.');
          setMode('login');
          setResetStep('request');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-md bg-white border border-neutral-200 rounded-2xl p-6 shadow-xl my-8">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-neutral-200">
          <div>
            <h2 className="font-display text-xl font-bold text-neutral-950">
              {mode === 'register' && 'Join UniLink Campus'}
              {mode === 'login' && 'Sign in to UniLink'}
              {mode === 'reset' && 'Reset your password'}
              {mode === 'claim_admin' && 'Claim Super Administrator'}
            </h2>
            <p className="text-xs text-neutral-500 mt-1">
              {mode === 'register' && 'Connect with your university, faculty, and department.'}
              {mode === 'login' && 'Access your feed, messages, library, and marketplace.'}
              {mode === 'reset' && 'Recover your student account securely.'}
              {mode === 'claim_admin' && 'First-run platform setup for university administration.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 hover:text-neutral-950"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg mt-4">
          <button
            type="button"
            onClick={() => { setMode('register'); setError(''); setInfo(''); }}
            className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'register' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600 hover:text-neutral-950'
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => { setMode('login'); setError(''); setInfo(''); }}
            className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              mode === 'login' ? 'bg-white text-neutral-950 shadow-sm' : 'text-neutral-600 hover:text-neutral-950'
            }`}
          >
            Sign In
          </button>
          {(!hasSuperAdmin || requiresPasscodeEnv) && (
            <button
              type="button"
              onClick={() => { setMode('claim_admin'); setError(''); setInfo(''); }}
              className={`flex-1 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'claim_admin' ? 'bg-white text-emerald-800 shadow-sm' : 'text-neutral-600 hover:text-neutral-950'
              }`}
            >
              Admin Setup
            </button>
          )}
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            {error}
          </div>
        )}
        {info && (
          <div className="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
            {info}
            {resetPreview && (
              <p className="mt-1 font-mono font-semibold">Recovery code: {resetPreview}</p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {(mode === 'register' || mode === 'claim_admin') && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Full Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Damilola Adeyemi"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          )}

          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Handle (optional)</label>
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="damilola_ui"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1">University or Personal Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@stu.ui.edu.ng"
              className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
          </div>

          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">University</label>
                <select
                  value={universityId}
                  onChange={(e) => {
                    setUniversityId(e.target.value);
                    setFacultyId('');
                    setDepartmentId('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.shortName})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Faculty</label>
                  <select
                    value={activeFacultyId}
                    onChange={(e) => {
                      setFacultyId(e.target.value);
                      setDepartmentId('');
                    }}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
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
                    value={activeDeptId}
                    onChange={(e) => setDepartmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  >
                    {facDepartments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Academic Level</label>
                <select
                  value={level}
                  onChange={(e) => setLevel(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {[100, 200, 300, 400, 500, 600].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl} Level
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {mode === 'claim_admin' && (
            <>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Primary University</label>
                <select
                  value={universityId}
                  onChange={(e) => setUniversityId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {universities.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              {requiresPasscodeEnv && (
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Admin Passcode</label>
                  <input
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Server ADMIN_PASSCODE"
                    className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  />
                </div>
              )}
            </>
          )}

          {mode === 'reset' && resetStep === 'confirm' && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">6-Digit Recovery Code</label>
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="123456"
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          )}

          {(mode !== 'reset' || resetStep === 'confirm') && (
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                {mode === 'reset' ? 'New Password (8+ chars)' : 'Password (8+ chars)'}
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-700"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-colors"
          >
            {mode === 'claim_admin' && <ShieldCheck className="w-4 h-4" />}
            {mode === 'reset' && <KeyRound className="w-4 h-4" />}
            <span>
              {loading
                ? 'Processing...'
                : mode === 'register'
                ? 'Create Student Account'
                : mode === 'login'
                ? 'Sign In'
                : mode === 'claim_admin'
                ? 'Claim Super Admin'
                : resetStep === 'request'
                ? 'Send Recovery Code'
                : 'Confirm New Password'}
            </span>
            {!loading && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>

        {mode === 'login' && (
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setResetStep('request');
                setError('');
              }}
              className="text-xs font-medium text-emerald-800 hover:underline"
            >
              Forgot your password?
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
