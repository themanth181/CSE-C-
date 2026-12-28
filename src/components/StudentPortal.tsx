import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  LogOut,
  Megaphone,
  MessageSquare,
  Pin,
  Search,
} from 'lucide-react';
import { loadFileBlob, subscribeForwardedFiles, subscribeMessages } from '../lib/db';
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

export function StudentPortal({ session, onLogout }: StudentPortalProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>('files');
  const [files, setFiles] = useState<ClassFileRecord[]>([]);
  const [messages, setMessages] = useState<ClassMessageRecord[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FileCategory>('all');
  const [previewFile, setPreviewFile] = useState<ClassFileRecord | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const studentBatch = session.batch || 'ALL';

  useEffect(() => {
    const unsubFiles = subscribeForwardedFiles(
      (list) => {
        setFiles(list);
        setLoadingFiles(false);
      },
      () => setLoadingFiles(false),
    );
    const unsubMsgs = subscribeMessages(
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => setLoadingMessages(false),
    );
    return () => {
      unsubFiles();
      unsubMsgs();
    };
  }, []);

  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return files.filter((f) => {
      if (f.targetBatch !== 'ALL' && f.targetBatch !== studentBatch) return false;
      if (categoryFilter !== 'all' && f.fileCategory !== categoryFilter) return false;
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
  }, [files, studentBatch, categoryFilter, searchQuery]);

  const visibleMessages = useMemo(() => {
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

  const handleQuickDownload = async (file: ClassFileRecord) => {
    if (file.storageMode === 'external' && file.externalUrl && isValidHttpUrl(file.externalUrl)) {
      const a = document.createElement('a');
      a.href = file.externalUrl;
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

  return (
    <div className="min-h-screen bg-[#f6f8fc] text-slate-900">
      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/95 border-b border-slate-200 px-6 md:px-10 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <div className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            CSE-C
          </div>

          <nav className="flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`inline-flex items-center gap-2 py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'files'
                  ? 'border-blue-800 text-blue-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              Files
              <span className="text-xs font-mono-tabular text-slate-400">
                {visibleFiles.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex items-center gap-2 py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'chat'
                  ? 'border-blue-800 text-blue-900 font-semibold'
                  : 'border-transparent text-slate-500 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              Class Chat
              <span className="text-xs font-mono-tabular text-slate-400">
                {visibleMessages.length}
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

      <main className="max-w-6xl mx-auto px-6 md:px-10 py-10">
        {/* Clean editorial welcome header */}
        <section className="flex flex-col md:flex-row md:items-end md:justify-between gap-4 pb-8 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-blue-800 tracking-wide">
              Student Portal · Batch {studentBatch}
            </p>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-slate-900 mt-1">
              {activeTab === 'files' ? 'Shared Class Files' : 'Faculty Broadcast Chat'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              Signed in as{' '}
              <span className="font-mono-tabular font-semibold text-slate-800">
                {session.userId}
              </span>
              <span aria-hidden="true"> · </span>
              {activeTab === 'files'
                ? 'Search, preview, and download files forwarded by your faculty.'
                : 'Announcements posted directly by CSE-C faculty members.'}
            </p>
          </div>

          <div className="flex items-center gap-6 text-xs text-slate-500">
            <div>
              <span className="block text-xl font-display font-semibold text-slate-900 tabular-nums">
                {files.filter((f) => f.targetBatch === 'ALL' || f.targetBatch === studentBatch).length}
              </span>
              <span>Available files</span>
            </div>
            <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
            <div>
              <span className="block text-xl font-display font-semibold text-slate-900 tabular-nums">
                {visibleMessages.length}
              </span>
              <span>Faculty messages</span>
            </div>
          </div>
        </section>

        {activeTab === 'files' ? (
          <section className="mt-8 space-y-6">
            {/* Search & interactive category filter bar */}
            <div className="flex flex-col lg:flex-row lg:items-center gap-4">
              <div className="relative flex-1 max-w-xl">
                <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by file name, subject, faculty, or type…"
                  className="w-full pl-11 pr-4 py-2.5 text-sm bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-700/10"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
                {CATEGORY_FILTERS.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      categoryFilter === cat.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {loadingFiles ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-20 rounded-xl bg-white border border-slate-200 animate-pulse"
                  />
                ))}
              </div>
            ) : visibleFiles.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
                <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                  <FileText className="w-6 h-6" />
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  {searchQuery || categoryFilter !== 'all'
                    ? 'No matching files found'
                    : 'No files forwarded yet'}
                </h2>
                <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                  {searchQuery || categoryFilter !== 'all'
                    ? 'Try clearing your search term or switching the file type filter.'
                    : 'When your faculty forward lecture notes, slides, or assignments to CSE-C, they will appear here automatically.'}
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                {visibleFiles.map((file) => (
                  <article
                    key={file.fileId}
                    className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-6 py-5 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-800 flex items-center justify-center shrink-0">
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
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">{file.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span>{categoryLabel(file.fileCategory)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                          <span aria-hidden="true">·</span>
                          <span>By {file.facultyName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDate(file.createdAt)}</span>
                          {file.isDuplicate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-700 font-medium">Duplicate copy</span>
                            </>
                          )}
                        </div>
                        {(file.description || file.forwardNote) && (
                          <p className="mt-1.5 text-xs text-slate-600 line-clamp-2">
                            {file.forwardNote || file.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pl-15 md:pl-0">
                      <button
                        type="button"
                        onClick={() => setPreviewFile(file)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => handleQuickDownload(file)}
                        disabled={downloadingId === file.fileId}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                      >
                        {file.storageMode === 'external' ? (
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
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="mt-8 max-w-3xl space-y-5">
            {/* Read-only notice (no message composer for students) */}
            <div className="flex items-center gap-3 px-5 py-3.5 rounded-xl bg-blue-50/70 border border-blue-100 text-xs text-blue-900">
              <Megaphone className="w-4 h-4 text-blue-700 shrink-0" />
              <span>
                Read-only broadcast channel — only authorized CSE-C faculty members can post
                messages here. Updates appear live.
              </span>
            </div>

            {loadingMessages ? (
              <div className="space-y-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 rounded-xl bg-white border border-slate-200 animate-pulse"
                  />
                ))}
              </div>
            ) : visibleMessages.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
                <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
                  <MessageSquare className="w-6 h-6" />
                </div>
                <h2 className="font-display text-lg font-semibold text-slate-900">
                  No announcements yet
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Faculty announcements, exam notices, and class instructions will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {visibleMessages.map((msg) => (
                  <article
                    key={msg.messageId}
                    className={`rounded-2xl border p-6 ${
                      msg.pinned
                        ? 'bg-blue-50/40 border-blue-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span>{msg.facultyName}</span>
                          {msg.pinned && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-800">
                              <Pin className="w-3 h-3" />
                              Pinned
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2">
                          {msg.subject && <span>{msg.subject}</span>}
                          {msg.subject && <span aria-hidden="true">·</span>}
                          <span>
                            {msg.targetBatch === 'ALL' ? 'All Batches' : `Batch ${msg.targetBatch}`}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(msg.createdAt)}</span>
                        </p>
                      </div>
                    </div>

                    <p className="mt-3.5 text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                      {msg.text}
                    </p>

                    {msg.attachmentFileId && msg.attachmentFileName && (
                      <button
                        type="button"
                        onClick={() => openAttachedFile(msg.attachmentFileId)}
                        className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-100 hover:bg-blue-50 text-xs font-medium text-slate-800 hover:text-blue-900 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-700" />
                        <span className="truncate max-w-xs">{msg.attachmentFileName}</span>
                      </button>
                    )}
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
