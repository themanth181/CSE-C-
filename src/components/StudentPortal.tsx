import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Download,
  ExternalLink,
  Eye,
  FileText,
  LayoutGrid,
  List,
  LogOut,
  Megaphone,
  MessageSquare,
  Pin,
  Search,
  X,
} from 'lucide-react';
import { loadFileBlob, subscribeForwardedFiles, subscribeMessages } from '../lib/db';
import { getDriveDownloadUrl, isGoogleDriveUrl } from '../lib/googleDrive';
import {
  formatBytes,
  formatShortDate,
  formatTimestamp,
  isValidHttpUrl,
  type ClassFileRecord,
  type ClassMessageRecord,
  type FileCategory,
  type SessionState,
} from '../lib/types';
import { categoryLabel, FileTypeIcon } from './FileIcon';
import { FilePreviewModal } from './FilePreviewModal';

interface StudentPortalProps {
  session: SessionState;
  onLogout: () => void;
}

type StudentTab = 'files' | 'chat';
type ViewMode = 'grid' | 'list';

const HERO_BANNER_SRC = '/src/assets/images/student_portal_hero_1798475719644.jpg';

const CATEGORY_FILTERS: { id: 'all' | FileCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'pdf', label: 'PDF' },
  { id: 'slides', label: 'Slides' },
  { id: 'document', label: 'Docs' },
  { id: 'code', label: 'Code' },
  { id: 'image', label: 'Images' },
  { id: 'spreadsheet', label: 'Sheets' },
  { id: 'link', label: 'Links' },
];

function categoryAccent(category: FileCategory): {
  iconBg: string;
  iconText: string;
  topRule: string;
} {
  switch (category) {
    case 'pdf':
      return {
        iconBg: 'bg-rose-50',
        iconText: 'text-rose-700',
        topRule: 'bg-rose-500/80',
      };
    case 'slides':
      return {
        iconBg: 'bg-indigo-50',
        iconText: 'text-indigo-700',
        topRule: 'bg-indigo-500/80',
      };
    case 'document':
      return {
        iconBg: 'bg-sky-50',
        iconText: 'text-sky-700',
        topRule: 'bg-sky-500/80',
      };
    case 'code':
      return {
        iconBg: 'bg-slate-100',
        iconText: 'text-slate-800',
        topRule: 'bg-slate-700/80',
      };
    case 'spreadsheet':
      return {
        iconBg: 'bg-emerald-50',
        iconText: 'text-emerald-700',
        topRule: 'bg-emerald-500/80',
      };
    case 'image':
      return {
        iconBg: 'bg-violet-50',
        iconText: 'text-violet-700',
        topRule: 'bg-violet-500/80',
      };
    case 'archive':
      return {
        iconBg: 'bg-amber-50',
        iconText: 'text-amber-700',
        topRule: 'bg-amber-500/80',
      };
    case 'link':
      return {
        iconBg: 'bg-teal-50',
        iconText: 'text-teal-700',
        topRule: 'bg-teal-500/80',
      };
    default:
      return {
        iconBg: 'bg-blue-50',
        iconText: 'text-blue-800',
        topRule: 'bg-blue-700/80',
      };
  }
}

