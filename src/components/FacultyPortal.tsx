import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Copy,
  Edit3,
  Eye,
  FilePlus2,
  FileText,
  Link2,
  Loader2,
  LogOut,
  MessageSquare,
  Pin,
  Search,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createMessage,
  deleteClassFile,
  deleteMessage,
  duplicateClassFile,
  saveDriveFileMetadata,
  setFileForwardStatus,
  subscribeAllFiles,
  subscribeMessages,
  updateClassFile,
  updateMessage,
  uploadClassFile,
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
  renameGoogleDriveFile,
  uploadFileToGoogleDrive,
  type DriveConnectionState,
} from '../lib/googleDrive';
import {
  formatBytes,
  formatShortDate,
  formatTimestamp,
  splitFileName,
  stripDuplicateSuffix,
  type ClassFileRecord,
  type ClassMessageRecord,
  type SessionState,
  type TargetBatch,
} from '../lib/types';
import { categoryLabel, FileTypeIcon } from './FileIcon';
import { FilePreviewModal } from './FilePreviewModal';
import { GoogleDriveConnectCard, GoogleSignInButton } from './GoogleDriveConnectCard';

interface FacultyPortalProps {
  session: SessionState;
  onLogout: () => void;
}

type FacultyTab = 'files' | 'chat';
type FileFilter = 'all' | 'forwarded' | 'draft' | 'duplicates';

