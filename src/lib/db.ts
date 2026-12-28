import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  generateId,
  inferFileCategory,
  isValidHttpUrl,
  sanitizeId,
  splitFileName,
  stripDuplicateSuffix,
  type AuditLogRecord,
  type ClassFileRecord,
  type ClassMessageRecord,
  type FacultyRecord,
  type FileCategory,
  type StudentRecord,
  type TargetBatch,
  type UserRole,
} from './types';

const CHUNK_SIZE = 420_000; // characters of base64 per Firestore chunk doc (safe < 1MB limit)
const MAX_CHUNKS = 20; // ~6 MB max binary file stored directly in Firestore

// ---------------- Audit Logs ----------------

export async function logAudit(params: {
  actorRole: UserRole;
  actorId: string;
  actorName: string;
  action: string;
  details: string;
}): Promise<void> {
  const logId = generateId('log');
  const path = `audit_logs/${logId}`;
  try {
    await setDoc(doc(db, 'audit_logs', logId), {
      logId,
      actorRole: params.actorRole,
      actorId: params.actorId.slice(0, 64),
      actorName: params.actorName.slice(0, 80),
      action: params.action.slice(0, 80),
      details: params.details.slice(0, 300),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-blocking audit log failures shouldn't break main flow, still log cleanly
    console.warn('Audit log write skipped:', path, error);
  }
}

export function subscribeAuditLogs(
  onData: (logs: AuditLogRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'audit_logs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as AuditLogRecord);
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function deleteAuditLog(logId: string): Promise<void> {
  const path = `audit_logs/${logId}`;
  try {
    await deleteDoc(doc(db, 'audit_logs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllAuditLogs(): Promise<number> {
  const path = 'audit_logs';
  let deleted = 0;
  try {
    // Delete bounded pages of up to 200 docs so Firestore list rules stay satisfied
    for (let pass = 0; pass < 25; pass++) {
      const snap = await getDocs(query(collection(db, path), limit(200)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      deleted += snap.size;
      if (snap.size < 200) break;
    }
    return deleted;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------- Faculty Management ----------------

export function subscribeFaculty(
  onData: (list: FacultyRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'faculty';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as FacultyRecord));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function findFacultyByDisplayId(rawId: string): Promise<FacultyRecord | null> {
  const trimmed = rawId.trim();
  if (!trimmed) return null;
  const path = 'faculty';
  try {
    // First try direct doc lookup using sanitized lowercase ID
    const candidateId = sanitizeId(trimmed).toLowerCase();
    if (candidateId.length >= 2) {
      const direct = await getDoc(doc(db, path, candidateId));
      if (direct.exists()) return direct.data() as FacultyRecord;
    }
    // Fallback to querying displayId (case-sensitive match, then case-insensitive scan over bounded list)
    const q = query(collection(db, path), where('displayId', '==', trimmed), limit(5));
    const snap = await getDocs(q);
    if (!snap.empty) return snap.docs[0].data() as FacultyRecord;

    const allSnap = await getDocs(query(collection(db, path), limit(100)));
    const lower = trimmed.toLowerCase();
    const match = allSnap.docs
      .map((d) => d.data() as FacultyRecord)
      .find(
        (f) =>
          f.displayId.toLowerCase() === lower || f.facultyId.toLowerCase() === lower,
      );
    return match ?? null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createFacultyAccount(params: {
  displayId: string;
  name: string;
  department: string;
  designation: string;
  subject: string;
  passwordHash: string;
  passwordSalt: string;
  adminId: string;
}): Promise<FacultyRecord> {
  const cleanDisplayId = params.displayId.trim().slice(0, 40);
  const facultyId = sanitizeId(cleanDisplayId).toLowerCase();
  if (facultyId.length < 2) {
    throw new Error('Faculty ID must be at least 2 letters or numbers.');
  }
  const existingRef = doc(db, 'faculty', facultyId);
  try {
    const existingDoc = await getDoc(existingRef);
    if (existingDoc.exists()) {
      throw new Error(`Faculty ID "${cleanDisplayId}" already exists.`);
    }
    const payload = {
      facultyId,
      displayId: cleanDisplayId,
      name: params.name.trim().slice(0, 80),
      department: params.department.trim().slice(0, 80) || 'Computer Science & Engineering',
      designation: params.designation.trim().slice(0, 80) || 'Assistant Professor',
      subject: params.subject.trim().slice(0, 80) || 'Core CSE',
      passwordHash: params.passwordHash,
      passwordSalt: params.passwordSalt,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(existingRef, payload);
    await logAudit({
      actorRole: 'admin',
      actorId: params.adminId,
      actorName: 'CSE-C Administrator',
      action: 'Created faculty account',
      details: `${payload.name} (${payload.displayId}) — ${payload.subject}`,
    });
    const created = await getDoc(existingRef);
    return created.data() as FacultyRecord;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) throw error;
    handleFirestoreError(error, OperationType.CREATE, `faculty/${facultyId}`);
  }
}

export async function updateFacultyAccount(params: {
  facultyId: string;
  displayId: string;
  name: string;
  department: string;
  designation: string;
  subject: string;
  active: boolean;
  passwordHash?: string;
  passwordSalt?: string;
  adminId: string;
}): Promise<void> {
  const path = `faculty/${params.facultyId}`;
  try {
    const updates: Record<string, unknown> = {
      displayId: params.displayId.trim().slice(0, 40),
      name: params.name.trim().slice(0, 80),
      department: params.department.trim().slice(0, 80),
      designation: params.designation.trim().slice(0, 80),
      subject: params.subject.trim().slice(0, 80),
      active: params.active,
      updatedAt: serverTimestamp(),
    };
    if (params.passwordHash && params.passwordSalt) {
      updates.passwordHash = params.passwordHash;
      updates.passwordSalt = params.passwordSalt;
    }
    await updateDoc(doc(db, 'faculty', params.facultyId), updates);
    await logAudit({
      actorRole: 'admin',
      actorId: params.adminId,
      actorName: 'CSE-C Administrator',
      action: params.passwordHash ? 'Updated faculty & reset password' : 'Updated faculty account',
      details: `${params.name.trim()} (${params.displayId.trim()})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFacultyAccount(faculty: FacultyRecord, adminId: string): Promise<void> {
  const path = `faculty/${faculty.facultyId}`;
  try {
    await deleteDoc(doc(db, 'faculty', faculty.facultyId));
    await logAudit({
      actorRole: 'admin',
      actorId: adminId,
      actorName: 'CSE-C Administrator',
      action: 'Removed faculty account',
      details: `${faculty.name} (${faculty.displayId})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------- Student Roster ----------------

export async function recordStudentLogin(
  rollNo: string,
  batch: '23X' | '24X' | '25X',
): Promise<number> {
  const path = `students/${rollNo}`;
  try {
    const ref = doc(db, 'students', rollNo);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        rollNo,
        batch,
        loginCount: 1,
        createdAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
      return 1;
    }
    const current = snap.data() as StudentRecord;
    const nextCount = Math.min((current.loginCount || 0) + 1, 100000);
    await updateDoc(ref, {
      loginCount: nextCount,
      lastSeenAt: serverTimestamp(),
    });
    return nextCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeStudents(
  onData: (students: StudentRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'students';
  const q = query(collection(db, path), orderBy('lastSeenAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as StudentRecord));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

// ---------------- Files & Automatic Duplicate Detection ----------------

export function subscribeAllFiles(
  onData: (files: ClassFileRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'files';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ClassFileRecord));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeForwardedFiles(
  onData: (files: ClassFileRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'files';
  const q = query(
    collection(db, path),
    where('forwardedToStudents', '==', true),
    limit(200),
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ClassFileRecord);
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function resolveDuplicateMeta(params: {
  desiredFileName: string;
  extension: string;
  sizeBytes: number;
  existingFiles: ClassFileRecord[];
}): {
  fileName: string;
  baseName: string;
  isDuplicate: boolean;
  duplicateNumber: number;
  originalFileId: string;
} {
  const { stem, extension } = splitFileName(params.desiredFileName);
  const cleanStem = stripDuplicateSuffix(stem) || 'Untitled';
  const ext = (extension || params.extension || '').toLowerCase();
  const extSuffix = ext ? `.${ext}` : '';
  const baseKey = `${cleanStem.toLowerCase()}${extSuffix}`;

  // Match same baseName + extension OR identical non-zero size + extension (same file type & size)
  const matching = params.existingFiles.filter((f) => {
    const fBaseKey = `${stripDuplicateSuffix(f.baseName || splitFileName(f.fileName).stem).toLowerCase()}${f.extension ? `.${f.extension.toLowerCase()}` : ''}`;
    const sameNameAndType = fBaseKey === baseKey;
    const sameSizeAndType =
      params.sizeBytes > 0 &&
      f.sizeBytes > 0 &&
      f.sizeBytes === params.sizeBytes &&
      (f.extension || '').toLowerCase() === ext;
    return sameNameAndType || sameSizeAndType;
  });

  if (matching.length === 0) {
    return {
      fileName: `${cleanStem}${extSuffix}`.slice(0, 180),
      baseName: cleanStem.slice(0, 160),
      isDuplicate: false,
      duplicateNumber: 0,
      originalFileId: '',
    };
  }

  const maxNum = matching.reduce((acc, f) => Math.max(acc, f.duplicateNumber || 1), 1);
  const nextNum = maxNum + 1;
  const original = matching.find((f) => !f.isDuplicate) || matching[0];
  const dupName = `${cleanStem} (Duplicate ${nextNum})${extSuffix}`.slice(0, 180);

  return {
    fileName: dupName,
    baseName: cleanStem.slice(0, 160),
    isDuplicate: true,
    duplicateNumber: nextNum,
    originalFileId: original.fileId,
  };
}

export async function uploadClassFile(params: {
  file?: File | null;
  customName?: string;
  externalUrl?: string;
  subject: string;
  description: string;
  facultyId: string;
  facultyName: string;
  forwardedToStudents: boolean;
  forwardNote: string;
  targetBatch: TargetBatch;
  existingFiles: ClassFileRecord[];
}): Promise<{ fileId: string; fileName: string; isDuplicate: boolean; duplicateNumber: number }> {
  const fileId = generateId('file');
  const trimmedUrl = (params.externalUrl || '').trim();
  if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
    throw new Error('External link must start with https:// or http://');
  }

  let storageMode: 'firestore' | 'chunked' | 'external' | 'none' = 'none';
  let base64Chunks: string[] = [];
  let mimeType = 'application/octet-stream';
  let sizeBytes = 0;
  let desiredFileName = (params.customName || '').trim();
  let extension = '';

  if (params.file) {
    const f = params.file;
    if (f.size === 0) {
      throw new Error('The selected file is empty (0 bytes). Please choose a valid file.');
    }
    const rawBuf = await f.arrayBuffer();
    const base64 = arrayBufferToBase64(rawBuf);
    const totalChunks = Math.ceil(base64.length / CHUNK_SIZE);
    if (totalChunks > MAX_CHUNKS) {
      throw new Error(
        'File exceeds the 6 MB direct database limit. Please upload a smaller file or use Share Cloud Link instead.',
      );
    }
    base64Chunks = [];
    for (let i = 0; i < totalChunks; i++) {
      base64Chunks.push(base64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    storageMode = totalChunks <= 1 ? 'firestore' : 'chunked';
    mimeType = (f.type || 'application/octet-stream').slice(0, 120);
    sizeBytes = f.size;
    desiredFileName = desiredFileName || f.name;
    extension = splitFileName(desiredFileName).extension || splitFileName(f.name).extension;
    if (desiredFileName && !splitFileName(desiredFileName).extension && extension) {
      desiredFileName = `${desiredFileName}.${extension}`;
    }
  } else if (trimmedUrl) {
    storageMode = 'external';
    mimeType = 'text/uri-list';
    sizeBytes = 0;
    desiredFileName = desiredFileName || 'Shared Resource Link';
    extension = 'link';
  } else {
    throw new Error('Please choose a file to upload or provide a shareable link.');
  }

  const dup = resolveDuplicateMeta({
    desiredFileName,
    extension,
    sizeBytes,
    existingFiles: params.existingFiles,
  });

  const fileCategory: FileCategory = inferFileCategory(extension, mimeType, storageMode === 'external');
  const uploadedChunkIds: string[] = [];

  try {
    // Upload chunks sequentially in small documents so metadata never references missing chunks
    // and large files never exceed single-batch request limits.
    for (let idx = 0; idx < base64Chunks.length; idx++) {
      const chunkId = `${fileId}_${idx}`;
      await setDoc(doc(db, 'file_chunks', chunkId), {
        fileId,
        index: idx,
        data: base64Chunks[idx],
        createdAt: serverTimestamp(),
      });
      uploadedChunkIds.push(chunkId);
    }

    await setDoc(doc(db, 'files', fileId), {
      fileId,
      fileName: dup.fileName,
      baseName: dup.baseName,
      extension,
      mimeType,
      fileCategory,
      sizeBytes,
      subject: (params.subject.trim() || 'General CSE').slice(0, 100),
      description: params.description.trim().slice(0, 500),
      facultyId: params.facultyId.slice(0, 64),
      facultyName: params.facultyName.slice(0, 80),
      storageMode,
      chunkCount: base64Chunks.length,
      externalUrl: trimmedUrl.slice(0, 1000),
      forwardedToStudents: params.forwardedToStudents,
      forwardNote: params.forwardNote.trim().slice(0, 300),
      targetBatch: params.targetBatch,
      isDuplicate: dup.isDuplicate,
      duplicateNumber: dup.duplicateNumber,
      originalFileId: dup.originalFileId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logAudit({
      actorRole: 'faculty',
      actorId: params.facultyId,
      actorName: params.facultyName,
      action: dup.isDuplicate
        ? 'Uploaded duplicate file'
        : params.forwardedToStudents
          ? 'Uploaded & forwarded file'
          : 'Uploaded draft file',
      details: `${dup.fileName} · ${params.subject.trim() || 'General CSE'}`,
    });

    return {
      fileId,
      fileName: dup.fileName,
      isDuplicate: dup.isDuplicate,
      duplicateNumber: dup.duplicateNumber,
    };
  } catch (error) {
    // Clean up any chunks written before metadata failed
    await Promise.allSettled(
      uploadedChunkIds.map((cid) => deleteDoc(doc(db, 'file_chunks', cid))),
    );
    handleFirestoreError(error, OperationType.CREATE, `files/${fileId}`);
  }
}

export async function saveDriveFileMetadata(params: {
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  viewUrl: string;
  subject: string;
  description: string;
  actorRole: UserRole;
  facultyId: string;
  facultyName: string;
  forwardedToStudents: boolean;
  forwardNote: string;
  targetBatch: TargetBatch;
  existingFiles: ClassFileRecord[];
}): Promise<{ fileId: string; fileName: string; isDuplicate: boolean; duplicateNumber: number }> {
  const fileId = generateId('file');
  if (!isValidHttpUrl(params.viewUrl)) {
    throw new Error('Invalid Google Drive link returned.');
  }

  const extension = splitFileName(params.fileName).extension;
  const dup = resolveDuplicateMeta({
    desiredFileName: params.fileName,
    extension,
    sizeBytes: params.sizeBytes,
    existingFiles: params.existingFiles,
  });

  // Infer real category (PDF, Slides, Document, Code, Image, etc.) so Drive files display properly
  const fileCategory: FileCategory = inferFileCategory(extension, params.mimeType, false);

  try {
    await setDoc(doc(db, 'files', fileId), {
      fileId,
      fileName: dup.fileName,
      baseName: dup.baseName,
      extension,
      mimeType: (params.mimeType || 'application/octet-stream').slice(0, 120),
      fileCategory,
      sizeBytes: Math.max(0, Math.min(Math.round(params.sizeBytes), 104857600)),
      subject: (params.subject.trim() || 'General CSE').slice(0, 100),
      description: params.description.trim().slice(0, 500),
      facultyId: params.facultyId.slice(0, 64),
      facultyName: params.facultyName.slice(0, 80),
      storageMode: 'external',
      chunkCount: 0,
      externalUrl: params.viewUrl.slice(0, 1000),
      forwardedToStudents: params.forwardedToStudents,
      forwardNote: params.forwardNote.trim().slice(0, 300),
      targetBatch: params.targetBatch,
      isDuplicate: dup.isDuplicate,
      duplicateNumber: dup.duplicateNumber,
      originalFileId: dup.originalFileId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logAudit({
      actorRole: params.actorRole,
      actorId: params.facultyId,
      actorName: params.facultyName,
      action: dup.isDuplicate
        ? 'Uploaded duplicate to Drive'
        : params.forwardedToStudents
          ? 'Uploaded to Drive & forwarded'
          : 'Uploaded draft to Drive',
      details: `${dup.fileName} · ${params.subject.trim() || 'General CSE'}`,
    });

    return {
      fileId,
      fileName: dup.fileName,
      isDuplicate: dup.isDuplicate,
      duplicateNumber: dup.duplicateNumber,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `files/${fileId}`);
  }
}

export async function duplicateClassFile(params: {
  source: ClassFileRecord;
  existingFiles: ClassFileRecord[];
  actorId: string;
  actorName: string;
}): Promise<{ fileId: string; fileName: string }> {
  const newFileId = generateId('file');
  const dup = resolveDuplicateMeta({
    desiredFileName: params.source.fileName,
    extension: params.source.extension,
    sizeBytes: params.source.sizeBytes,
    existingFiles: params.existingFiles,
  });

  const copiedChunkIds: string[] = [];

  try {
    // Copy chunks sequentially if stored in Firestore
    if (params.source.chunkCount > 0) {
      const srcChunksSnap = await getDocs(
        query(collection(db, 'file_chunks'), where('fileId', '==', params.source.fileId), limit(MAX_CHUNKS)),
      );
      if (!srcChunksSnap.empty) {
        const ordered = srcChunksSnap.docs
          .map((d) => d.data() as { index: number; data: string })
          .sort((a, b) => a.index - b.index);
        for (const chunk of ordered) {
          const chunkId = `${newFileId}_${chunk.index}`;
          await setDoc(doc(db, 'file_chunks', chunkId), {
            fileId: newFileId,
            index: chunk.index,
            data: chunk.data,
            createdAt: serverTimestamp(),
          });
          copiedChunkIds.push(chunkId);
        }
      }
    }

    await setDoc(doc(db, 'files', newFileId), {
      fileId: newFileId,
      fileName: dup.fileName,
      baseName: dup.baseName,
      extension: params.source.extension,
      mimeType: params.source.mimeType,
      fileCategory: params.source.fileCategory,
      sizeBytes: params.source.sizeBytes,
      subject: params.source.subject,
      description: params.source.description,
      facultyId: params.actorId.slice(0, 64),
      facultyName: params.actorName.slice(0, 80),
      storageMode: params.source.storageMode,
      chunkCount: copiedChunkIds.length,
      externalUrl: params.source.externalUrl,
      forwardedToStudents: false,
      forwardNote: params.source.forwardNote,
      targetBatch: params.source.targetBatch,
      isDuplicate: true,
      duplicateNumber: dup.duplicateNumber || 2,
      originalFileId: params.source.originalFileId || params.source.fileId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await logAudit({
      actorRole: 'faculty',
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'Duplicated file',
      details: `${params.source.fileName} -> ${dup.fileName}`,
    });

    return { fileId: newFileId, fileName: dup.fileName };
  } catch (error) {
    await Promise.allSettled(
      copiedChunkIds.map((cid) => deleteDoc(doc(db, 'file_chunks', cid))),
    );
    handleFirestoreError(error, OperationType.CREATE, `files/${newFileId}`);
  }
}

export async function updateClassFile(params: {
  file: ClassFileRecord;
  newFileName: string;
  subject: string;
  description: string;
  targetBatch: TargetBatch;
  forwardNote: string;
  forwardedToStudents: boolean;
  actorRole: UserRole;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const path = `files/${params.file.fileId}`;
  const trimmedName = params.newFileName.trim().slice(0, 180);
  if (!trimmedName) throw new Error('File name cannot be empty.');
  const { stem, extension } = splitFileName(trimmedName);
  const resolvedExt = extension || params.file.extension;
  const resolvedBase = stripDuplicateSuffix(stem) || stem;
  const resolvedCategory = inferFileCategory(
    resolvedExt,
    params.file.mimeType,
    params.file.storageMode === 'external',
  );

  try {
    await updateDoc(doc(db, 'files', params.file.fileId), {
      fileName: trimmedName,
      baseName: resolvedBase.slice(0, 160),
      extension: resolvedExt.slice(0, 20),
      fileCategory: resolvedCategory,
      subject: (params.subject.trim() || params.file.subject).slice(0, 100),
      description: params.description.trim().slice(0, 500),
      targetBatch: params.targetBatch,
      forwardNote: params.forwardNote.trim().slice(0, 300),
      forwardedToStudents: params.forwardedToStudents,
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorRole: params.actorRole,
      actorId: params.actorId,
      actorName: params.actorName,
      action:
        trimmedName !== params.file.fileName ? 'Renamed & updated file' : 'Updated file details',
      details: `${trimmedName}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setFileForwardStatus(params: {
  file: ClassFileRecord;
  forwarded: boolean;
  targetBatch: TargetBatch;
  forwardNote: string;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const path = `files/${params.file.fileId}`;
  try {
    await updateDoc(doc(db, 'files', params.file.fileId), {
      forwardedToStudents: params.forwarded,
      targetBatch: params.targetBatch,
      forwardNote: params.forwardNote.trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorRole: 'faculty',
      actorId: params.actorId,
      actorName: params.actorName,
      action: params.forwarded ? 'Forwarded file to students' : 'Moved file back to draft',
      details: `${params.file.fileName} (${params.targetBatch})`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClassFile(params: {
  file: ClassFileRecord;
  actorRole: UserRole;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const path = `files/${params.file.fileId}`;
  try {
    if (params.file.chunkCount > 0) {
      const chunksSnap = await getDocs(
        query(collection(db, 'file_chunks'), where('fileId', '==', params.file.fileId), limit(MAX_CHUNKS)),
      );
      if (!chunksSnap.empty) {
        const batch = writeBatch(db);
        chunksSnap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'files', params.file.fileId));
    await logAudit({
      actorRole: params.actorRole,
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'Deleted file',
      details: params.file.fileName,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadFileBlob(file: ClassFileRecord): Promise<Blob | null> {
  if (file.storageMode === 'external' || file.chunkCount === 0) return null;
  try {
    const snap = await getDocs(
      query(collection(db, 'file_chunks'), where('fileId', '==', file.fileId), limit(MAX_CHUNKS)),
    );
    if (snap.empty) return null;
    const chunks = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);
    const fullBase64 = chunks.map((c) => c.data).join('');
    const bytes = base64ToUint8Array(fullBase64);
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return new Blob([buffer], { type: file.mimeType || 'application/octet-stream' });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `file_chunks/${file.fileId}`);
  }
}

// ---------------- Faculty-Only Broadcast Chat ----------------

export function subscribeMessages(
  onData: (messages: ClassMessageRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'messages';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(120));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ClassMessageRecord);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function createMessage(params: {
  facultyId: string;
  facultyName: string;
  subject: string;
  text: string;
  pinned: boolean;
  targetBatch: TargetBatch;
  attachmentFileId?: string;
  attachmentFileName?: string;
}): Promise<void> {
  const messageId = generateId('msg');
  const path = `messages/${messageId}`;
  try {
    await setDoc(doc(db, 'messages', messageId), {
      messageId,
      facultyId: params.facultyId.slice(0, 64),
      facultyName: params.facultyName.slice(0, 80),
      subject: params.subject.trim().slice(0, 80),
      text: params.text.trim().slice(0, 1200),
      pinned: params.pinned,
      targetBatch: params.targetBatch,
      attachmentFileId: (params.attachmentFileId || '').slice(0, 128),
      attachmentFileName: (params.attachmentFileName || '').slice(0, 180),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAudit({
      actorRole: 'faculty',
      actorId: params.facultyId,
      actorName: params.facultyName,
      action: 'Posted class chat announcement',
      details: params.text.trim().slice(0, 120),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMessage(params: {
  message: ClassMessageRecord;
  text: string;
  subject: string;
  pinned: boolean;
  targetBatch: TargetBatch;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const path = `messages/${params.message.messageId}`;
  try {
    await updateDoc(doc(db, 'messages', params.message.messageId), {
      text: params.text.trim().slice(0, 1200),
      subject: params.subject.trim().slice(0, 80),
      pinned: params.pinned,
      targetBatch: params.targetBatch,
      attachmentFileId: params.message.attachmentFileId,
      attachmentFileName: params.message.attachmentFileName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessage(params: {
  message: ClassMessageRecord;
  actorRole: UserRole;
  actorId: string;
  actorName: string;
}): Promise<void> {
  const path = `messages/${params.message.messageId}`;
  try {
    await deleteDoc(doc(db, 'messages', params.message.messageId));
    await logAudit({
      actorRole: params.actorRole,
      actorId: params.actorId,
      actorName: params.actorName,
      action: 'Deleted chat message',
      details: params.message.text.slice(0, 120),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
