import { HardDrive, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { formatDriveBytes, type DriveConnectionState } from '../lib/googleDrive';

interface GoogleDriveConnectCardProps {
  theme: 'faculty' | 'admin';
  connection: DriveConnectionState | null;
  connecting: boolean;
  refreshing?: boolean;
  error?: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onRefresh?: () => void;
  heading?: string;
  description?: string;
}

function GoogleLogoSvg() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="w-4 h-4 shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

export function GoogleSignInButton({
  onClick,
  loading,
  label = 'Sign in with Google',
  theme,
}: {
  onClick: () => void;
  loading: boolean;
  label?: string;
  theme: 'faculty' | 'admin';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={`inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-lg text-sm font-medium border transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
        theme === 'faculty'
          ? 'bg-white border-[#d8c4ae] text-[#3c2718] hover:bg-[#fffaf3] shadow-sm'
          : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50 shadow-sm'
      }`}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin text-slate-600" /> : <GoogleLogoSvg />}
      <span>{loading ? 'Connecting…' : label}</span>
    </button>
  );
}

export function GoogleDriveConnectCard({
  theme,
  connection,
  connecting,
  refreshing = false,
  error,
  onConnect,
  onDisconnect,
  onRefresh,
  heading = 'Google Drive Storage',
  description = 'Connect your Google Drive account to upload files up to 100 MB directly into a "CSE-C Class Files" folder and track your remaining free space.',
}: GoogleDriveConnectCardProps) {
  const isFaculty = theme === 'faculty';

  const cardClass = isFaculty
    ? 'bg-[#fffdf9] border-[#eadbc8] text-[#3e2719]'
    : 'bg-[#0f182a] border-slate-800 text-slate-100';

  const mutedClass = isFaculty ? 'text-[#7c5b43]' : 'text-slate-400';
  const iconWrapClass = isFaculty
    ? 'bg-[#fef3c7] text-[#9a3412]'
    : 'bg-sky-500/15 text-sky-400';
  const trackClass = isFaculty ? 'bg-[#f1e5d6]' : 'bg-slate-800';
  const subtleBtnClass = isFaculty
    ? 'text-[#6c4f37] bg-[#f6ecdf] hover:bg-[#ecdcc7]'
    : 'text-slate-200 bg-slate-800 hover:bg-slate-700';

  if (!connection) {
    return (
      <div className={`rounded-xl border p-5 ${cardClass}`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconWrapClass}`}
            >
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold">{heading}</h2>
              <p className={`text-xs mt-0.5 leading-relaxed max-w-2xl ${mutedClass}`}>
                {description}
              </p>
              {error && (
                <p
                  className={`text-xs mt-2.5 leading-relaxed rounded-lg px-3 py-2 border ${
                    isFaculty
                      ? 'text-[#9a3412] bg-[#fdeee9] border-[#f2c6b4]'
                      : 'text-red-200 bg-red-950/50 border-red-800/60'
                  }`}
                >
                  {error}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 self-start md:self-center">
            <GoogleSignInButton
              onClick={onConnect}
              loading={connecting}
              label="Sign in with Google"
              theme={theme}
            />
          </div>
        </div>
      </div>
    );
  }

  const { account, quota } = connection;
  const barColor =
    quota.percentUsed >= 90
      ? isFaculty
        ? 'bg-[#c2410c]'
        : 'bg-red-500'
      : quota.percentUsed >= 70
        ? isFaculty
          ? 'bg-[#d97706]'
          : 'bg-amber-400'
        : isFaculty
          ? 'bg-[#b45309]'
          : 'bg-sky-400';

  const statusTone =
    quota.percentUsed >= 90
      ? isFaculty
        ? 'text-[#9a3412]'
        : 'text-red-400'
      : quota.percentUsed >= 70
        ? isFaculty
          ? 'text-[#b45309]'
          : 'text-amber-400'
        : isFaculty
          ? 'text-[#4d7c0f]'
          : 'text-emerald-400';

  const statusLabel =
    quota.percentUsed >= 90 ? 'Near Limit' : quota.percentUsed >= 70 ? 'Getting Full' : 'Connected';

  return (
    <div className={`rounded-xl border p-5 ${cardClass}`}>
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <HardDrive
                className={`w-4 h-4 shrink-0 ${isFaculty ? 'text-[#b45309]' : 'text-sky-400'}`}
              />
              <h2 className="font-display text-sm font-semibold truncate">{heading}</h2>
              <span className={`text-xs font-medium ${statusTone}`}>{statusLabel}</span>
            </div>
            {quota.limitBytes > 0 && (
              <p className={`text-xs font-mono-tabular whitespace-nowrap ${mutedClass}`}>
                <span className={isFaculty ? 'font-semibold text-[#3e2719]' : 'font-semibold text-white'}>
                  {formatDriveBytes(quota.remainingBytes)}
                </span>{' '}
                left of {formatDriveBytes(quota.limitBytes)}
              </p>
            )}
          </div>

          <p className={`text-xs mt-1 truncate ${mutedClass}`}>
            {account.displayName}
            {account.email && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-tabular">{account.email}</span>
              </>
            )}
          </p>

          {quota.limitBytes > 0 && (
            <div className={`mt-3 h-2 rounded-full overflow-hidden ${trackClass}`}>
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${Math.max(quota.usageBytes > 0 ? 1 : 0, quota.percentUsed)}%` }}
              />
            </div>
          )}

          <p className={`mt-2 text-xs tabular-nums ${mutedClass}`}>
            {formatDriveBytes(quota.usageBytes)} used overall ({formatDriveBytes(quota.usageInDriveBytes)} in Drive)
            {quota.limitBytes > 0 && ` · ${quota.percentUsed.toFixed(1)}% full`}
          </p>

          {error && (
            <p
              className={`text-xs mt-2.5 leading-relaxed rounded-lg px-3 py-2 border ${
                isFaculty
                  ? 'text-[#9a3412] bg-[#fdeee9] border-[#f2c6b4]'
                  : 'text-red-200 bg-red-950/50 border-red-800/60'
              }`}
            >
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${subtleBtnClass}`}
              title="Refresh Drive storage"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )}
          <button
            type="button"
            onClick={onConnect}
            disabled={connecting}
            className={`px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${subtleBtnClass}`}
          >
            {connecting ? 'Switching…' : 'Switch'}
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${subtleBtnClass}`}
            aria-label="Disconnect Google Drive"
          >
            <LogOut className="w-3.5 h-3.5" />
            Disconnect
          </button>
        </div>
      </div>
    </div>
  );
}
