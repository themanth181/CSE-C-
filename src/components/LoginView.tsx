import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Shield,
  UserCheck,
  X,
} from 'lucide-react';
import { loginAdminApi, loginStudentApi, verifyFacultyApi } from '../lib/authApi';
import { findFacultyByDisplayId, logAudit, recordStudentLogin } from '../lib/db';
import { validateStudentRollNo, type PortalRoute, type SessionState } from '../lib/types';

interface LoginViewProps {
  mode: 'student' | 'faculty' | 'admin';
  onBack: () => void;
  onSwitch: (route: PortalRoute) => void;
  onAuthenticated: (session: SessionState) => void;
}

/**
 * Architectural CSE-C background pattern rendered cleanly behind every login section
 * as explicitly requested by the user.
 */
function CsecBackgroundPattern({ color, bg }: { color: string; bg: string }) {
  const svgPattern = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">
      <text x="16" y="74" transform="rotate(-14 120 80)" font-family="Outfit, system-ui, sans-serif" font-weight="700" font-size="38" letter-spacing="4" fill="${color}">CSE-C</text>
      <text x="132" y="142" transform="rotate(-14 120 80)" font-family="Outfit, system-ui, sans-serif" font-weight="600" font-size="22" letter-spacing="3" fill="${color}">CSE-C</text>
    </svg>`,
  );

  return (
    <div
      className="fixed inset-0 pointer-events-none"
      style={{
        backgroundColor: bg,
        backgroundImage: `url("data:image/svg+xml,${svgPattern}")`,
        backgroundRepeat: 'repeat',
      }}
      aria-hidden="true"
    />
  );
}

export function LoginView({ mode, onBack, onSwitch, onAuthenticated }: LoginViewProps) {
  const [rollNo, setRollNo] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const rollCheck = validateStudentRollNo(rollNo);

  const isStudent = mode === 'student';
  const isFaculty = mode === 'faculty';
  const isAdmin = mode === 'admin';

  // Section-specific color systems (Faculty uses strictly warm light colors with zero dark colors)
  const palette = isFaculty
    ? {
        bg: '#fcf7f0',
        patternColor: 'rgba(180, 83, 9, 0.085)',
        card: 'bg-[#fffdf9] border-[#eadbc8] text-[#3b2618] shadow-[0_24px_64px_-24px_rgba(146,64,14,0.18)]',
        muted: 'text-[#735743]',
        label: 'text-[#5b3d27]',
        input:
          'bg-[#fffaf2] border-[#e2cfba] text-[#3b2618] placeholder-[#ab8f78] focus:border-[#b45309] focus:ring-[#b45309]/20',
        button: 'bg-[#b45309] hover:bg-[#9a3412] text-[#fffdf9]',
        iconWrap: 'bg-[#fef3c7] text-[#9a3412]',
        link: 'text-[#9a3412] hover:text-[#7c2d12]',
        divider: 'border-[#efe4d6]',
        topText: 'text-[#5b3d27] hover:text-[#3b2618]',
        switchActive: 'bg-[#fef3c7] text-[#9a3412]',
        switchIdle: 'text-[#735743] hover:text-[#3b2618]',
        errorBox: 'bg-[#fff1eb] border-[#f2c6b4] text-[#9a3412]',
      }
    : isAdmin
      ? {
          bg: '#091120',
          patternColor: 'rgba(56, 189, 248, 0.09)',
          card: 'bg-[#0f182a] border-slate-700/80 text-slate-100 shadow-[0_24px_64px_-20px_rgba(2,6,23,0.72)]',
          muted: 'text-slate-400',
          label: 'text-slate-200',
          input:
            'bg-[#0a1220] border-slate-700 text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:ring-sky-400/20',
          button: 'bg-sky-500 hover:bg-sky-400 text-slate-950',
          iconWrap: 'bg-sky-500/15 text-sky-400',
          link: 'text-sky-400 hover:text-sky-300',
          divider: 'border-slate-800',
          topText: 'text-slate-300 hover:text-white',
          switchActive: 'bg-sky-500/20 text-sky-300',
          switchIdle: 'text-slate-400 hover:text-slate-200',
          errorBox: 'bg-red-950/60 border-red-800/70 text-red-200',
        }
      : {
          bg: '#f4f7fb',
          patternColor: 'rgba(30, 58, 138, 0.075)',
          card: 'bg-white border-slate-200 text-slate-900 shadow-[0_24px_64px_-24px_rgba(15,23,42,0.12)]',
          muted: 'text-slate-500',
          label: 'text-slate-700',
          input:
            'bg-slate-50/70 border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-700 focus:ring-blue-700/15',
          button: 'bg-blue-800 hover:bg-blue-900 text-white',
          iconWrap: 'bg-blue-50 text-blue-800',
          link: 'text-blue-800 hover:text-blue-950',
          divider: 'border-slate-200',
          topText: 'text-slate-600 hover:text-slate-900',
          switchActive: 'bg-blue-50 text-blue-800',
          switchIdle: 'text-slate-500 hover:text-slate-900',
          errorBox: 'bg-red-50 border-red-200 text-red-800',
        };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      if (isStudent) {
        if (!rollCheck.valid || !rollCheck.batch) {
          setError(
            'Enter a valid College ID: 10–12 letters/numbers, starting with 23X, 24X, or 25X, and ending with a digit.',
          );
          return;
        }
        const session = await loginStudentApi(rollCheck.normalized);
        const loginCount = await recordStudentLogin(rollCheck.normalized, rollCheck.batch);
        await logAudit({
          actorRole: 'student',
          actorId: rollCheck.normalized,
          actorName: rollCheck.normalized,
          action: 'Student signed in',
          details: `Roll prefix ${rollCheck.batch} · Login #${loginCount}`,
        });
        onAuthenticated({ ...session, loginCount });
        return;
      }

      if (isFaculty) {
        if (!username.trim() || !password) {
          setError('Please enter both your Faculty ID and password.');
          return;
        }
        const facultyRecord = await findFacultyByDisplayId(username.trim());
        if (!facultyRecord) {
          setError('No faculty account found for that ID. Ask the CSE-C Admin to add your ID.');
          return;
        }
        const session = await verifyFacultyApi({
          password,
          passwordHash: facultyRecord.passwordHash,
          passwordSalt: facultyRecord.passwordSalt,
          facultyId: facultyRecord.facultyId,
          displayId: facultyRecord.displayId,
          name: facultyRecord.name,
          subject: facultyRecord.subject,
          active: facultyRecord.active,
        });
        await logAudit({
          actorRole: 'faculty',
          actorId: facultyRecord.facultyId,
          actorName: facultyRecord.name,
          action: 'Faculty signed in',
          details: `ID: ${facultyRecord.displayId}`,
        });
        onAuthenticated(session);
        return;
      }

      // Admin login
      if (!username.trim() || !password) {
        setError('Please enter the Admin username and password.');
        return;
      }
      const session = await loginAdminApi(username.trim(), password);
      await logAudit({
        actorRole: 'admin',
        actorId: session.userId,
        actorName: session.displayName,
        action: 'Admin signed in',
        details: 'CSE-C Management Console',
      });
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative min-h-screen w-full flex flex-col">
      <CsecBackgroundPattern color={palette.patternColor} bg={palette.bg} />

      <header className="relative z-10 flex items-center justify-between gap-4 px-6 md:px-10 py-5">
        <button
          type="button"
          onClick={onBack}
          className={`inline-flex items-center gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${palette.topText}`}
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        <div className="flex items-center gap-1 text-xs font-medium">
          {(
            [
              { id: 'student', route: 'student-login', label: 'Student' },
              { id: 'faculty', route: 'faculty-login', label: 'Faculty' },
              { id: 'admin', route: 'admin-login', label: 'Admin' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setError('');
                onSwitch(item.route);
              }}
              className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mode === item.id ? palette.switchActive : palette.switchIdle
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-8">
        <div className={`w-full max-w-md rounded-2xl border p-8 ${palette.card}`}>
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-5 ${palette.iconWrap}`}>
            {isStudent ? (
              <BookOpen className="w-6 h-6" />
            ) : isFaculty ? (
              <UserCheck className="w-6 h-6" />
            ) : (
              <Shield className="w-6 h-6" />
            )}
          </div>

          <h1 className="font-display text-2xl font-semibold tracking-tight">
            {isStudent ? 'Student Sign In' : isFaculty ? 'Faculty Sign In' : 'Admin Console Sign In'}
          </h1>
          <p className={`mt-1.5 text-sm leading-relaxed ${palette.muted}`}>
            {isStudent
              ? 'Enter your CSE-C College ID to access forwarded files and faculty broadcasts. No password required.'
              : isFaculty
                ? 'Sign in with the Faculty ID and password assigned by the CSE-C administrator.'
                : 'Enter your permanent CSE-C administrator credentials to manage faculty access and class data.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
            {isStudent ? (
              <div>
                <label htmlFor="student-roll" className={`block text-xs font-semibold mb-2 ${palette.label}`}>
                  College ID (Roll Number)
                </label>
                <input
                  id="student-roll"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  maxLength={12}
                  value={rollNo}
                  onChange={(e) => {
                    setRollNo(e.target.value.toUpperCase().replace(/\s+/g, ''));
                    if (error) setError('');
                  }}
                  placeholder="e.g. 23X51A0501"
                  className={`w-full px-4 py-3 text-base font-mono-tabular tracking-wider rounded-xl border outline-none focus:ring-2 transition-colors ${palette.input}`}
                />

                {/* Real-time College ID rule checklist */}
                <div className={`mt-4 pt-4 border-t grid grid-cols-2 gap-2 text-xs ${palette.divider}`}>
                  {[
                    { ok: rollCheck.checks.length, label: '10 to 12 characters' },
                    { ok: rollCheck.checks.prefix, label: 'Starts with 23X / 24X / 25X' },
                    { ok: rollCheck.checks.endsWithDigit, label: 'Ends with a digit' },
                    { ok: rollCheck.checks.alphanumeric, label: 'Letters & numbers only' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className={`flex items-center gap-1.5 ${
                        item.ok ? 'text-emerald-700 font-medium' : palette.muted
                      }`}
                    >
                      {item.ok ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <X className="w-3.5 h-3.5 opacity-45 shrink-0" />
                      )}
                      <span>{item.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="login-username" className={`block text-xs font-semibold mb-2 ${palette.label}`}>
                    {isFaculty ? 'Faculty ID' : 'Admin Username'}
                  </label>
                  <input
                    id="login-username"
                    type="text"
                    autoFocus
                    autoComplete="username"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError('');
                    }}
                    placeholder={isFaculty ? 'Enter assigned Faculty ID' : 'CSE-C'}
                    className={`w-full px-4 py-3 text-sm font-mono-tabular rounded-xl border outline-none focus:ring-2 transition-colors ${palette.input}`}
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className={`block text-xs font-semibold mb-2 ${palette.label}`}>
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="Enter password"
                      className={`w-full pl-4 pr-11 py-3 text-sm rounded-xl border outline-none focus:ring-2 transition-colors ${palette.input}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      className={`absolute right-3 top-1/2 -translate-y-1/2 p-1 cursor-pointer ${palette.muted}`}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className={`text-xs leading-relaxed px-3.5 py-2.5 rounded-lg border ${palette.errorBox}`}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className={`w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold rounded-xl transition-colors cursor-pointer disabled:opacity-60 ${palette.button}`}
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  {isStudent
                    ? 'Enter Student Portal'
                    : isFaculty
                      ? 'Enter Faculty Portal'
                      : 'Open Admin Console'}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {isStudent && (
            <p className={`mt-5 text-xs text-center ${palette.muted}`}>
              Example formats:{' '}
              <button
                type="button"
                onClick={() => setRollNo('23X51A0501')}
                className={`font-mono-tabular underline cursor-pointer ${palette.link}`}
              >
                23X51A0501
              </button>
              <span aria-hidden="true"> · </span>
              <button
                type="button"
                onClick={() => setRollNo('24X91A05B2')}
                className={`font-mono-tabular underline cursor-pointer ${palette.link}`}
              >
                24X91A05B2
              </button>
              <span aria-hidden="true"> · </span>
              <button
                type="button"
                onClick={() => setRollNo('25X51A050012')}
                className={`font-mono-tabular underline cursor-pointer ${palette.link}`}
              >
                25X51A050012
              </button>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
