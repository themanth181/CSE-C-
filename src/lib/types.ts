import type { Timestamp } from 'firebase/firestore';

export type PortalRoute =
  | 'home'
  | 'student-login'
  | 'faculty-login'
  | 'admin-login'
  | 'student-portal'
  | 'faculty-portal'
  | 'admin-portal';

export type UserRole = 'student' | 'faculty' | 'admin';

export type TargetBatch = 'ALL' | '23X' | '24X' | '25X';

export type FileCategory =
  | 'pdf'
  | 'slides'
  | 'document'
  | 'code'
  | 'image'
  | 'archive'
  | 'spreadsheet'
  | 'link'
  | 'other';

export interface SessionState {
  role: UserRole;
  token: string;
  userId: string;
  displayName: string;
  subject?: string;
  batch?: TargetBatch;
  loginCount?: number;
}

export interface FacultyRecord {
  facultyId: string;
  displayId: string;
  name: string;
  department: string;
  designation: string;
  subject: string;
  passwordHash: string;
  passwordSalt: string;
  active: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClassFileRecord {
  fileId: string;
  fileName: string;
  baseName: string;
  extension: string;
  mimeType: string;
  fileCategory: FileCategory;
  sizeBytes: number;
  subject: string;
  description: string;
  facultyId: string;
  facultyName: string;
  storageMode: 'firestore' | 'chunked' | 'external' | 'none';
  chunkCount: number;
  externalUrl: string;
  forwardedToStudents: boolean;
  forwardNote: string;
  targetBatch: TargetBatch;
  isDuplicate: boolean;
  duplicateNumber: number;
  originalFileId: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClassMessageRecord {
  messageId: string;
  facultyId: string;
  facultyName: string;
  subject: string;
  text: string;
  pinned: boolean;
  targetBatch: TargetBatch;
  attachmentFileId: string;
  attachmentFileName: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface StudentRecord {
  rollNo: string;
  batch: '23X' | '24X' | '25X';
  loginCount: number;
  createdAt: Timestamp | null;
  lastSeenAt: Timestamp | null;
}

export interface AuditLogRecord {
  logId: string;
  actorRole: UserRole;
  actorId: string;
  actorName: string;
  action: string;
  details: string;
  createdAt: Timestamp | null;
}

// Validation constants synced verbatim with firebase-blueprint.json & firestore.rules
export const ROLL_NO_REGEX = /^(23X|24X|25X)[A-Z0-9]{6,8}[0-9]$/;
export const SAFE_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export function validateStudentRollNo(raw: string): {
  normalized: string;
  valid: boolean;
  checks: {
    length: boolean;
    prefix: boolean;
    endsWithDigit: boolean;
    alphanumeric: boolean;
  };
  batch: '23X' | '24X' | '25X' | null;
} {
  const normalized = raw.trim().toUpperCase();
  const length = normalized.length >= 10 && normalized.length <= 12;
  const prefix = /^(23X|24X|25X)/.test(normalized);
  const endsWithDigit = /[0-9]$/.test(normalized);
  const alphanumeric = /^[A-Z0-9]*$/.test(normalized) && normalized.length > 0;
  const valid = ROLL_NO_REGEX.test(normalized);
  const batch = prefix ? (normalized.slice(0, 3) as '23X' | '24X' | '25X') : null;
  return {
    normalized,
    valid,
    checks: { length, prefix, endsWithDigit, alphanumeric },
    batch,
  };
}

export function sanitizeId(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 64);
}

export function generateId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
}

export function splitFileName(fileName: string): { stem: string; extension: string } {
  const cleaned = fileName.trim();
  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === cleaned.length - 1) {
    return { stem: cleaned.slice(0, 140), extension: '' };
  }
  const stem = cleaned.slice(0, lastDot).slice(0, 140);
  const extension = cleaned.slice(lastDot + 1).toLowerCase().slice(0, 20);
  return { stem, extension };
}

export function stripDuplicateSuffix(stem: string): string {
  return stem.replace(/\s*\(Duplicate\s+\d+\)\s*$/i, '').replace(/\s*\(\d+\)\s*$/, '').trim();
}

export function inferFileCategory(extension: string, mimeType: string, isExternal = false): FileCategory {
  if (isExternal) return 'link';
  const ext = extension.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (ext === 'pdf' || mime.includes('pdf')) return 'pdf';
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext) || mime.includes('presentation')) return 'slides';
  if (['doc', 'docx', 'txt', 'md', 'rtf', 'odt'].includes(ext) || mime.includes('word') || mime.includes('text/plain')) {
    return 'document';
  }
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext) || mime.includes('spreadsheet') || mime.includes('csv')) {
    return 'spreadsheet';
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext) || mime.startsWith('image/')) {
    return 'image';
  }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext) || mime.includes('zip') || mime.includes('archive')) {
    return 'archive';
  }
  if (
    [
      'c', 'cpp', 'h', 'hpp', 'java', 'py', 'js', 'jsx', 'ts', 'tsx',
      'html', 'css', 'json', 'sql', 'sh', 'go', 'rs', 'php', 'rb', 'xml', 'yaml', 'yml',
    ].includes(ext)
  ) {
    return 'code';
  }
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Link';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Just now';
  try {
    const d = ts.toDate();
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}

export function formatShortDate(ts: Timestamp | null | undefined): string {
  if (!ts) return 'Today';
  try {
    return ts.toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

export function isValidHttpUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
