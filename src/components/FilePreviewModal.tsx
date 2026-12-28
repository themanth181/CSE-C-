import { useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, X } from 'lucide-react';
import { loadFileBlob } from '../lib/db';
import { getDriveDownloadUrl, getDrivePreviewUrl, isGoogleDriveUrl } from '../lib/googleDrive';
import { formatBytes, formatTimestamp, isValidHttpUrl, type ClassFileRecord } from '../lib/types';
import { categoryLabel, FileTypeIcon } from './FileIcon';

interface FilePreviewModalProps {
  file: ClassFileRecord | null;
  theme: 'student' | 'faculty' | 'admin';
  onClose: () => void;
}

export function FilePreviewModal({ file, theme, onClose }: FilePreviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) return;
    let active = true;
    let createdUrl: string | null = null;
    setObjectUrl(null);
    setTextPreview(null);
    setError(null);

    if (file.storageMode === 'external') {
      return;
    }

    setLoading(true);
    loadFileBlob(file)
      .then(async (blob) => {
        if (!active) return;
        if (!blob) {
          setError('File content is not available for inline preview.');
          return;
        }
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);

        if (
          file.fileCategory === 'code' ||
          file.mimeType.startsWith('text/') ||
          ['txt', 'md', 'json', 'csv', 'py', 'java', 'c', 'cpp', 'js', 'ts', 'sql', 'html', 'css'].includes(
            file.extension.toLowerCase(),
          )
        ) {
          const text = await blob.text();
          if (active) setTextPreview(text.slice(0, 60_000));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load file.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [file]);

  if (!file) return null;

  const isFaculty = theme === 'faculty';
  const isAdmin = theme === 'admin';

  const modalClass = isFaculty
    ? 'bg-[#fffdf9] border-[#e8dccd] text-[#3b2618]'
    : isAdmin
      ? 'bg-[#111a2e] border-slate-700 text-slate-100'
      : 'bg-white border-slate-200 text-slate-900';

  const dividerClass = isFaculty
    ? 'border-[#efe5d9]'
    : isAdmin
      ? 'border-slate-800'
      : 'border-slate-200';

  const mutedClass = isFaculty
    ? 'text-[#735743]'
    : isAdmin
      ? 'text-slate-400'
      : 'text-slate-500';

  const primaryBtnClass = isFaculty
    ? 'bg-[#b45309] hover:bg-[#9a3412] text-[#fffdf9]'
    : isAdmin
      ? 'bg-sky-500 hover:bg-sky-400 text-slate-950'
      : 'bg-blue-700 hover:bg-blue-800 text-white';

  const isDriveFile =
    file.storageMode === 'external' && Boolean(file.externalUrl) && isGoogleDriveUrl(file.externalUrl);
  const drivePreviewUrl = isDriveFile ? getDrivePreviewUrl(file.externalUrl) : null;
  const driveDownloadUrl = isDriveFile ? getDriveDownloadUrl(file.externalUrl) : null;

  const handleDownload = () => {
    if (file.storageMode === 'external' && file.externalUrl && isValidHttpUrl(file.externalUrl)) {
      const a = document.createElement('a');
      a.href = driveDownloadUrl || file.externalUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      return;
    }
    if (!objectUrl) return;
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = file.fileName;
    a.click();
  };

  const canExternalOpen =
    file.storageMode === 'external' && file.externalUrl && isValidHttpUrl(file.externalUrl);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isFaculty ? 'bg-[#6c4f37]/30' : 'bg-slate-950/60'
      }`}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${file.fileName}`}
    >
      <div
        className={`w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${modalClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`flex items-start justify-between gap-4 px-6 py-4 border-b ${dividerClass}`}>
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`p-2.5 rounded-lg shrink-0 ${
                isFaculty
                  ? 'bg-[#fef3c7] text-[#9a3412]'
                  : isAdmin
                    ? 'bg-slate-800 text-sky-400'
                    : 'bg-blue-50 text-blue-700'
              }`}
            >
              <FileTypeIcon category={file.fileCategory} className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-semibold truncate">{file.fileName}</h2>
              <p className={`text-xs mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${mutedClass}`}>
                <span>{categoryLabel(file.fileCategory)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{formatBytes(file.sizeBytes)}</span>
                <span aria-hidden="true">·</span>
                <span>{file.subject}</span>
                <span aria-hidden="true">·</span>
                <span>{file.facultyName}</span>
                <span aria-hidden="true">·</span>
                <span>{formatTimestamp(file.createdAt)}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className={`p-2 rounded-lg transition-colors cursor-pointer shrink-0 ${
              isFaculty ? 'hover:bg-[#f5ebe0]' : isAdmin ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
            }`}
            aria-label="Close preview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-6 min-h-[260px]">
          {file.description && (
            <p className={`text-sm mb-4 leading-relaxed ${mutedClass}`}>{file.description}</p>
          )}
          {file.forwardNote && (
            <div
              className={`text-xs px-4 py-3 rounded-lg mb-4 border ${
                isFaculty
                  ? 'bg-[#fef7ec] border-[#f3dfc1] text-[#7c3d12]'
                  : isAdmin
                    ? 'bg-slate-900 border-slate-800 text-sky-300'
                    : 'bg-blue-50/70 border-blue-100 text-blue-900'
              }`}
            >
              <span className="font-semibold">Faculty note: </span>
              {file.forwardNote}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Loader2 className="w-6 h-6 animate-spin opacity-70" />
              <p className={`text-sm ${mutedClass}`}>Loading file preview…</p>
            </div>
          ) : canExternalOpen && drivePreviewUrl ? (
            <div className="space-y-3">
              <iframe
                src={drivePreviewUrl}
                title={file.fileName}
                className="w-full h-[58vh] rounded-xl border border-black/10 bg-white"
                allow="autoplay"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={mutedClass}>Hosted in Google Drive</span>
                <a
                  href={file.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 font-medium underline ${
                    isFaculty ? 'text-[#9a3412]' : isAdmin ? 'text-sky-400' : 'text-blue-800'
                  }`}
                >
                  Open in Google Drive
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ) : canExternalOpen ? (
            <div
              className={`rounded-xl border p-8 text-center ${
                isFaculty
                  ? 'bg-[#faf2e8] border-[#eadbc8]'
                  : isAdmin
                    ? 'bg-slate-900/70 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              <p className="text-sm font-medium break-all">{file.externalUrl}</p>
              <p className={`text-xs mt-2 ${mutedClass}`}>
                This resource is hosted at an external link. Open it securely in a new tab.
              </p>
              <a
                href={file.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg transition-colors ${primaryBtnClass}`}
              >
                <ExternalLink className="w-4 h-4" />
                Open Resource Link
              </a>
            </div>
          ) : error ? (
            <div className={`text-sm py-12 text-center ${mutedClass}`}>{error}</div>
          ) : file.fileCategory === 'image' && objectUrl ? (
            <div className="flex justify-center">
              <img
                src={objectUrl}
                alt={file.fileName}
                referrerPolicy="no-referrer"
                className="max-h-[58vh] rounded-lg object-contain border border-black/10"
              />
            </div>
          ) : file.fileCategory === 'pdf' && objectUrl ? (
            <iframe
              src={objectUrl}
              title={file.fileName}
              className="w-full h-[58vh] rounded-lg border border-black/10 bg-white"
            />
          ) : textPreview !== null ? (
            <pre
              className={`font-mono-tabular text-xs leading-relaxed p-4 rounded-xl overflow-auto max-h-[56vh] border ${
                isFaculty
                  ? 'bg-[#faf3ea] border-[#eadbc8] text-[#452b1a]'
                  : isAdmin
                    ? 'bg-slate-950 border-slate-800 text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {textPreview}
            </pre>
          ) : (
            <div
              className={`rounded-xl border p-8 text-center ${
                isFaculty
                  ? 'bg-[#faf2e8] border-[#eadbc8]'
                  : isAdmin
                    ? 'bg-slate-900/70 border-slate-800'
                    : 'bg-slate-50 border-slate-200'
              }`}
            >
              <p className="text-sm font-medium">
                Ready to download ({formatBytes(file.sizeBytes)})
              </p>
              <p className={`text-xs mt-1.5 ${mutedClass}`}>
                Inline preview is supported for PDFs, images, and code/text documents.
              </p>
            </div>
          )}
        </div>

        <div className={`flex items-center justify-end gap-3 px-6 py-4 border-t ${dividerClass}`}>
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2 text-sm font-medium rounded-lg cursor-pointer ${
              isFaculty
                ? 'text-[#6c4f37] hover:bg-[#f5ebe0]'
                : isAdmin
                  ? 'text-slate-300 hover:bg-slate-800'
                  : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!canExternalOpen && !objectUrl}
            className={`inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${primaryBtnClass}`}
          >
            {canExternalOpen && !isDriveFile ? (
              <>
                <ExternalLink className="w-4 h-4" />
                Open Link
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                Download File
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
