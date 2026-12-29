import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  HardDrive,
  LayoutDashboard,
  Loader2,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { hashFacultyPasswordApi } from '../lib/authApi';
import {
  clearAllAuditLogs,
  createFacultyAccount,
  deleteAuditLog,
  deleteClassFile,
  deleteFacultyAccount,
  deleteMessage,
  saveDriveFileMetadata,
  subscribeAllFiles,
  subscribeAuditLogs,
  subscribeFaculty,
  subscribeMessages,
  subscribeStudents,
  updateFacultyAccount,
} from '../lib/db';
import {
  connectGoogleDrive,
  deleteGoogleDriveFile,
  disconnectGoogleDrive,
  DriveAuthError,
  extractDriveFileId,
  fetchDriveAccountAndQuota,
  getDriveAccessToken,
  initGoogleDriveAuth,
  isGoogleDriveUrl,
  uploadFileToGoogleDrive,
  type DriveConnectionState,
} from '../lib/googleDrive';
import {
  formatBytes,
  formatShortDate,
  formatTimestamp,
  type AuditLogRecord,
  type ClassFileRecord,
  type ClassMessageRecord,
  type FacultyRecord,
  type SessionState,
  type StudentRecord,
  type TargetBatch,
} from '../lib/types';
import { categoryLabel, FileTypeIcon } from './FileIcon';
import { FilePreviewModal } from './FilePreviewModal';
import { GoogleDriveConnectCard, GoogleSignInButton } from './GoogleDriveConnectCard';

interface AdminPortalProps {
  session: SessionState;
  onLogout: () => void;
}

type AdminSection = 'overview' | 'faculty' | 'files' | 'chat' | 'students' | 'storage' | 'logs';

const FIRESTORE_FREE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GiB Firebase Firestore free tier

function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function estimateJsonBytes(records: unknown[]): number {
  let total = 0;
  for (const r of records) {
    try {
      total += new TextEncoder().encode(JSON.stringify(r)).length + 128;
    } catch {
      total += 512;
    }
  }
  return total;
}