function getInitials(name: string): string {
  const parts = name
    .replace(/^(dr|prof|mr|mrs|ms)\.?\s+/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StudentPortal({ session, onLogout }: StudentPortalProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('files');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [files, setFiles] = useState<ClassFileRecord[]>([]);
  const [messages, setMessages] = useState<ClassMessageRecord[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [chatQuery, setChatQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FileCategory>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [previewFile, setPreviewFile] = useState<ClassFileRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const studentBatch = session.batch || 'ALL';

  useEffect(() => {
    const unsubFiles = subscribeForwardedFiles(
      (list) => {
        setFiles(list);
        setLoadError(null);
        setLoadingFiles(false);
      },
      (err) => {
        console.error('Failed to load student files:', err);
        setLoadError(err.message || 'Unable to load files from the database.');
        setLoadingFiles(false);
      },
    );
    const unsubMsgs = subscribeMessages(
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      (err) => {
        console.error('Failed to load class messages:', err);
        setLoadingMessages(false);
      },
    );
    return () => {
      unsubFiles();
      unsubMsgs();
    };
  }, []);

  const batchFiles = useMemo(
    () => files.filter((f) => f.targetBatch === 'ALL' || f.targetBatch === studentBatch),
    [files, studentBatch],
  );

  const subjectSummaries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const f of batchFiles) {
      const key = f.subject.trim() || 'General CSE';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [batchFiles]);

  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return batchFiles.filter((f) => {
      if (categoryFilter !== 'all' && f.fileCategory !== categoryFilter) return false;
      if (subjectFilter !== 'ALL' && (f.subject.trim() || 'General CSE') !== subjectFilter) {
        return false;
      }
      if (!q) return true;
      return (
        f.fileName.toLowerCase().includes(q) ||
        f.subject.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.facultyName.toLowerCase().includes(q) ||
        f.extension.toLowerCase().includes(q) ||
        f.forwardNote.toLowerCase().includes(q)
      );
    });
  }, [batchFiles, categoryFilter, subjectFilter, searchQuery]);

  const batchMessages = useMemo(() => {
    const filtered = messages.filter(
      (m) => m.targetBatch === 'ALL' || m.targetBatch === studentBatch,
    );
    return [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const ta = a.createdAt?.toMillis?.() ?? 0;
      const tb = b.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });
  }, [messages, studentBatch]);

  const visibleMessages = useMemo(() => {
    const q = chatQuery.trim().toLowerCase();
    if (!q) return batchMessages;
    return batchMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.facultyName.toLowerCase().includes(q) ||
        m.subject.toLowerCase().includes(q) ||
        m.attachmentFileName.toLowerCase().includes(q),
    );
  }, [batchMessages, chatQuery]);

  const handleQuickDownload = async (file: ClassFileRecord) => {
    if (file.storageMode === 'external' && file.externalUrl && isValidHttpUrl(file.externalUrl)) {
      const a = document.createElement('a');
      a.href = getDriveDownloadUrl(file.externalUrl) || file.externalUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }
    setDownloadingId(file.fileId);
    try {
      const blob = await loadFileBlob(file);
      if (!blob) {
        setPreviewFile(file);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setDownloadingId(null);
    }
  };

  const openAttachedFile = (fileId: string) => {
    const match = files.find((f) => f.fileId === fileId);
    if (match) setPreviewFile(match);
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setSubjectFilter('ALL');
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) || categoryFilter !== 'all' || subjectFilter !== 'ALL';

  return (
    <div className="min-h-screen bg-[#f3f6fb] text-slate-900">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200/90 px-6 md:px-10 py-3.5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <div className="font-display text-lg font-bold tracking-tight text-[#0c234b] whitespace-nowrap shrink-0">
            CSE-C
          </div>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`inline-flex items-center gap-2 py-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'files'
                  ? 'border-blue-800 text-blue-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              Files
              <span className="text-xs font-mono-tabular text-slate-400">
                {batchFiles.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-2 py-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'chat'
                  ? 'border-blue-800 text-blue-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              Class Chat
              <span className="text-xs font-mono-tabular text-slate-400">
                {batchMessages.length}
              </span>
            </button>
          </nav>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 md:px-10 py-8 space-y-6">
        {/* Elevated Architectural Hero Card */}
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0b1f3f] via-[#123060] to-[#0a1830] text-white shadow-[0_20px_50px_-24px_rgba(11,31,63,0.45)]">
          {!heroImgFailed && (
            <img
              src={HERO_BANNER_SRC}
              alt="Abstract sapphire glass computing architecture"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center opacity-55"
            />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#081730]/95 via-[#0e264d]/82 to-[#0b1e3b]/45"
            aria-hidden="true"
          />

          <div className="relative z-10 px-7 py-9 md:px-10 md:py-11 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
            <div className="max-w-2xl">
              <p className="text-xs font-medium tracking-wide text-sky-200">
                Student Portal · CSE-C · Roll No.{' '}
                <span className="font-mono-tabular">{session.userId}</span>
              </p>
              <h1 className="font-display text-3xl md:text-4xl font-semibold tracking-tight text-white mt-2 text-balance">
                {activeTab === 'files'
                  ? `Welcome back, ${session.userId}`
                  : 'Faculty Broadcast Channel'}
              </h1>
              <p className="mt-2.5 text-sm md:text-[15px] leading-relaxed text-slate-200 max-w-xl">
                {activeTab === 'files'
                  ? 'Access lecture notes, lab sheets, and study links forwarded by CSE-C faculty, all organized in one workspace.'
                  : 'Read-only class announcements, exam notices, and pinned updates directly from your CSE-C faculty.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {activeTab === 'files' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#0b1f3f] bg-white hover:bg-sky-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <MessageSquare className="w-4 h-4" />
                  Open Class Chat
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('files')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-[#0b1f3f] bg-white hover:bg-sky-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <FileText className="w-4 h-4" />
                  Browse Class Files
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Clean 2-Column Summary Strip directly below hero */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-xl border border-slate-200/80 px-5 py-4 flex items-center gap-4">
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-display font-semibold text-slate-900 tabular-nums leading-none">
                {batchFiles.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Available {batchFiles.length === 1 ? 'file' : 'files'} · {subjectSummaries.length}{' '}
                {subjectSummaries.length === 1 ? 'subject' : 'subjects'}
              </p>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200/80 px-5 py-4 flex items-center gap-4">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <p className="text-2xl font-display font-semibold text-slate-900 tabular-nums leading-none">
                {batchMessages.length}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Faculty {batchMessages.length === 1 ? 'announcement' : 'announcements'}
              </p>
            </div>
          </div>
        </section>

        {loadError && (
          <div className="px-5 py-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
            Could not load files: {loadError}
          </div>
        )}

        {activeTab === 'files' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Main File Browser Column */}
            <section className="lg:col-span-8 space-y-5 min-w-0">
              {/* Search & View Toggle Toolbar */}
              <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search files by title, subject, faculty, or extension…"
                      className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 outline-none focus:bg-white focus:border-blue-700 focus:ring-2 focus:ring-blue-700/10 transition-colors"
                    />
                  </div>

                  <div
                    className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
                    role="group"
                    aria-label="File view mode"
                  >
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      className={`p-2 rounded-md transition-colors cursor-pointer ${
                        viewMode === 'grid'
                          ? 'bg-white text-blue-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                      aria-label="Grid view"
                      title="Grid view"
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('list')}
                      className={`p-2 rounded-md transition-colors cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-white text-blue-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                      aria-label="List view"
                      title="List view"
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
                    {CATEGORY_FILTERS.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategoryFilter(cat.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          categoryFilter === cat.id
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:text-blue-950 cursor-pointer whitespace-nowrap px-2 py-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reset filters
                    </button>
                  )}
                </div>

                {subjectFilter !== 'ALL' && (
                  <p className="text-xs text-slate-600 pt-1">
                    Showing subject:{' '}
                    <span className="font-semibold text-slate-900">{subjectFilter}</span>
                  </p>
                )}
              </div>

              {loadingFiles ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-48 rounded-xl bg-white border border-slate-200 animate-pulse"
                    />
                  ))}
                </div>
              ) : visibleFiles.length === 0 ? (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-12 text-center">
                  <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center text-blue-700 mb-3">
                    <FileText className="w-6 h-6" />
                  </div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    {hasActiveFilters ? 'No matching files found' : 'No files forwarded yet'}
                  </h2>
                  <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                    {hasActiveFilters
                      ? 'Try adjusting your search query, subject, or file type filter.'
                      : 'Lecture notes, slides, and assignments forwarded by your faculty will appear here automatically.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer"
                    >
                      Show all files
                    </button>
                  )}
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {visibleFiles.map((file) => {
                    const accent = categoryAccent(file.fileCategory);
                    return (
                      <article
                        key={file.fileId}
                        className="group relative bg-white border border-slate-200/85 rounded-xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-18px_rgba(15,23,42,0.22)] hover:border-slate-300"
                      >
                        <div className={`h-1 w-full ${accent.topRule}`} aria-hidden="true" />
                        <div className="p-5 flex-1 flex flex-col">
                          <div className="flex items-start justify-between gap-3">
                            <div
                              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${accent.iconBg} ${accent.iconText}`}
                            >
                              <FileTypeIcon category={file.fileCategory} className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-medium text-slate-500 tabular-nums whitespace-nowrap">
                              {categoryLabel(file.fileCategory)}
                              <span aria-hidden="true"> · </span>
                              {formatBytes(file.sizeBytes)}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => setPreviewFile(file)}
                            className="mt-4 text-left font-display text-[17px] font-semibold text-slate-900 group-hover:text-blue-800 transition-colors line-clamp-2 cursor-pointer"
                          >
                            {file.fileName}
                          </button>

                          <p className="mt-1.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                            <span className="font-medium text-slate-700">{file.subject}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortDate(file.createdAt)}</span>
                            {file.storageMode === 'external' && isGoogleDriveUrl(file.externalUrl) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-blue-800 font-medium">Google Drive</span>
                              </>
                            )}
                            {file.isDuplicate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-700 font-medium">Duplicate copy</span>
                              </>
                            )}
                          </p>

                          {(file.forwardNote || file.description) && (
                            <p className="mt-3 text-xs leading-relaxed text-slate-600 line-clamp-2">
                              {file.forwardNote || file.description}
                            </p>
                          )}

                          <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-slate-100">
                            <span className="text-xs text-slate-500 truncate min-w-0">
                              By {file.facultyName}
                            </span>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPreviewFile(file)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuickDownload(file)}
                                disabled={downloadingId === file.fileId}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                              >
                                {file.storageMode === 'external' && !isGoogleDriveUrl(file.externalUrl) ? (
                                  <>
                                    <ExternalLink className="w-3.5 h-3.5" />
                                    Open
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3.5 h-3.5" />
                                    {downloadingId === file.fileId ? 'Loading…' : 'Get'}
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="bg-white border border-slate-200/85 rounded-xl divide-y divide-slate-100 overflow-hidden">
                  {visibleFiles.map((file) => {
                    const accent = categoryAccent(file.fileCategory);
                    return (
                      <article
                        key={file.fileId}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50/80 transition-colors"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${accent.iconBg} ${accent.iconText}`}
                          >
                            <FileTypeIcon category={file.fileCategory} className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setPreviewFile(file)}
                              className="text-left font-display text-base font-semibold text-slate-900 hover:text-blue-800 transition-colors truncate block max-w-full cursor-pointer"
                            >
                              {file.fileName}
                            </button>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                              <span className="font-medium text-slate-700">{file.subject}</span>
                              <span aria-hidden="true">·</span>
                              <span>{categoryLabel(file.fileCategory)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                              <span aria-hidden="true">·</span>
                              <span>By {file.facultyName}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatShortDate(file.createdAt)}</span>
                              {file.storageMode === 'external' && isGoogleDriveUrl(file.externalUrl) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-blue-800 font-medium">Google Drive</span>
                                </>
                              )}
                              {file.isDuplicate && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700 font-medium">Duplicate</span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 pl-13 sm:pl-0">
                          <button
                            type="button"
                            onClick={() => setPreviewFile(file)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickDownload(file)}
                            disabled={downloadingId === file.fileId}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {file.storageMode === 'external' && !isGoogleDriveUrl(file.externalUrl) ? (
                              <>
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5" />
                                {downloadingId === file.fileId ? 'Loading…' : 'Download'}
                              </>
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Side Column: Latest Faculty Broadcasts + Subjects Filter */}
            <aside className="lg:col-span-4 space-y-6">
              {/* Recent Faculty Broadcasts */}
              <div className="bg-white border border-slate-200/85 rounded-xl p-5">
                <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Latest Broadcasts
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('chat')}
                    className="text-xs font-semibold text-blue-800 hover:text-blue-950 cursor-pointer whitespace-nowrap"
                  >
                    View all
                  </button>
                </div>

                {loadingMessages ? (
                  <div className="mt-4 space-y-3">
                    {[1, 2].map((n) => (
                      <div key={n} className="h-16 rounded-lg bg-slate-100 animate-pulse" />
                    ))}
                  </div>
                ) : batchMessages.length === 0 ? (
                  <p className="py-6 text-xs text-slate-500 text-center">
                    No faculty announcements posted yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {batchMessages.slice(0, 3).map((msg) => (
                      <div key={msg.messageId} className="py-3.5">
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-full bg-blue-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                            {getInitials(msg.facultyName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                              <span className="truncate">{msg.facultyName}</span>
                              {msg.pinned && (
                                <Pin className="w-3 h-3 text-blue-700 shrink-0" aria-label="Pinned" />
                              )}
                            </p>
                            <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                              {msg.text}
                            </p>
                            {msg.attachmentFileId && msg.attachmentFileName && (
                              <button
                                type="button"
                                onClick={() => openAttachedFile(msg.attachmentFileId)}
                                className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:text-blue-950 cursor-pointer max-w-full"
                              >
                                <FileText className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{msg.attachmentFileName}</span>
                              </button>
                            )}
                            <p className="mt-1.5 text-[11px] text-slate-400">
                              {formatShortDate(msg.createdAt)}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Subjects Quick Filter */}
              <div className="bg-white border border-slate-200/85 rounded-xl p-5">
                <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-100">
                  <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-blue-800" />
                    Subjects
                  </h2>
                  {subjectFilter !== 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setSubjectFilter('ALL')}
                      className="text-xs font-medium text-blue-800 hover:text-blue-950 cursor-pointer"
                    >
                      All
                    </button>
                  )}
                </div>

                {subjectSummaries.length === 0 ? (
                  <p className="py-5 text-xs text-slate-500 text-center">
                    Subjects will appear here once faculty forward files.
                  </p>
                ) : (
                  <div className="mt-2 space-y-1">
                    <button
                      type="button"
                      onClick={() => setSubjectFilter('ALL')}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                        subjectFilter === 'ALL'
                          ? 'bg-blue-50 text-blue-900 font-semibold'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="truncate">All Subjects</span>
                      <span className="text-xs font-mono-tabular">{batchFiles.length}</span>
                    </button>
                    {subjectSummaries.map((sub) => (
                      <button
                        key={sub.name}
                        type="button"
                        onClick={() => setSubjectFilter(sub.name)}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                          subjectFilter === sub.name
                            ? 'bg-blue-50 text-blue-900 font-semibold'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        <span className="truncate">{sub.name}</span>
                        <span className="text-xs font-mono-tabular">{sub.count}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        ) : (
          <section className="max-w-4xl space-y-5">
            {/* Read-only notice + Search announcements */}
            <div className="bg-white border border-slate-200/85 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-xs text-slate-600">
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-800 flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4" />
                </div>
                <span>
                  Read-only broadcast channel — only authorized CSE-C faculty members can post
                  announcements here.
                </span>
              </div>

              <div className="relative w-full md:w-72 shrink-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={chatQuery}
                  onChange={(e) => setChatQuery(e.target.value)}
                  placeholder="Search announcements…"
                  className="w-full pl-10 pr-4 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder-slate-400 outline-none focus:bg-white focus:border-blue-700"
                />
              </div>
            </div>

            {loadingMessages ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-28 rounded-xl bg-white border border-slate-200 animate-pulse"
                  />
                ))}
              </div>
            ) : visibleMessages.length === 0 ? (
              <div className="bg-white border border-slate-200/85 rounded-2xl p-12 text-center">
                <div className="mx-auto w-12 h-12 rounded-xl bg-blue-50 flex items-center justify-center text-blue-700 mb-3">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  {chatQuery.trim() ? 'No matching announcements' : 'No announcements yet'}
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  {chatQuery.trim()
                    ? 'Try clearing your search term to see all faculty broadcasts.'
                    : 'Faculty announcements, exam notices, and class instructions will appear here.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleMessages.map((msg) => (
                  <article
                    key={msg.messageId}
                    className={`rounded-xl border p-6 transition-shadow hover:shadow-sm ${
                      msg.pinned
                        ? 'bg-blue-50/55 border-blue-200'
                        : 'bg-white border-slate-200/85'
                    }`}
                  >
                    <div className="flex items-start gap-3.5">
                      <div
                        className={`w-10 h-10 rounded-full text-sm font-semibold flex items-center justify-center shrink-0 ${
                          msg.pinned
                            ? 'bg-blue-800 text-white'
                            : 'bg-slate-800 text-white'
                        }`}
                      >
                        {getInitials(msg.facultyName)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            {msg.facultyName}
                          </h3>
                          {msg.pinned && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-800">
                              <Pin className="w-3 h-3" />
                              Pinned
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                          {msg.subject && (
                            <span className="font-medium text-slate-700">{msg.subject}</span>
                          )}
                          {msg.subject && <span aria-hidden="true">·</span>}
                          <span>
                            {msg.targetBatch === 'ALL' ? 'All CSE-C' : `${msg.targetBatch} IDs`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(msg.createdAt)}</span>
                        </p>

                        <p className="mt-3.5 text-sm md:text-[15px] leading-relaxed text-slate-800 whitespace-pre-wrap">
                          {msg.text}
                        </p>

                        {msg.attachmentFileId && msg.attachmentFileName && (
                          <button
                            type="button"
                            onClick={() => openAttachedFile(msg.attachmentFileId)}
                            className="mt-4 inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-xs font-semibold text-slate-800 hover:text-blue-900 transition-colors cursor-pointer max-w-full"
                          >
                            <FileText className="w-4 h-4 text-blue-800 shrink-0" />
                            <span className="truncate max-w-sm">{msg.attachmentFileName}</span>
                            <ArrowRight className="w-3.5 h-3.5 opacity-70 shrink-0" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <FilePreviewModal file={previewFile} theme="student" onClose={() => setPreviewFile(null)} />
    </div>
  );
}