export function FacultyPortal({ session, onLogout }: FacultyPortalProps) {
  const [activeTab, setActiveTab] = useState<FacultyTab>('files');
  const [files, setFiles] = useState<ClassFileRecord[]>([]);
  const [messages, setMessages] = useState<ClassMessageRecord[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<FileFilter>('all');
  const [toast, setToast] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<ClassFileRecord | null>(null);

  // Google Drive connection state (token cached strictly in memory)
  const [driveConn, setDriveConn] = useState<DriveConnectionState | null>(null);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveRefreshing, setDriveRefreshing] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Upload / New Forward File modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'drive' | 'file' | 'link'>('drive');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customName, setCustomName] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [uploadSubject, setUploadSubject] = useState(session.subject || 'Core CSE');
  const [uploadDescription, setUploadDescription] = useState('');
  const [uploadBatch, setUploadBatch] = useState<TargetBatch>('ALL');
  const [uploadNote, setUploadNote] = useState('');
  const [uploadForwardNow, setUploadForwardNow] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit / Rename modal state
  const [editingFile, setEditingFile] = useState<ClassFileRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editSubject, setEditSubject] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editBatch, setEditBatch] = useState<TargetBatch>('ALL');
  const [editNote, setEditNote] = useState('');
  const [editForwarded, setEditForwarded] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Forward modal state
  const [forwardingFile, setForwardingFile] = useState<ClassFileRecord | null>(null);
  const [forwardBatch, setForwardBatch] = useState<TargetBatch>('ALL');
  const [forwardNoteInput, setForwardNoteInput] = useState('');
  const [savingForward, setSavingForward] = useState(false);

  // Delete confirmation modal
  const [deletingFile, setDeletingFile] = useState<ClassFileRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Chat composer state
  const [msgText, setMsgText] = useState('');
  const [msgSubject, setMsgSubject] = useState(session.subject || '');
  const [msgBatch, setMsgBatch] = useState<TargetBatch>('ALL');
  const [msgPinned, setMsgPinned] = useState(false);
  const [msgAttachmentId, setMsgAttachmentId] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [editingMsg, setEditingMsg] = useState<ClassMessageRecord | null>(null);

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => setToast((curr) => (curr === text ? null : curr)), 4500);
  };

  useEffect(() => {
    const unsubFiles = subscribeAllFiles(
      (list) => {
        setFiles(list);
        setLoadError(null);
        setLoadingFiles(false);
      },
      (err) => {
        console.error('Failed to load files:', err);
        setLoadError(err.message || 'Unable to load files from the database.');
        setLoadingFiles(false);
      },
    );
    const unsubMsgs = subscribeMessages(
      (list) => setMessages(list),
      (err) => console.error('Failed to load messages:', err),
    );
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
      () => {
        setDriveConn(null);
      },
    );
    return () => {
      unsubFiles();
      unsubMsgs();
      unsubDrive();
    };
  }, []);

  const handleConnectDrive = async () => {
    setDriveConnecting(true);
    setDriveError(null);
    try {
      const { connection } = await connectGoogleDrive();
      setDriveConn(connection);
      showToast(`Connected Google Drive (${connection.account.email}).`);
    } catch (err) {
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

  // Live duplicate preview while uploading
  const duplicatePreview = useMemo(() => {
    const nameToCheck =
      uploadMode === 'file' || uploadMode === 'drive'
        ? customName.trim() || selectedFile?.name || ''
        : customName.trim();
    if (!nameToCheck) return false;
    const { stem, extension } = splitFileName(nameToCheck);
    const baseKey = `${stripDuplicateSuffix(stem).toLowerCase()}${extension ? `.${extension.toLowerCase()}` : ''}`;
    return files.some((f) => {
      const fBaseKey = `${stripDuplicateSuffix(f.baseName || splitFileName(f.fileName).stem).toLowerCase()}${f.extension ? `.${f.extension.toLowerCase()}` : ''}`;
      const sameName = fBaseKey === baseKey;
      const sameSizeType =
        (uploadMode === 'file' || uploadMode === 'drive') &&
        selectedFile &&
        selectedFile.size > 0 &&
        f.sizeBytes === selectedFile.size &&
        (f.extension || '').toLowerCase() === (extension || splitFileName(selectedFile.name).extension).toLowerCase();
      return sameName || sameSizeType;
    });
  }, [uploadMode, customName, selectedFile, files]);

  const myFiles = useMemo(() => {
    return files.filter((f) => f.facultyId === session.userId);
  }, [files, session.userId]);

  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (statusFilter === 'forwarded' && !f.forwardedToStudents) return false;
      if (statusFilter === 'draft' && f.forwardedToStudents) return false;
      if (statusFilter === 'duplicates' && !f.isDuplicate) return false;
      if (!q) return true;
      return (
        f.fileName.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.facultyName.toLowerCase().includes(q) ||
        f.extension.toLowerCase().includes(q)
      );
    });
  }, [files, searchQuery, statusFilter]);

  const forwardedFilesList = useMemo(
    () => files.filter((f) => f.forwardedToStudents),
    [files],
  );

  const openEditModal = (file: ClassFileRecord) => {
    setEditingFile(file);
    setEditName(file.fileName);
    setEditSubject(file.subject);
    setEditDescription(file.description);
    setEditBatch(file.targetBatch);
    setEditNote(file.forwardNote);
    setEditForwarded(file.forwardedToStudents);
  };

  const openForwardModal = (file: ClassFileRecord) => {
    setForwardingFile(file);
    setForwardBatch(file.targetBatch);
    setForwardNoteInput(file.forwardNote);
  };

  const handleUploadSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError('');
    setUploading(true);
    try {
      let result: { fileId: string; fileName: string; isDuplicate: boolean; duplicateNumber: number };
      if (uploadMode === 'drive') {
        const token = getDriveAccessToken();
        if (!token) {
          throw new Error('Please connect your Google Drive account first using Sign in with Google.');
        }
        if (!selectedFile) {
          throw new Error('Please choose a file to upload to Google Drive.');
        }
        const desiredName = customName.trim() || selectedFile.name;
        const driveUploaded = await uploadFileToGoogleDrive({
          accessToken: token,
          file: selectedFile,
          fileName: desiredName,
        });
        result = await saveDriveFileMetadata({
          fileName: desiredName,
          sizeBytes: driveUploaded.sizeBytes,
          mimeType: driveUploaded.mimeType,
          viewUrl: driveUploaded.viewUrl,
          subject: uploadSubject.trim() || session.subject || 'Core CSE',
          description: uploadDescription,
          actorRole: 'faculty',
          facultyId: session.userId,
          facultyName: session.displayName,
          forwardedToStudents: uploadForwardNow,
          forwardNote: uploadNote,
          targetBatch: uploadBatch,
          existingFiles: files,
        });
        void fetchDriveAccountAndQuota(token).then(setDriveConn).catch(() => undefined);
      } else {
        result = await uploadClassFile({
          file: uploadMode === 'file' ? selectedFile : null,
          customName: customName.trim(),
          externalUrl: uploadMode === 'link' ? externalUrl.trim() : '',
          subject: uploadSubject.trim() || session.subject || 'Core CSE',
          description: uploadDescription,
          facultyId: session.userId,
          facultyName: session.displayName,
          forwardedToStudents: uploadForwardNow,
          forwardNote: uploadNote,
          targetBatch: uploadBatch,
          existingFiles: files,
        });
      }
      setUploadOpen(false);
      setSelectedFile(null);
      setCustomName('');
      setExternalUrl('');
      setUploadDescription('');
      setUploadNote('');
      showToast(
        result.isDuplicate
          ? `Same file detected — saved as duplicate "${result.fileName}".`
          : uploadForwardNow
            ? `Uploaded and forwarded "${result.fileName}" to students.`
            : `Saved "${result.fileName}" to your drafts.`,
      );
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveConn(null);
      }
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    setSavingEdit(true);
    try {
      const token = getDriveAccessToken();
      const driveId =
        editingFile.storageMode === 'external' ? extractDriveFileId(editingFile.externalUrl) : null;
      if (token && driveId && editName.trim() && editName.trim() !== editingFile.fileName) {
        await renameGoogleDriveFile(token, driveId, editName.trim()).catch((err) => {
          console.warn('Could not rename file in Google Drive:', err);
        });
      }
      await updateClassFile({
        file: editingFile,
        newFileName: editName,
        subject: editSubject,
        description: editDescription,
        targetBatch: editBatch,
        forwardNote: editNote,
        forwardedToStudents: editForwarded,
        actorRole: 'faculty',
        actorId: session.userId,
        actorName: session.displayName,
      });
      showToast(`Updated "${editName.trim()}".`);
      setEditingFile(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update file.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmForward = async (forwarded: boolean) => {
    if (!forwardingFile) return;
    setSavingForward(true);
    try {
      await setFileForwardStatus({
        file: forwardingFile,
        forwarded,
        targetBatch: forwardBatch,
        forwardNote: forwardNoteInput,
        actorId: session.userId,
        actorName: session.displayName,
      });
      showToast(
        forwarded
          ? `Forwarded "${forwardingFile.fileName}" to ${forwardBatch === 'ALL' ? 'all CSE-C students' : `${forwardBatch} IDs`}.`
          : `Moved "${forwardingFile.fileName}" back to Draft.`,
      );
      setForwardingFile(null);
    } finally {
      setSavingForward(false);
    }
  };

  const handleDuplicate = async (file: ClassFileRecord) => {
    try {
      const res = await duplicateClassFile({
        source: file,
        existingFiles: files,
        actorId: session.userId,
        actorName: session.displayName,
      });
      showToast(`Created duplicate "${res.fileName}".`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not duplicate file.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingFile) return;
    setDeleting(true);
    try {
      let noteSuffix = '';
      const token = getDriveAccessToken();
      const driveId =
        deletingFile.storageMode === 'external' ? extractDriveFileId(deletingFile.externalUrl) : null;
      if (token && driveId) {
        const res = await deleteGoogleDriveFile(token, driveId);
        noteSuffix =
          res === 'deleted'
            ? ' (also removed from Google Drive)'
            : ' (removed from portal)';
        void fetchDriveAccountAndQuota(token).then(setDriveConn).catch(() => undefined);
      }
      await deleteClassFile({
        file: deletingFile,
        actorRole: 'faculty',
        actorId: session.userId,
        actorName: session.displayName,
      });
      showToast(`Deleted "${deletingFile.fileName}"${noteSuffix}.`);
      setDeletingFile(null);
    } catch (err) {
      if (err instanceof DriveAuthError) setDriveConn(null);
      showToast(err instanceof Error ? err.message : 'Could not delete file.');
    } finally {
      setDeleting(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!msgText.trim()) return;
    setSendingMsg(true);
    try {
      if (editingMsg) {
        await updateMessage({
          message: editingMsg,
          text: msgText,
          subject: msgSubject,
          pinned: msgPinned,
          targetBatch: msgBatch,
          actorId: session.userId,
          actorName: session.displayName,
        });
        showToast('Updated announcement.');
        setEditingMsg(null);
      } else {
        const attachment = files.find((f) => f.fileId === msgAttachmentId);
        await createMessage({
          facultyId: session.userId,
          facultyName: session.displayName,
          subject: msgSubject,
          text: msgText,
          pinned: msgPinned,
          targetBatch: msgBatch,
          attachmentFileId: attachment?.fileId || '',
          attachmentFileName: attachment?.fileName || '',
        });
        showToast('Announcement posted to student class chat.');
      }
      setMsgText('');
      setMsgPinned(false);
      setMsgAttachmentId('');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleTogglePin = async (msg: ClassMessageRecord) => {
    await updateMessage({
      message: msg,
      text: msg.text,
      subject: msg.subject,
      pinned: !msg.pinned,
      targetBatch: msg.targetBatch,
      actorId: session.userId,
      actorName: session.displayName,
    });
  };

  const handleDeleteMsg = async (msg: ClassMessageRecord) => {
    await deleteMessage({
      message: msg,
      actorRole: 'faculty',
      actorId: session.userId,
      actorName: session.displayName,
    });
    showToast('Removed announcement.');
  };

  // STRICTLY WARM LIGHT PALETTE — zero dark colors anywhere in Faculty Portal!
  return (
    <div className="min-h-screen bg-[#fcf7f0] text-[#3e2719]">
      {/* Warm Ivory Top Bar (3 zones separated by gap-8) */}
      <header className="sticky top-0 z-30 bg-[#fffaf3]/95 border-b border-[#eadbc8] px-6 md:px-10 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <div className="font-display text-lg font-bold tracking-tight text-[#7c2d12] whitespace-nowrap shrink-0">
            CSE-C Faculty
          </div>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`inline-flex items-center gap-2 py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'files'
                  ? 'border-[#b45309] text-[#7c2d12] font-semibold'
                  : 'border-transparent text-[#866750] hover:text-[#3e2719]'
              }`}
            >
              <FileText className="w-4 h-4" />
              Uploaded Files
              <span className="text-xs font-mono-tabular text-[#a07e64]">{files.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-2 py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'chat'
                  ? 'border-[#b45309] text-[#7c2d12] font-semibold'
                  : 'border-transparent text-[#866750] hover:text-[#3e2719]'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              Class Chat
              <span className="text-xs font-mono-tabular text-[#a07e64]">{messages.length}</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#7c2d12] bg-[#f7ead9] hover:bg-[#efdac1] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 md:px-10 py-10">
        {loadError && (
          <div className="mb-6 px-5 py-3 rounded-xl bg-[#fdeee9] border border-[#f2c6b4] text-sm text-[#9a3412]">
            Could not load files: {loadError}
          </div>
        )}
        {toast && (
          <div className="mb-6 flex items-center justify-between gap-4 px-5 py-3 rounded-xl bg-[#fef3c7] border border-[#f2d08b] text-sm font-medium text-[#7c2d12]">
            <span>{toast}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded hover:bg-[#fde68a] cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Warm Editorial Workspace Header */}
        <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-5 pb-8 border-b border-[#eadbc8]">
          <div>
            <p className="text-xs font-semibold text-[#b45309] tracking-wide">
              Faculty Workspace · {session.subject || 'Computer Science & Engineering'}
            </p>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#3e2719] mt-1">
              Welcome, {session.displayName}
            </h1>
            <p className="mt-1.5 text-sm text-[#74543e]">
              {activeTab === 'files'
                ? 'Review your uploaded materials, forward files to students, rename, duplicate, or manage versions.'
                : 'Post official updates and attach files for students in the read-only class chat.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setUploadError('');
                setDriveError(null);
                setUploadForwardNow(true);
                setUploadOpen(true);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-[0_8px_20px_-8px_rgba(180,83,9,0.45)]"
            >
              <FilePlus2 className="w-4 h-4" />
              New / Forward File
            </button>
          </div>
        </section>

        {/* Warm Summary Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-7">
          {[
            { label: 'My Uploads', value: myFiles.length, sub: 'Added by your ID' },
            {
              label: 'Forwarded to Students',
              value: files.filter((f) => f.forwardedToStudents).length,
              sub: 'Live in Student Portal',
            },
            {
              label: 'Duplicates Tracked',
              value: files.filter((f) => f.isDuplicate).length,
              sub: 'Auto-versioned copies',
            },
            { label: 'Class Announcements', value: messages.length, sub: 'Posted in chat' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-[#fffdf9] border border-[#eadbc8] px-5 py-4"
            >
              <p className="text-xs font-medium text-[#7c5b43]">{stat.label}</p>
              <p className="font-display text-2xl font-semibold text-[#3e2719] mt-1 tabular-nums">
                {stat.value}
              </p>
              <p className="text-xs text-[#9c7a60] mt-0.5">{stat.sub}</p>
            </div>
          ))}
        </section>

        {/* Faculty Personal Google Drive Connection & 15 GB Quota */}
        <section className="mt-6">
          <GoogleDriveConnectCard
            theme="faculty"
            connection={driveConn}
            connecting={driveConnecting}
            refreshing={driveRefreshing}
            error={uploadOpen ? null : driveError}
            onConnect={handleConnectDrive}
            onDisconnect={handleDisconnectDrive}
            onRefresh={handleRefreshDrive}
            heading="My Google Drive Storage"
            description="Link your own Google account to store large class files (up to 100 MB each) in your Drive's CSE-C Class Files folder without using database space."
          />
        </section>

        {activeTab === 'files' ? (
          <section className="mt-8 space-y-6">
            {/* Search & filter controls */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-4">
              <div className="relative flex-1 max-w-xl">
                <Search className="w-4 h-4 text-[#a07e64] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search uploaded files by name, subject, or type…"
                  className="w-full pl-11 pr-4 py-2.5 text-sm bg-[#fffdf9] border border-[#e3d2bd] rounded-xl text-[#3e2719] placeholder-[#a88a72] outline-none focus:border-[#b45309] focus:ring-2 focus:ring-[#b45309]/15"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#f3e7d8] rounded-xl overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'All Files' },
                    { id: 'forwarded', label: 'Forwarded' },
                    { id: 'draft', label: 'Drafts' },
                    { id: 'duplicates', label: 'Duplicates' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      statusFilter === tab.id
                        ? 'bg-[#fffdf9] text-[#7c2d12] shadow-sm'
                        : 'text-[#7c5b43] hover:text-[#3e2719]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingFiles ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 rounded-2xl bg-[#fffaf2] border border-[#eadbc8] animate-pulse"
                  />
                ))}
              </div>
            ) : filteredFiles.length === 0 ? (
              <div className="rounded-2xl bg-[#fffdf9] border border-[#eadbc8] p-12 text-center">
                <div className="mx-auto w-12 h-12 rounded-xl bg-[#fef3c7] flex items-center justify-center text-[#b45309] mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <h2 className="font-display text-lg font-semibold text-[#3e2719]">
                  {searchQuery || statusFilter !== 'all'
                    ? 'No matching files'
                    : 'Upload your first class file'}
                </h2>
                <p className="text-sm text-[#74543e] mt-1 max-w-md mx-auto">
                  Click &ldquo;New / Forward File&rdquo; to upload lecture notes, slides, lab
                  manuals, or share a resource link with CSE-C students.
                </p>
                <button
                  type="button"
                  onClick={() => setUploadOpen(true)}
                  className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  New / Forward File
                </button>
              </div>
            ) : (
              <div className="bg-[#fffdf9] border border-[#eadbc8] rounded-2xl divide-y divide-[#f2e7d9] overflow-hidden">
                {filteredFiles.map((file) => (
                  <article
                    key={file.fileId}
                    className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 px-6 py-5 hover:bg-[#fff8ee] transition-colors"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-[#fef3c7] text-[#9a3412] flex items-center justify-center shrink-0">
                        <FileTypeIcon category={file.fileCategory} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => setPreviewFile(file)}
                          className="font-display text-base font-semibold text-[#3e2719] hover:text-[#9a3412] truncate block max-w-full text-left cursor-pointer"
                        >
                          {file.fileName}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#74543e]">
                          <span className="font-medium text-[#5c3d28]">{file.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{categoryLabel(file.fileCategory)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold ${
                              file.forwardedToStudents ? 'text-[#4d7c0f]' : 'text-[#b45309]'
                            }`}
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
                              <span className="font-medium text-[#9a3412]">Google Drive</span>
                            </>
                          )}
                          {file.isDuplicate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-[#c2410c]">
                                Duplicate #{file.duplicateNumber}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(file.createdAt)}</span>
                        </div>
                        {file.description && (
                          <p className="mt-1 text-xs text-[#866750] line-clamp-1">
                            {file.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 pl-15 xl:pl-0">
                      <button
                        type="button"
                        onClick={() => setPreviewFile(file)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#5c3d28] bg-[#f6ecdf] hover:bg-[#ecdcc7] rounded-lg transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>

                      <button
                        type="button"
                        onClick={() => openForwardModal(file)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                          file.forwardedToStudents
                            ? 'text-[#4d7c0f] bg-[#edf5e1] hover:bg-[#e1eccf]'
                            : 'text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412]'
                        }`}
                      >
                        <Send className="w-3.5 h-3.5" />
                        {file.forwardedToStudents ? 'Manage Forward' : 'Forward'}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(file)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#5c3d28] bg-[#f6ecdf] hover:bg-[#ecdcc7] rounded-lg transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Rename / Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicate(file)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#9a3412] bg-[#fceee2] hover:bg-[#f7dec8] rounded-lg transition-colors cursor-pointer"
                        title="Create a duplicate copy"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Duplicate
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeletingFile(file)}
                        className="inline-flex items-center justify-center p-1.5 text-[#9a3412] bg-[#fdeee9] hover:bg-[#fad8ce] rounded-lg transition-colors cursor-pointer"
                        aria-label={`Delete ${file.fileName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Warm Composer Card */}
            <form
              onSubmit={handleSendMessage}
              className="lg:col-span-5 rounded-2xl bg-[#fffdf9] border border-[#eadbc8] p-6 space-y-4"
            >
              <div>
                <h2 className="font-display text-lg font-semibold text-[#3e2719]">
                  {editingMsg ? 'Edit Announcement' : 'Post Class Announcement'}
                </h2>
                <p className="text-xs text-[#7c5b43] mt-0.5">
                  Students can read these messages live in their portal. Only faculty can post.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Subject
                  </label>
                  <input
                    type="text"
                    value={msgSubject}
                    onChange={(e) => setMsgSubject(e.target.value)}
                    placeholder="e.g. DBMS"
                    className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] placeholder-[#a88a72] outline-none focus:border-[#b45309]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Audience
                  </label>
                  <select
                    value={msgBatch}
                    onChange={(e) => setMsgBatch(e.target.value as TargetBatch)}
                    className="w-full px-3 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  >
                    <option value="ALL">All CSE-C</option>
                    <option value="23X">23X IDs</option>
                    <option value="24X">24X IDs</option>
                    <option value="25X">25X IDs</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Message
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={1200}
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder="Share schedule changes, exam tips, lab instructions, or reminders…"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] placeholder-[#a88a72] outline-none focus:border-[#b45309] resize-y"
                />
              </div>

              {!editingMsg && (
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Attach Forwarded File (optional)
                  </label>
                  <select
                    value={msgAttachmentId}
                    onChange={(e) => setMsgAttachmentId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  >
                    <option value="">No attachment</option>
                    {forwardedFilesList.map((f) => (
                      <option key={f.fileId} value={f.fileId}>
                        {f.fileName} ({f.subject})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-medium text-[#5c3d28] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={msgPinned}
                  onChange={(e) => setMsgPinned(e.target.checked)}
                  className="accent-[#b45309] w-4 h-4 rounded"
                />
                Pin message to the top of student chat
              </label>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={sendingMsg || !msgText.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl transition-colors cursor-pointer disabled:opacity-55"
                >
                  {sendingMsg ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {editingMsg ? 'Save Changes' : 'Post Announcement'}
                </button>
                {editingMsg && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMsg(null);
                      setMsgText('');
                      setMsgPinned(false);
                    }}
                    className="px-4 py-2.5 text-sm font-medium text-[#7c5b43] bg-[#f5ebde] hover:bg-[#ecdcc7] rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>

            {/* Live Class Chat Feed */}
            <div className="lg:col-span-7 space-y-4">
              {messages.length === 0 ? (
                <div className="rounded-2xl bg-[#fffdf9] border border-[#eadbc8] p-12 text-center">
                  <p className="font-display text-base font-semibold text-[#3e2719]">
                    No class chat messages yet
                  </p>
                  <p className="text-sm text-[#74543e] mt-1">
                    Post your first announcement on the left to notify CSE-C students.
                  </p>
                </div>
              ) : (
                messages.map((msg) => (
                  <article
                    key={msg.messageId}
                    className={`rounded-2xl border p-5 ${
                      msg.pinned
                        ? 'bg-[#fef7ec] border-[#edd2a1]'
                        : 'bg-[#fffdf9] border-[#eadbc8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-[#3e2719] flex items-center gap-2">
                          <span>{msg.facultyName}</span>
                          {msg.pinned && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#b45309]">
                              <Pin className="w-3 h-3" />
                              Pinned
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#866750] mt-0.5">
                          {msg.subject ? `${msg.subject} · ` : ''}
                          {msg.targetBatch === 'ALL' ? 'All CSE-C' : `${msg.targetBatch} IDs`}
                          {' · '}
                          {formatTimestamp(msg.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(msg)}
                          className="p-1.5 rounded-lg text-[#866750] hover:bg-[#f5ebde] cursor-pointer"
                          title={msg.pinned ? 'Unpin' : 'Pin message'}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                        {msg.facultyId === session.userId && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMsg(msg);
                              setMsgText(msg.text);
                              setMsgSubject(msg.subject);
                              setMsgBatch(msg.targetBatch);
                              setMsgPinned(msg.pinned);
                            }}
                            className="p-1.5 rounded-lg text-[#866750] hover:bg-[#f5ebde] cursor-pointer"
                            title="Edit message"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteMsg(msg)}
                          className="p-1.5 rounded-lg text-[#9a3412] hover:bg-[#fde8e1] cursor-pointer"
                          title="Delete message"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-[#3e2719] whitespace-pre-wrap">
                      {msg.text}
                    </p>

                    {msg.attachmentFileName && (
                      <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#f6ecdf] text-xs font-medium text-[#5c3d28]">
                        <FileText className="w-3.5 h-3.5 text-[#b45309]" />
                        {msg.attachmentFileName}
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
        )}
      </main>

      {/* Upload / New Forward File Modal (warm linen palette) */}
      {uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#8c6747]/30"
          onClick={() => setUploadOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleUploadSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#fffdf9] border border-[#eadbc8] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#efe3d4]">
              <h2 className="font-display text-lg font-semibold text-[#3e2719]">
                New &amp; Forward File
              </h2>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="p-1.5 rounded-lg text-[#866750] hover:bg-[#f5ebde] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              {/* Segmented mode switcher */}
              <div className="flex gap-1 p-1 rounded-xl bg-[#f3e7d8]">
                <button
                  type="button"
                  onClick={() => {
                    setUploadMode('drive');
                    setUploadError('');
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    uploadMode === 'drive'
                      ? 'bg-[#fffdf9] text-[#7c2d12] shadow-sm'
                      : 'text-[#7c5b43]'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  Google Drive
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadMode('file');
                    setUploadError('');
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    uploadMode === 'file'
                      ? 'bg-[#fffdf9] text-[#7c2d12] shadow-sm'
                      : 'text-[#7c5b43]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  DB (≤6 MB)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUploadMode('link');
                    setUploadError('');
                  }}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    uploadMode === 'link'
                      ? 'bg-[#fffdf9] text-[#7c2d12] shadow-sm'
                      : 'text-[#7c5b43]'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Cloud Link
                </button>
              </div>

              {uploadMode === 'drive' ? (
                !driveConn ? (
                  <div className="rounded-xl border border-[#e3d2bd] bg-[#fff9f0] p-6 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#3e2719]">
                      Connect your Google Drive to upload
                    </p>
                    <p className="text-xs text-[#7c5b43] leading-relaxed max-w-sm mx-auto">
                      Files up to 100 MB upload straight to your Drive&rsquo;s CSE-C Class Files
                      folder and are shared view-only with students.
                    </p>
                    <div className="pt-1 flex justify-center">
                      <GoogleSignInButton
                        onClick={handleConnectDrive}
                        loading={driveConnecting}
                        label="Sign in with Google"
                        theme="faculty"
                      />
                    </div>
                    {driveError && (
                      <p className="text-xs leading-relaxed text-[#9a3412] bg-[#fdeee9] border border-[#f2c6b4] rounded-lg px-3 py-2 text-left">
                        {driveError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      onChange={(e) => {
                        const f = e.target.files?.[0] || null;
                        setSelectedFile(f);
                        if (f && !customName) setCustomName(f.name);
                        setUploadError('');
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full rounded-xl border-2 border-dashed border-[#dfc7ab] bg-[#fff9f0] hover:bg-[#fef3e1] px-5 py-6 text-center transition-colors cursor-pointer"
                    >
                      <Upload className="w-6 h-6 mx-auto text-[#b45309] mb-2" />
                      <p className="text-sm font-semibold text-[#3e2719]">
                        {selectedFile ? selectedFile.name : 'Choose a file for Google Drive'}
                      </p>
                      <p className="text-xs text-[#866750] mt-1">
                        {selectedFile
                          ? `${formatBytes(selectedFile.size)} · Uploads to ${driveConn.account.email}`
                          : 'PDF, PPTX, DOCX, videos, ZIP, code (up to 100 MB per file)'}
                      </p>
                    </button>
                  </div>
                )
              ) : uploadMode === 'file' ? (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setSelectedFile(f);
                      if (f && !customName) setCustomName(f.name);
                      setUploadError('');
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full rounded-xl border-2 border-dashed border-[#dfc7ab] bg-[#fff9f0] hover:bg-[#fef3e1] px-5 py-6 text-center transition-colors cursor-pointer"
                  >
                    <Upload className="w-6 h-6 mx-auto text-[#b45309] mb-2" />
                    <p className="text-sm font-semibold text-[#3e2719]">
                      {selectedFile ? selectedFile.name : 'Choose a file from your device'}
                    </p>
                    <p className="text-xs text-[#866750] mt-1">
                      {selectedFile
                        ? `${formatBytes(selectedFile.size)} · Ready to upload`
                        : 'PDF, PPTX, DOCX, code files, images, ZIP (up to 6 MB stored directly)'}
                    </p>
                  </button>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Resource URL (Drive / OneDrive / GitHub)
                  </label>
                  <input
                    type="url"
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3.5 py-2.5 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Display File Name
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Operating_Systems_Unit1.pdf"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
                {duplicatePreview && (
                  <p className="mt-1.5 text-xs font-medium text-[#b45309]">
                    A matching file already exists — this upload will be automatically saved as a
                    numbered duplicate copy.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={uploadSubject}
                    onChange={(e) => setUploadSubject(e.target.value)}
                    placeholder="e.g. Data Structures"
                    className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Share With
                  </label>
                  <select
                    value={uploadBatch}
                    onChange={(e) => setUploadBatch(e.target.value as TargetBatch)}
                    className="w-full px-3 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  >
                    <option value="ALL">All CSE-C</option>
                    <option value="23X">23X IDs</option>
                    <option value="24X">24X IDs</option>
                    <option value="25X">25X IDs</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Description / Forwarding Note
                </label>
                <textarea
                  rows={2}
                  value={uploadNote}
                  onChange={(e) => setUploadNote(e.target.value)}
                  placeholder="Optional note students will see alongside this file…"
                  className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
              </div>

              <label className="flex items-center gap-2.5 text-sm font-medium text-[#3e2719] cursor-pointer">
                <input
                  type="checkbox"
                  checked={uploadForwardNow}
                  onChange={(e) => setUploadForwardNow(e.target.checked)}
                  className="accent-[#b45309] w-4 h-4"
                />
                Forward directly to students right after upload
              </label>

              {uploadError && (
                <p className="text-xs px-3.5 py-2.5 rounded-lg bg-[#fdeee9] border border-[#f2c6b4] text-[#9a3412]">
                  {uploadError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#efe3d4] bg-[#fffaf3]">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#7c5b43] hover:bg-[#f2e5d5] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || (uploadMode === 'drive' && !driveConn)}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Uploading…
                  </>
                ) : uploadMode === 'drive' ? (
                  uploadForwardNow ? (
                    <>
                      <Send className="w-4 h-4" />
                      Upload to Drive &amp; Forward
                    </>
                  ) : (
                    'Save to Drive'
                  )
                ) : uploadForwardNow ? (
                  <>
                    <Send className="w-4 h-4" />
                    Upload &amp; Forward
                  </>
                ) : (
                  'Save as Draft'
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename / Edit File Modal */}
      {editingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#8c6747]/30"
          onClick={() => setEditingFile(null)}
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleEditSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#fffdf9] border border-[#eadbc8] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#efe3d4]">
              <h2 className="font-display text-lg font-semibold text-[#3e2719]">
                Rename / Edit File
              </h2>
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="p-1.5 rounded-lg text-[#866750] hover:bg-[#f5ebde] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  File Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                    Share With
                  </label>
                  <select
                    value={editBatch}
                    onChange={(e) => setEditBatch(e.target.value as TargetBatch)}
                    className="w-full px-3 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                  >
                    <option value="ALL">All CSE-C</option>
                    <option value="23X">23X IDs</option>
                    <option value="24X">24X IDs</option>
                    <option value="25X">25X IDs</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Student Forward Note
                </label>
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
              </div>

              <label className="flex items-center gap-2 text-sm font-medium text-[#3e2719] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editForwarded}
                  onChange={(e) => setEditForwarded(e.target.checked)}
                  className="accent-[#b45309] w-4 h-4"
                />
                Visible to students (forwarded)
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#efe3d4] bg-[#fffaf3]">
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="px-4 py-2 text-sm font-medium text-[#7c5b43] hover:bg-[#f2e5d5] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-5 py-2 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl cursor-pointer disabled:opacity-60"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Forward Control Modal */}
      {forwardingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#8c6747]/30"
          onClick={() => setForwardingFile(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#fffdf9] border border-[#eadbc8] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#efe3d4]">
              <h2 className="font-display text-lg font-semibold text-[#3e2719]">
                Forward to Students
              </h2>
              <button
                type="button"
                onClick={() => setForwardingFile(null)}
                className="p-1.5 rounded-lg text-[#866750] hover:bg-[#f5ebde] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm font-medium text-[#3e2719] break-words">
                {forwardingFile.fileName}
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Send to
                </label>
                <select
                  value={forwardBatch}
                  onChange={(e) => setForwardBatch(e.target.value as TargetBatch)}
                  className="w-full px-3 py-2.5 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                >
                  <option value="ALL">All CSE-C Students</option>
                  <option value="23X">23X IDs Only</option>
                  <option value="24X">24X IDs Only</option>
                  <option value="25X">25X IDs Only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5c3d28] mb-1.5">
                  Note for Students (optional)
                </label>
                <textarea
                  rows={2}
                  value={forwardNoteInput}
                  onChange={(e) => setForwardNoteInput(e.target.value)}
                  placeholder="e.g. Please review before Friday's lab session."
                  className="w-full px-3.5 py-2 text-sm bg-[#fffaf2] border border-[#e3d2bd] rounded-xl text-[#3e2719] outline-none focus:border-[#b45309]"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#efe3d4] bg-[#fffaf3]">
              {forwardingFile.forwardedToStudents ? (
                <button
                  type="button"
                  disabled={savingForward}
                  onClick={() => handleConfirmForward(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#9a3412] bg-[#fdeee9] hover:bg-[#fad8ce] rounded-lg cursor-pointer"
                >
                  Move to Draft
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setForwardingFile(null)}
                  className="px-4 py-2 text-sm font-medium text-[#7c5b43] hover:bg-[#f2e5d5] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingForward}
                  onClick={() => handleConfirmForward(true)}
                  className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-[#fffdf9] bg-[#b45309] hover:bg-[#9a3412] rounded-xl cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-4 h-4" />
                  {forwardingFile.forwardedToStudents ? 'Update Forward' : 'Forward Now'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deletingFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#8c6747]/30"
          onClick={() => setDeletingFile(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#fffdf9] border border-[#eadbc8] p-6 shadow-2xl"
          >
            <h2 className="font-display text-lg font-semibold text-[#3e2719]">Delete file?</h2>
            <p className="mt-2 text-sm text-[#74543e] break-words">
              &ldquo;{deletingFile.fileName}&rdquo; will be permanently removed for both faculty and
              students.
              {deletingFile.storageMode === 'external' &&
                isGoogleDriveUrl(deletingFile.externalUrl) &&
                driveConn &&
                ' If this file is stored in your connected Google Drive, it will also be deleted from Drive.'}
            </p>
            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeletingFile(null)}
                className="px-4 py-2 text-sm font-medium text-[#7c5b43] hover:bg-[#f2e5d5] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirm}
                className="px-4 py-2 text-sm font-semibold text-[#fffdf9] bg-[#c2410c] hover:bg-[#9a3412] rounded-xl cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}

      <FilePreviewModal file={previewFile} theme="faculty" onClose={() => setPreviewFile(null)} />
    </div>
  );
}