export function AdminPortal({ session, onLogout }: AdminPortalProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [facultyList, setFacultyList] = useState<FacultyRecord[]>([]);
  const [files, setFiles] = useState<ClassFileRecord[]>([]);
  const [messages, setMessages] = useState<ClassMessageRecord[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<ClassFileRecord | null>(null);

  // Add / Edit Faculty modal state
  const [facultyModalOpen, setFacultyModalOpen] = useState(false);
  const [editingFaculty, setEditingFaculty] = useState<FacultyRecord | null>(null);
  const [facName, setFacName] = useState('');
  const [facDisplayId, setFacDisplayId] = useState('');
  const [facSubject, setFacSubject] = useState('');
  const [facDesignation, setFacDesignation] = useState('Assistant Professor');
  const [facDepartment, setFacDepartment] = useState('Computer Science & Engineering');
  const [facPassword, setFacPassword] = useState('');
  const [facActive, setFacActive] = useState(true);
  const [showFacPassword, setShowFacPassword] = useState(false);
  const [facError, setFacError] = useState('');
  const [savingFaculty, setSavingFaculty] = useState(false);

  // Delete confirms
  const [deletingFaculty, setDeletingFaculty] = useState<FacultyRecord | null>(null);
  const [deletingFile, setDeletingFile] = useState<ClassFileRecord | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  // Admin Google Drive state (token kept strictly in memory)
  const [driveConn, setDriveConn] = useState<DriveConnectionState | null>(null);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveRefreshing, setDriveRefreshing] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Admin Upload modal (Google Drive)
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadName, setUploadName] = useState('');
  const [uploadSubject, setUploadSubject] = useState('Core CSE');
  const [uploadNote, setUploadNote] = useState('');
  const [uploadBatch, setUploadBatch] = useState<TargetBatch>('ALL');
  const [uploadForward, setUploadForward] = useState(true);
  const [uploadingDrive, setUploadingDrive] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast((curr) => (curr === text ? null : curr)), 4500);
  };

  useEffect(() => {
    const onErr = (label: string) => (err: Error) => {
      console.error(`AdminPortal failed to load ${label}:`, err);
      showToast(`Unable to load ${label}: ${err.message}`);
    };
    const u1 = subscribeFaculty(setFacultyList, onErr('faculty'));
    const u2 = subscribeAllFiles(setFiles, onErr('files'));
    const u3 = subscribeMessages(setMessages, onErr('messages'));
    const u4 = subscribeStudents(setStudents, onErr('students'));
    const u5 = subscribeAuditLogs(setLogs, onErr('activity logs'));
    const unsubDrive = initGoogleDriveAuth(
      (_user, token, existing) => {
        if (existing) {
          setDriveConn(existing);
        } else {
          void fetchDriveAccountAndQuota(token)
            .then(setDriveConn)
            .catch(() => setDriveConn(null));
        }
      },
      () => setDriveConn(null),
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      unsubDrive();
    };
  }, []);

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    setDriveError(null);
    try {
      const { connection } = await connectGoogleDrive();
      setDriveConn(connection);
      showToast(`Connected Admin Google Drive (${connection.account.email}).`);
    } catch (err) {
      if (!getDriveAccessToken()) {
        setDriveConn(null);
      }
      setDriveError(
        err instanceof Error
          ? err.message
          : 'Could not connect Google Drive. Please allow pop-ups and try again.',
      );
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleDisconnectDrive = async () => {
    await disconnectGoogleDrive();
    setDriveConn(null);
    setDriveError(null);
    showToast('Disconnected Google Drive.');
  };

  const handleRefreshDrive = async () => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveConn(null);
      return;
    }
    setDriveRefreshing(true);
    setDriveError(null);
    try {
      const updated = await fetchDriveAccountAndQuota(token);
      setDriveConn(updated);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveConn(null);
        setDriveError(err.message);
      } else {
        setDriveError(err instanceof Error ? err.message : 'Unable to refresh Drive storage.');
      }
    } finally {
      setDriveRefreshing(false);
    }
  };

  const handleAdminDriveUpload = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError('');
    if (!uploadFile) {
      setUploadError('Choose a file to upload.');
      return;
    }

    const token = getDriveAccessToken();
    if (!token) {
      setUploadError('Connect your Google Drive account first using Sign in with Google.');
      return;
    }
    setUploadingDrive(true);
    try {
      const finalName = uploadName.trim() || uploadFile.name;
      const uploaded = await uploadFileToGoogleDrive({
        accessToken: token,
        file: uploadFile,
        fileName: finalName,
      });
      const result = await saveDriveFileMetadata({
        fileName: finalName,
        sizeBytes: uploaded.sizeBytes,
        mimeType: uploaded.mimeType,
        viewUrl: uploaded.viewUrl,
        subject: uploadSubject.trim() || 'Core CSE',
        description: uploadNote,
        actorRole: 'admin',
        facultyId: session.userId,
        facultyName: session.displayName,
        forwardedToStudents: uploadForward,
        forwardNote: uploadNote,
        targetBatch: uploadBatch,
        existingFiles: files,
      });
      void fetchDriveAccountAndQuota(token).then(setDriveConn).catch(() => undefined);
      setUploadOpen(false);
      setUploadFile(null);
      setUploadName('');
      setUploadNote('');
      showToast(
        result.isDuplicate
          ? `Uploaded as duplicate "${result.fileName}" in your Drive.`
          : `Uploaded "${result.fileName}" to your Google Drive.`,
      );
    } catch (err) {
      if (err instanceof DriveAuthError) setDriveConn(null);
      setUploadError(err instanceof Error ? err.message : 'Upload to Google Drive failed.');
    } finally {
      setUploadingDrive(false);
    }
  };

  const openAddFaculty = () => {
    setEditingFaculty(null);
    setFacName('');
    setFacDisplayId('');
    setFacSubject('');
    setFacDesignation('Assistant Professor');
    setFacDepartment('Computer Science & Engineering');
    setFacPassword('');
    setFacActive(true);
    setFacError('');
    setShowFacPassword(false);
    setFacultyModalOpen(true);
  };

  const openEditFaculty = (f: FacultyRecord) => {
    setEditingFaculty(f);
    setFacName(f.name);
    setFacDisplayId(f.displayId);
    setFacSubject(f.subject);
    setFacDesignation(f.designation);
    setFacDepartment(f.department);
    setFacPassword('');
    setFacActive(f.active);
    setFacError('');
    setShowFacPassword(false);
    setFacultyModalOpen(true);
  };

  const handleFacultySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFacError('');
    if (!facName.trim() || !facDisplayId.trim()) {
      setFacError('Faculty Name and Faculty ID are required.');
      return;
    }
    if (!editingFaculty && facPassword.trim().length < 4) {
      setFacError('Password must be at least 4 characters long.');
      return;
    }
    if (editingFaculty && facPassword.trim().length > 0 && facPassword.trim().length < 4) {
      setFacError('New password must be at least 4 characters long.');
      return;
    }

    setSavingFaculty(true);
    try {
      if (!editingFaculty) {
        const { passwordHash, passwordSalt } = await hashFacultyPasswordApi(
          session.token,
          facPassword,
        );
        await createFacultyAccount({
          displayId: facDisplayId,
          name: facName,
          department: facDepartment,
          designation: facDesignation,
          subject: facSubject || 'Core CSE',
          passwordHash,
          passwordSalt,
          adminId: session.userId,
        });
        showToast(`Added faculty "${facName.trim()}" with ID "${facDisplayId.trim()}".`);
      } else {
        let passwordHash: string | undefined;
        let passwordSalt: string | undefined;
        if (facPassword.trim().length > 0) {
          const hashed = await hashFacultyPasswordApi(session.token, facPassword);
          passwordHash = hashed.passwordHash;
          passwordSalt = hashed.passwordSalt;
        }
        await updateFacultyAccount({
          facultyId: editingFaculty.facultyId,
          displayId: facDisplayId,
          name: facName,
          department: facDepartment,
          designation: facDesignation,
          subject: facSubject || editingFaculty.subject,
          active: facActive,
          passwordHash,
          passwordSalt,
          adminId: session.userId,
        });
        showToast(
          passwordHash
            ? `Updated "${facName.trim()}" and reset password.`
            : `Updated "${facName.trim()}".`,
        );
      }
      setFacultyModalOpen(false);
    } catch (err) {
      setFacError(err instanceof Error ? err.message : 'Unable to save faculty account.');
    } finally {
      setSavingFaculty(false);
    }
  };

  const handleToggleFacultyActive = async (f: FacultyRecord) => {
    await updateFacultyAccount({
      facultyId: f.facultyId,
      displayId: f.displayId,
      name: f.name,
      department: f.department,
      designation: f.designation,
      subject: f.subject,
      active: !f.active,
      adminId: session.userId,
    });
    showToast(`${f.name} is now ${!f.active ? 'active' : 'disabled'}.`);
  };

  const handleConfirmDeleteFaculty = async () => {
    if (!deletingFaculty) return;
    await deleteFacultyAccount(deletingFaculty, session.userId);
    showToast(`Removed faculty "${deletingFaculty.name}".`);
    setDeletingFaculty(null);
  };

  const handleConfirmDeleteFile = async () => {
    if (!deletingFile) return;
    try {
      let suffix = '';
      const token = getDriveAccessToken();
      const driveId =
        deletingFile.storageMode === 'external' ? extractDriveFileId(deletingFile.externalUrl) : null;
      if (token && driveId) {
        const res = await deleteGoogleDriveFile(token, driveId);
        suffix =
          res === 'deleted'
            ? ' (also removed from Google Drive)'
            : ' (removed from portal)';
        void fetchDriveAccountAndQuota(token).then(setDriveConn).catch(() => undefined);
      }
      await deleteClassFile({
        file: deletingFile,
        actorRole: 'admin',
        actorId: session.userId,
        actorName: session.displayName,
      });
      showToast(`Deleted "${deletingFile.fileName}"${suffix}.`);
      setDeletingFile(null);
    } catch (err) {
      if (err instanceof DriveAuthError) setDriveConn(null);
      showToast(err instanceof Error ? err.message : 'Unable to delete file.');
    }
  };

  const handleDeleteMsg = async (msg: ClassMessageRecord) => {
    await deleteMessage({
      message: msg,
      actorRole: 'admin',
      actorId: session.userId,
      actorName: session.displayName,
    });
    showToast('Deleted broadcast message.');
  };

  const handleDeleteLog = async (logId: string) => {
    setDeletingLogId(logId);
    try {
      await deleteAuditLog(logId);
      showToast('Deleted activity log entry.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete activity log entry.');
    } finally {
      setDeletingLogId(null);
    }
  };

  const handleConfirmClearLogs = async () => {
    setClearingLogs(true);
    try {
      const removed = await clearAllAuditLogs();
      setConfirmClearLogs(false);
      showToast(
        removed === 0
          ? 'Activity log is already empty.'
          : `Cleared ${removed} activity ${removed === 1 ? 'entry' : 'entries'}.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to clear activity logs.');
    } finally {
      setClearingLogs(false);
    }
  };

  const filteredFaculty = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return facultyList;
    return facultyList.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.displayId.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q),
    );
  }, [facultyList, searchQuery]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) =>
        f.fileName.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        f.facultyName.toLowerCase().includes(q),
    );
  }, [files, searchQuery]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) => s.rollNo.toLowerCase().includes(q) || s.batch.toLowerCase().includes(q));
  }, [students, searchQuery]);

  const navItems: {
    id: AdminSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number | string;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'faculty', label: 'Faculty IDs', icon: UserCheck, count: facultyList.length },
    { id: 'files', label: 'All Files', icon: FileText, count: files.length },
    { id: 'chat', label: 'Class Chat', icon: MessageSquare, count: messages.length },
    { id: 'students', label: 'Students', icon: GraduationCap, count: students.length },
    { id: 'storage', label: 'Storage', icon: HardDrive },
    { id: 'logs', label: 'Activity Log', icon: Activity, count: logs.length },
  ];

  const batchCounts = useMemo(() => {
    return {
      '23X': students.filter((s) => s.batch === '23X').length,
      '24X': students.filter((s) => s.batch === '24X').length,
      '25X': students.filter((s) => s.batch === '25X').length,
    };
  }, [students]);

  const totalStudentLogins = useMemo(
    () => students.reduce((sum, s) => sum + (s.loginCount || 0), 0),
    [students],
  );

  const storageStats = useMemo(() => {
    const directFiles = files.filter((f) => f.storageMode !== 'external' && f.sizeBytes > 0);
    const linkFiles = files.filter((f) => f.storageMode === 'external' || f.sizeBytes <= 0);

    let rawFileBytes = 0;
    let encodedFileBytes = 0;
    for (const f of directFiles) {
      rawFileBytes += f.sizeBytes;
      // Base64 expands binary data by ~4/3 plus Firestore chunk + metadata doc overhead
      const base64Bytes = Math.ceil(f.sizeBytes / 3) * 4;
      const chunkOverhead = (f.chunkCount || 1) * 350 + 650;
      encodedFileBytes += base64Bytes + chunkOverhead;
    }

    const linkMetadataBytes = linkFiles.length * 650;
    const chatBytes = estimateJsonBytes(messages);
    const accountBytes = estimateJsonBytes(facultyList) + estimateJsonBytes(students);
    const logBytes = estimateJsonBytes(logs);

    const overheadAndMetaBytes =
      Math.max(0, encodedFileBytes - rawFileBytes) +
      linkMetadataBytes +
      chatBytes +
      accountBytes +
      logBytes;
    const totalUsedBytes =
      encodedFileBytes + linkMetadataBytes + chatBytes + accountBytes + logBytes;
    const remainingBytes = Math.max(0, FIRESTORE_FREE_LIMIT_BYTES - totalUsedBytes);
    const pctUsed = Math.min(100, (totalUsedBytes / FIRESTORE_FREE_LIMIT_BYTES) * 100);
    const statusLabel =
      pctUsed >= 90 ? 'Near Limit' : pctUsed >= 70 ? 'Getting Full' : 'Healthy';
    const barColor =
      pctUsed >= 90 ? 'bg-red-500' : pctUsed >= 70 ? 'bg-amber-400' : 'bg-sky-400';
    const statusTone =
      pctUsed >= 90 ? 'text-red-400' : pctUsed >= 70 ? 'text-amber-400' : 'text-emerald-400';

    const largestFiles = [...directFiles]
      .sort((a, b) => b.sizeBytes - a.sizeBytes)
      .slice(0, 8);

    return {
      limitBytes: FIRESTORE_FREE_LIMIT_BYTES,
      rawFileBytes,
      encodedFileBytes,
      linkMetadataBytes,
      chatBytes,
      accountBytes,
      logBytes,
      overheadAndMetaBytes,
      totalUsedBytes,
      remainingBytes,
      pctUsed,
      statusLabel,
      barColor,
      statusTone,
      directFileCount: directFiles.length,
      linkFileCount: linkFiles.length,
      largestFiles,
    };
  }, [files, messages, facultyList, students, logs]);

  return (
    <div className="min-h-screen bg-[#080f1e] text-slate-100 flex flex-col lg:flex-row">
      {/* CSE Admin Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0b1324] border-b lg:border-b-0 lg:border-r border-slate-800/90 flex flex-col">
        <div className="px-6 py-5 border-b border-slate-800/80 flex items-center justify-between">
          <div>
            <span className="font-display text-lg font-bold tracking-tight text-white">
              CSE-C Admin
            </span>
            <span className="block text-xs text-sky-400 mt-0.5">Systems Console</span>
          </div>
        </div>

        <nav className="flex lg:flex-col gap-1 p-3 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  setSearchQuery('');
                }}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {typeof item.count === 'number' && (
                  <span className="text-xs font-mono-tabular text-slate-500">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mt-auto p-4 border-t border-slate-800/80 hidden lg:block">
          <div className="text-xs text-slate-400 mb-3">
            Signed in as{' '}
            <span className="font-mono-tabular font-semibold text-slate-200">{session.userId}</span>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Header */}
        <header className="px-6 md:px-10 py-4 border-b border-slate-800/80 flex items-center justify-between gap-4 bg-[#0a1222]">
          <div>
            <h1 className="font-display text-xl font-semibold text-white">
              {navItems.find((i) => i.id === section)?.label}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Computer Science &amp; Engineering · Class C Database Management
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={openAddFaculty}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Faculty
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-200 bg-slate-800 rounded-lg cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Out
            </button>
          </div>
        </header>

        <main className="flex-1 px-6 md:px-10 py-8 space-y-8 overflow-y-auto">
          {toast && (
            <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-emerald-950/70 border border-emerald-700/60 text-sm text-emerald-200">
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="p-1 rounded hover:bg-emerald-900/50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {section === 'overview' && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
                {[
                  { label: 'Faculty IDs', value: facultyList.length, tone: 'text-sky-400' },
                  {
                    label: 'Active Faculty',
                    value: facultyList.filter((f) => f.active).length,
                    tone: 'text-emerald-400',
                  },
                  { label: 'Total Files', value: files.length, tone: 'text-white' },
                  {
                    label: 'Forwarded',
                    value: files.filter((f) => f.forwardedToStudents).length,
                    tone: 'text-emerald-400',
                  },
                  {
                    label: 'Duplicates',
                    value: files.filter((f) => f.isDuplicate).length,
                    tone: 'text-amber-400',
                  },
                  { label: 'Students', value: students.length, tone: 'text-sky-400' },
                  { label: 'Student Logins', value: totalStudentLogins, tone: 'text-sky-300' },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="rounded-xl bg-[#0f182a] border border-slate-800 p-4"
                  >
                    <p className="text-xs text-slate-400">{metric.label}</p>
                    <p className={`font-display text-2xl font-semibold mt-1 tabular-nums ${metric.tone}`}>
                      {metric.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Storage Remaining Summary Card */}
              <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2.5">
                      <HardDrive className="w-4 h-4 text-sky-400 shrink-0" />
                      <h2 className="font-display text-sm font-semibold text-white">
                        Database Storage Left
                      </h2>
                      <span className={`text-xs font-medium ${storageStats.statusTone}`}>
                        {storageStats.statusLabel}
                      </span>
                    </div>
                    <p className="text-xs font-mono-tabular text-slate-300">
                      <span className="font-semibold text-white">
                        {formatStorageBytes(storageStats.remainingBytes)}
                      </span>{' '}
                      left of 1.00 GB
                    </p>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${storageStats.barColor}`}
                      style={{
                        width: `${Math.max(storageStats.totalUsedBytes > 0 ? 0.6 : 0, storageStats.pctUsed)}%`,
                      }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-slate-400 tabular-nums">
                    {formatStorageBytes(storageStats.totalUsedBytes)} estimated used (
                    {storageStats.pctUsed < 0.1
                      ? storageStats.totalUsedBytes > 0
                        ? '< 0.1%'
                        : '0%'
                      : `${storageStats.pctUsed.toFixed(1)}%`}
                    ) · {storageStats.directFileCount} uploaded{' '}
                    {storageStats.directFileCount === 1 ? 'file' : 'files'} ·{' '}
                    {storageStats.linkFileCount} cloud{' '}
                    {storageStats.linkFileCount === 1 ? 'link' : 'links'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('storage')}
                  className="px-4 py-2 text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start md:self-center"
                >
                  View Breakdown
                </button>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Roll ID Prefix Breakdown */}
                <div className="xl:col-span-5 rounded-xl bg-[#0f182a] border border-slate-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display text-base font-semibold text-white">
                      CSE-C Student Roster
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('students')}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  <div className="space-y-4">
                    {(['23X', '24X', '25X'] as const).map((batch) => {
                      const count = batchCounts[batch];
                      const pct = students.length > 0 ? Math.round((count / students.length) * 100) : 0;
                      return (
                        <div key={batch}>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="font-mono-tabular text-slate-200 font-medium">
                              {batch} ID Prefix
                            </span>
                            <span className="font-mono-tabular text-slate-400">
                              {count} students ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-sky-400 rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-5 text-xs text-slate-500 border-t border-slate-800 pt-4">
                    Students access the portal using validated 10–12 character College IDs starting
                    with 23X, 24X, or 25X and ending with a digit. No student password is used.
                  </p>
                </div>

                {/* Recent Activity */}
                <div className="xl:col-span-7 rounded-xl bg-[#0f182a] border border-slate-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display text-base font-semibold text-white">
                      Recent Portal Activity
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('logs')}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Full log
                    </button>
                  </div>
                  {logs.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">
                      Portal actions will appear here in real time.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800/80">
                      {logs.slice(0, 7).map((log) => (
                        <div key={log.logId} className="py-3 flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm text-slate-200 font-medium truncate">
                              {log.action}
                            </p>
                            <p className="text-xs text-slate-400 truncate mt-0.5">
                              {log.actorName} ({log.actorRole}) · {log.details}
                            </p>
                          </div>
                          <span className="text-xs font-mono-tabular text-slate-500 whitespace-nowrap shrink-0">
                            {formatShortDate(log.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {section === 'faculty' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search faculty name, ID, or subject…"
                    className="w-full pl-10 pr-4 py-2 text-sm bg-[#0f182a] border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={openAddFaculty}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Add Faculty ID &amp; Password
                </button>
              </div>

              {filteredFaculty.length === 0 ? (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-12 text-center">
                  <UserCheck className="w-8 h-8 text-slate-600 mx-auto mb-3" />
                  <h2 className="font-display text-lg font-semibold text-white">
                    No faculty accounts yet
                  </h2>
                  <p className="text-sm text-slate-400 mt-1 max-w-md mx-auto">
                    Add faculty names along with their unique login ID and password so they can
                    access the Faculty Portal and forward files to CSE-C students.
                  </p>
                  <button
                    type="button"
                    onClick={openAddFaculty}
                    className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add First Faculty
                  </button>
                </div>
              ) : (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-800 text-xs text-slate-400">
                      <tr>
                        <th className="py-3.5 px-5 font-medium">Faculty Name</th>
                        <th className="py-3.5 px-5 font-medium">Faculty ID</th>
                        <th className="py-3.5 px-5 font-medium">Subject</th>
                        <th className="py-3.5 px-5 font-medium">Status</th>
                        <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {filteredFaculty.map((f) => (
                        <tr key={f.facultyId} className="hover:bg-slate-800/35">
                          <td className="py-4 px-5">
                            <p className="font-semibold text-white">{f.name}</p>
                            <p className="text-xs text-slate-400">{f.designation}</p>
                          </td>
                          <td className="py-4 px-5 font-mono-tabular text-sky-300">
                            {f.displayId}
                          </td>
                          <td className="py-4 px-5 text-slate-300">{f.subject}</td>
                          <td className="py-4 px-5">
                            <button
                              type="button"
                              onClick={() => handleToggleFacultyActive(f)}
                              className={`text-xs font-semibold cursor-pointer ${
                                f.active
                                  ? 'text-emerald-400 hover:text-emerald-300'
                                  : 'text-amber-400 hover:text-amber-300'
                              }`}
                            >
                              {f.active ? 'Active' : 'Disabled'}
                            </button>
                          </td>
                          <td className="py-4 px-5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditFaculty(f)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit / Reset Pass
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeletingFaculty(f)}
                                className="p-1.5 text-red-400 hover:bg-red-950/60 rounded-lg cursor-pointer"
                                aria-label={`Delete ${f.name}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {section === 'files' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search all uploaded class files…"
                    className="w-full pl-10 pr-4 py-2 text-sm bg-[#0f182a] border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUploadError('');
                    setDriveError(null);
                    setUploadOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer whitespace-nowrap self-start sm:self-auto"
                >
                  <Upload className="w-4 h-4" />
                  Upload to My Drive
                </button>
              </div>

              {filteredFiles.length === 0 ? (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-12 text-center text-sm text-slate-400">
                  No uploaded files found.
                </div>
              ) : (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 divide-y divide-slate-800/80 overflow-hidden">
                  {filteredFiles.map((file) => (
                    <div
                      key={file.fileId}
                      className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-5 py-4 hover:bg-slate-800/30"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="p-2.5 rounded-lg bg-slate-800 text-sky-400 shrink-0">
                          <FileTypeIcon category={file.fileCategory} className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(file)}
                            className="text-sm font-semibold text-white hover:text-sky-300 truncate block text-left max-w-full cursor-pointer"
                          >
                            {file.fileName}
                          </button>
                          <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                            <span>{file.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span>{categoryLabel(file.fileCategory)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{file.facultyName}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                file.forwardedToStudents ? 'text-emerald-400' : 'text-amber-400'
                              }
                            >
                              {file.forwardedToStudents
                                ? file.targetBatch === 'ALL'
                                  ? 'Forwarded (CSE-C)'
                                  : `Forwarded (${file.targetBatch} IDs)`
                                : 'Draft'}
                            </span>
                            {file.storageMode === 'external' && isGoogleDriveUrl(file.externalUrl) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-sky-400 font-medium">Google Drive</span>
                              </>
                            )}
                            {file.isDuplicate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-400">
                                  Duplicate #{file.duplicateNumber}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingFile(file)}
                          className="p-1.5 text-red-400 hover:bg-red-950/60 rounded-lg cursor-pointer"
                          aria-label={`Delete ${file.fileName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {section === 'chat' && (
            <section className="space-y-4 max-w-3xl">
              {messages.length === 0 ? (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-12 text-center text-sm text-slate-400">
                  No broadcast announcements posted yet.
                </div>
              ) : (
                messages.map((msg) => (
                  <article
                    key={msg.messageId}
                    className="rounded-xl bg-[#0f182a] border border-slate-800 p-5"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-white">{msg.facultyName}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {msg.subject ? `${msg.subject} · ` : ''}
                          {msg.targetBatch === 'ALL' ? 'All CSE-C' : `${msg.targetBatch} IDs`}
                          {' · '}
                          {formatTimestamp(msg.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteMsg(msg)}
                        className="p-1.5 text-red-400 hover:bg-red-950/60 rounded-lg cursor-pointer"
                        title="Delete message"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="mt-3 text-sm text-slate-200 whitespace-pre-wrap">{msg.text}</p>
                  </article>
                ))
              )}
            </section>
          )}

          {section === 'students' && (
            <section className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search student College ID or prefix…"
                    className="w-full pl-10 pr-4 py-2 text-sm bg-[#0f182a] border border-slate-700 rounded-lg text-slate-100 placeholder-slate-500 outline-none focus:border-sky-400"
                  />
                </div>
                <p className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
                  <span className="font-semibold text-white">{students.length}</span>{' '}
                  {students.length === 1 ? 'student' : 'students'}
                  <span aria-hidden="true"> · </span>
                  <span className="font-semibold text-sky-300">{totalStudentLogins}</span>{' '}
                  total {totalStudentLogins === 1 ? 'login' : 'logins'}
                </p>
              </div>

              {filteredStudents.length === 0 ? (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-12 text-center text-sm text-slate-400">
                  Students who sign in with a valid 23X / 24X / 25X College ID will appear here.
                </div>
              ) : (
                <div className="rounded-xl bg-[#0f182a] border border-slate-800 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-800 text-xs text-slate-400">
                      <tr>
                        <th className="py-3.5 px-5 font-medium">College ID</th>
                        <th className="py-3.5 px-5 font-medium">ID Prefix</th>
                        <th className="py-3.5 px-5 font-medium">Times Logged In</th>
                        <th className="py-3.5 px-5 font-medium">First Login</th>
                        <th className="py-3.5 px-5 font-medium">Last Active</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80">
                      {filteredStudents.map((s) => (
                        <tr key={s.rollNo} className="hover:bg-slate-800/35">
                          <td className="py-3.5 px-5 font-mono-tabular font-semibold text-white">
                            {s.rollNo}
                          </td>
                          <td className="py-3.5 px-5 font-mono-tabular text-sky-300">{s.batch}</td>
                          <td className="py-3.5 px-5 tabular-nums font-medium text-emerald-300">
                            {s.loginCount} {s.loginCount === 1 ? 'login' : 'logins'}
                          </td>
                          <td className="py-3.5 px-5 text-slate-400">
                            {formatShortDate(s.createdAt)}
                          </td>
                          <td className="py-3.5 px-5 text-slate-400">
                            {formatTimestamp(s.lastSeenAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {section === 'logs' && (
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-slate-400 tabular-nums">
                  {logs.length} activity {logs.length === 1 ? 'entry' : 'entries'}
                </p>
                <button
                  type="button"
                  disabled={logs.length === 0 || clearingLogs}
                  onClick={() => setConfirmClearLogs(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-red-200 bg-red-950/60 hover:bg-red-900/70 border border-red-800/70 rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap self-start sm:self-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear All Logs
                </button>
              </div>

              <div className="rounded-xl bg-[#0f182a] border border-slate-800 divide-y divide-slate-800/80">
                {logs.length === 0 ? (
                  <p className="p-12 text-center text-sm text-slate-400">No activity recorded yet.</p>
                ) : (
                  logs.map((log) => (
                    <div
                      key={log.logId}
                      className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-slate-800/25"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white">{log.action}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {log.actorName} ({log.actorRole}) · {log.details}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-mono-tabular text-slate-500 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteLog(log.logId)}
                          disabled={deletingLogId === log.logId}
                          className="p-1.5 text-red-400 hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          aria-label={`Delete activity log: ${log.action}`}
                          title="Delete log entry"
                        >
                          {deletingLogId === log.logId ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          )}
          {section === 'storage' && (
            <section className="space-y-6">
              {/* Admin Google Drive Storage */}
              <GoogleDriveConnectCard
                theme="admin"
                connection={driveConn}
                connecting={driveConnecting}
                refreshing={driveRefreshing}
                error={uploadOpen ? null : driveError}
                onConnect={handleConnectDrive}
                onDisconnect={handleDisconnectDrive}
                onRefresh={handleRefreshDrive}
                heading="Admin Google Drive Storage"
                description="Connect your Google account so Admin uploads go straight to your personal Google Drive (15 GB free) inside the CSE-C Class Files folder."
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setUploadError('');
                    setDriveError(null);
                    setUploadOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  Upload File to My Drive
                </button>
              </div>

              {/* Primary Remaining Space Card */}
              <div className="rounded-xl bg-[#0f182a] border border-slate-800 p-6">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-sky-400">
                      Firebase Firestore Free Tier · 1.00 GB Total
                    </p>
                    <h2 className="font-display text-3xl md:text-4xl font-semibold text-white mt-1 tabular-nums">
                      {formatStorageBytes(storageStats.remainingBytes)}{' '}
                      <span className="text-lg font-normal text-slate-400">remaining</span>
                    </h2>
                  </div>
                  <p className={`text-sm font-semibold ${storageStats.statusTone}`}>
                    {storageStats.statusLabel} ·{' '}
                    <span className="font-mono-tabular">
                      {storageStats.pctUsed < 0.1
                        ? storageStats.totalUsedBytes > 0
                          ? '< 0.1%'
                          : '0%'
                        : `${storageStats.pctUsed.toFixed(1)}%`}{' '}
                      used
                    </span>
                  </p>
                </div>

                <div className="mt-5 h-3.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${storageStats.barColor}`}
                    style={{
                      width: `${Math.max(storageStats.totalUsedBytes > 0 ? 0.6 : 0, storageStats.pctUsed)}%`,
                    }}
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 font-mono-tabular">
                  <span>Used: {formatStorageBytes(storageStats.totalUsedBytes)}</span>
                  <span>Limit: 1.00 GB (1,024 MB)</span>
                </div>

                <p className="mt-4 pt-4 border-t border-slate-800 text-xs text-slate-400 leading-relaxed">
                  Live estimate calculated from your stored documents and files (including ~33%
                  base64 encoding overhead used for direct uploads). Exact billing usage can be
                  verified anytime in the Firebase Console.
                </p>
              </div>

              {/* 4-Column Storage Metrics */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  {
                    label: 'Total Used (Est.)',
                    value: formatStorageBytes(storageStats.totalUsedBytes),
                    tone: 'text-white',
                  },
                  {
                    label: 'Uploaded Files (Raw)',
                    value: formatStorageBytes(storageStats.rawFileBytes),
                    tone: 'text-sky-400',
                  },
                  {
                    label: 'Base64 & DB Overhead',
                    value: formatStorageBytes(storageStats.overheadAndMetaBytes),
                    tone: 'text-amber-400',
                  },
                  {
                    label: 'External Cloud Links',
                    value: String(storageStats.linkFileCount),
                    tone: 'text-emerald-400',
                  },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl bg-[#0f182a] border border-slate-800 p-4"
                  >
                    <p className="text-xs text-slate-400">{stat.label}</p>
                    <p
                      className={`font-display text-2xl font-semibold mt-1 tabular-nums ${stat.tone}`}
                    >
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Breakdown by Collection */}
                <div className="xl:col-span-5 rounded-xl bg-[#0f182a] border border-slate-800 p-6">
                  <h2 className="font-display text-base font-semibold text-white mb-4">
                    Usage Breakdown
                  </h2>
                  <div className="space-y-4">
                    {[
                      {
                        label: `Uploaded Files (${storageStats.directFileCount})`,
                        bytes: storageStats.encodedFileBytes,
                        color: 'bg-sky-400',
                      },
                      {
                        label: `Cloud Link Records (${storageStats.linkFileCount})`,
                        bytes: storageStats.linkMetadataBytes,
                        color: 'bg-emerald-400',
                      },
                      {
                        label: `Class Chat Messages (${messages.length})`,
                        bytes: storageStats.chatBytes,
                        color: 'bg-indigo-400',
                      },
                      {
                        label: `Faculty & Student Records (${facultyList.length + students.length})`,
                        bytes: storageStats.accountBytes,
                        color: 'bg-teal-400',
                      },
                      {
                        label: `Activity Logs (${logs.length})`,
                        bytes: storageStats.logBytes,
                        color: 'bg-amber-400',
                      },
                    ].map((row) => {
                      const pct =
                        storageStats.totalUsedBytes > 0
                          ? (row.bytes / storageStats.totalUsedBytes) * 100
                          : 0;
                      return (
                        <div key={row.label}>
                          <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                            <span className="text-slate-200 font-medium truncate">{row.label}</span>
                            <span className="font-mono-tabular text-slate-400 whitespace-nowrap shrink-0">
                              {formatStorageBytes(row.bytes)}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${row.color}`}
                              style={{ width: `${row.bytes > 0 ? Math.max(1.5, pct) : 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p className="mt-5 pt-4 border-t border-slate-800 text-xs text-slate-400 leading-relaxed">
                    Tip: For large videos or PDFs over 6 MB, upload to{' '}
                    <span className="text-slate-200 font-medium">Google Drive</span> (15 GB free per
                    account) so Firestore space stays available for class records.
                  </p>
                </div>

                {/* Largest Files */}
                <div className="xl:col-span-7 rounded-xl bg-[#0f182a] border border-slate-800 p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display text-base font-semibold text-white">
                      Largest Stored Files
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('files')}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      All files
                    </button>
                  </div>

                  {storageStats.largestFiles.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-400">
                      No direct files stored in the database yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800/80">
                      {storageStats.largestFiles.map((file) => {
                        const estDbSize =
                          Math.ceil(file.sizeBytes / 3) * 4 + (file.chunkCount || 1) * 350 + 650;
                        return (
                          <div
                            key={file.fileId}
                            className="py-3 flex items-center justify-between gap-4"
                          >
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setPreviewFile(file)}
                                className="text-sm font-medium text-white hover:text-sky-300 truncate block max-w-full text-left cursor-pointer"
                              >
                                {file.fileName}
                              </button>
                              <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                                {file.subject} · {formatStorageBytes(file.sizeBytes)} raw ·{' '}
                                ~{formatStorageBytes(estDbSize)} in DB
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDeletingFile(file)}
                              className="p-1.5 text-red-400 hover:bg-red-950/60 rounded-lg transition-colors cursor-pointer shrink-0"
                              aria-label={`Delete ${file.fileName}`}
                              title="Delete file to free storage"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </main>
      </div>

      {/* Add / Edit Faculty Modal */}
      {facultyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          onClick={() => setFacultyModalOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleFacultySubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0f182a] border border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h2 className="font-display text-lg font-semibold text-white">
                {editingFaculty ? 'Edit Faculty Account' : 'Add Faculty Account'}
              </h2>
              <button
                type="button"
                onClick={() => setFacultyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Faculty Name
                </label>
                <input
                  type="text"
                  required
                  value={facName}
                  onChange={(e) => setFacName(e.target.value)}
                  placeholder="e.g. Dr. Ramesh Kumar"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Faculty Login ID
                  </label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editingFaculty)}
                    value={facDisplayId}
                    onChange={(e) => setFacDisplayId(e.target.value)}
                    placeholder="e.g. FAC101"
                    className="w-full px-3.5 py-2.5 text-sm font-mono-tabular bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400 disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Subject
                  </label>
                  <input
                    type="text"
                    value={facSubject}
                    onChange={(e) => setFacSubject(e.target.value)}
                    placeholder="e.g. Operating Systems"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Designation
                </label>
                <input
                  type="text"
                  value={facDesignation}
                  onChange={(e) => setFacDesignation(e.target.value)}
                  placeholder="Assistant Professor"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {editingFaculty ? 'Reset Password (leave blank to keep current)' : 'Login Password'}
                </label>
                <div className="relative">
                  <input
                    type={showFacPassword ? 'text' : 'password'}
                    required={!editingFaculty}
                    value={facPassword}
                    onChange={(e) => setFacPassword(e.target.value)}
                    placeholder={editingFaculty ? 'Optional new password' : 'Set login password'}
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFacPassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"
                  >
                    {showFacPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {editingFaculty && (
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={facActive}
                    onChange={(e) => setFacActive(e.target.checked)}
                    className="accent-sky-400 w-4 h-4"
                  />
                  Account active (allowed to sign in)
                </label>
              )}

              {facError && (
                <p className="text-xs px-3 py-2 rounded-lg bg-red-950/60 border border-red-800/70 text-red-200">
                  {facError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-800 bg-[#0b1324]">
              <button
                type="button"
                onClick={() => setFacultyModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFaculty}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingFaculty && <Loader2 className="w-4 h-4 animate-spin" />}
                {editingFaculty ? 'Save Changes' : 'Create Faculty ID'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Delete Faculty */}
      {deletingFaculty && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          onClick={() => setDeletingFaculty(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0f182a] border border-slate-700 p-6 shadow-2xl"
          >
            <h2 className="font-display text-lg font-semibold text-white">Remove faculty?</h2>
            <p className="mt-2 text-sm text-slate-400">
              {deletingFaculty.name} ({deletingFaculty.displayId}) will no longer be able to sign in.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeletingFaculty(null)}
                className="px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFaculty}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete File */}
      {deletingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          onClick={() => setDeletingFile(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0f182a] border border-slate-700 p-6 shadow-2xl"
          >
            <h2 className="font-display text-lg font-semibold text-white">Delete file?</h2>
            <p className="mt-2 text-sm text-slate-400 break-words">
              &ldquo;{deletingFile.fileName}&rdquo; will be removed permanently.
              {deletingFile.storageMode === 'external' &&
                isGoogleDriveUrl(deletingFile.externalUrl) &&
                driveConn &&
                ' If owned by your connected Google Drive, it will also be deleted from Drive.'}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeletingFile(null)}
                className="px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteFile}
                className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Clear All Logs */}
      {confirmClearLogs && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          onClick={() => !clearingLogs && setConfirmClearLogs(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#0f182a] border border-slate-700 p-6 shadow-2xl"
          >
            <h2 className="font-display text-lg font-semibold text-white">
              Clear all activity logs?
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              This will permanently delete all recorded activity log entries from the database.
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={clearingLogs}
                onClick={() => setConfirmClearLogs(false)}
                className="px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearingLogs}
                onClick={handleConfirmClearLogs}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {clearingLogs && <Loader2 className="w-4 h-4 animate-spin" />}
                Clear All
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Google Drive Upload Modal */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75"
          onClick={() => !uploadingDrive && setUploadOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleAdminDriveUpload}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#0f182a] border border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <h2 className="font-display text-lg font-semibold text-white">
                Upload to My Google Drive
              </h2>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {!driveConn ? (
                <div className="rounded-xl border border-slate-700 bg-[#091120] p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-white">
                    Connect your Google Drive first
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Sign in with Google so files upload directly to your Drive&rsquo;s CSE-C Class
                    Files folder (up to 100 MB each).
                  </p>
                  <div className="pt-1 flex justify-center">
                    <GoogleSignInButton
                      onClick={handleConnectDrive}
                      loading={driveConnecting}
                      label="Sign in with Google"
                      theme="admin"
                    />
                  </div>
                  {driveError && (
                    <p className="text-xs leading-relaxed text-red-200 bg-red-950/50 border border-red-800/60 rounded-lg px-3 py-2 text-left">
                      {driveError}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <label className="block w-full rounded-xl border-2 border-dashed border-slate-700 bg-[#091120] hover:border-sky-400 px-5 py-6 text-center transition-colors cursor-pointer">
                    <input
                      type="file"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setUploadFile(f);
                        if (f && !uploadName) setUploadName(f.name);
                        setUploadError('');
                      }}
                    />
                    <Upload className="w-6 h-6 mx-auto mb-2 text-sky-400" />
                    <p className="text-sm font-semibold text-white">
                      {uploadFile ? uploadFile.name : 'Choose a file to upload'}
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      {uploadFile
                        ? `${formatBytes(uploadFile.size)} · Saving to ${driveConn.account.email}`
                        : 'PDF, PPTX, DOCX, videos, ZIP, code (up to 100 MB)'}
                    </p>
                  </label>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Display File Name
                    </label>
                    <input
                      type="text"
                      value={uploadName}
                      onChange={(e) => setUploadName(e.target.value)}
                      placeholder="e.g. CSE-C_Syllabus.pdf"
                      className="w-full px-3.5 py-2 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Subject
                      </label>
                      <input
                        type="text"
                        required
                        value={uploadSubject}
                        onChange={(e) => setUploadSubject(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Share With
                      </label>
                      <select
                        value={uploadBatch}
                        onChange={(e) => setUploadBatch(e.target.value as TargetBatch)}
                        className="w-full px-3 py-2 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                      >
                        <option value="ALL">All CSE-C</option>
                        <option value="23X">23X IDs</option>
                        <option value="24X">24X IDs</option>
                        <option value="25X">25X IDs</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Note (optional)
                    </label>
                    <input
                      type="text"
                      value={uploadNote}
                      onChange={(e) => setUploadNote(e.target.value)}
                      placeholder="Optional note for students"
                      className="w-full px-3.5 py-2 text-sm bg-[#091120] border border-slate-700 rounded-lg text-white outline-none focus:border-sky-400"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={uploadForward}
                      onChange={(e) => setUploadForward(e.target.checked)}
                      className="accent-sky-400 w-4 h-4"
                    />
                    Forward directly to students right after upload
                  </label>
                </>
              )}

              {uploadError && (
                <p className="text-xs px-3 py-2 rounded-lg bg-red-950/60 border border-red-800/70 text-red-200">
                  {uploadError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-slate-800 bg-[#0b1324]">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="px-4 py-2 text-sm text-slate-300 hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              {driveConn && (
                <button
                  type="submit"
                  disabled={uploadingDrive || !uploadFile}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {uploadingDrive && <Loader2 className="w-4 h-4 animate-spin" />}
                  {uploadingDrive ? 'Uploading…' : 'Upload to Drive'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      <FilePreviewModal file={previewFile} theme="admin" onClose={() => setPreviewFile(null)} />
    </div>
  );
}
