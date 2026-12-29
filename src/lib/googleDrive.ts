import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, type User } from 'firebase/auth';
import { auth } from './firebase';

export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

const DRIVE_FOLDER_NAME = 'CSE-C Class Files';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveAccountInfo {
  displayName: string;
  email: string;
  photoLink?: string;
}

export interface DriveStorageQuota {
  limitBytes: number;
  usageBytes: number;
  usageInDriveBytes: number;
  usageInDriveTrashBytes: number;
  remainingBytes: number;
  percentUsed: number;
}

export interface DriveConnectionState {
  account: DriveAccountInfo;
  quota: DriveStorageQuota;
}

function createDriveProvider(): GoogleAuthProvider {
  const driveProvider = new GoogleAuthProvider();
  DRIVE_SCOPES.forEach((scope) => driveProvider.addScope(scope));
  // Always show account chooser AND Drive consent checkbox so switching accounts
  // never silently reuses a missing/partial permission grant.
  driveProvider.setCustomParameters({
    prompt: 'select_account consent',
    include_granted_scopes: 'false',
  });
  return driveProvider;
}

// Strictly in-memory token cache (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let cachedConnection: DriveConnectionState | null = null;
let isSigningIn = false;

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please reconnect your Google account.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function getCachedDriveConnection(): DriveConnectionState | null {
  return cachedConnection;
}

export function clearDriveToken(): void {
  cachedAccessToken = null;
  cachedConnection = null;
}

export function initGoogleDriveAuth(
  onAuthActive: (user: User, token: string, connection: DriveConnectionState | null) => void,
  onAuthCleared: () => void,
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (user && cachedAccessToken) {
      onAuthActive(user, cachedAccessToken, cachedConnection);
      return;
    }
    if (!isSigningIn) {
      clearDriveToken();
      onAuthCleared();
    }
  });
}

function parseQuota(raw: Record<string, string | undefined> | undefined): DriveStorageQuota {
  const limitBytes = Number(raw?.limit ?? 0);
  const usageBytes = Number(raw?.usage ?? 0);
  const usageInDriveBytes = Number(raw?.usageInDrive ?? 0);
  const usageInDriveTrashBytes = Number(raw?.usageInDriveTrash ?? 0);
  const effectiveLimit = Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : 0;
  const remainingBytes = effectiveLimit > 0 ? Math.max(0, effectiveLimit - usageBytes) : 0;
  const percentUsed =
    effectiveLimit > 0 ? Math.min(100, (usageBytes / effectiveLimit) * 100) : 0;

  return {
    limitBytes: effectiveLimit,
    usageBytes: Number.isFinite(usageBytes) ? usageBytes : 0,
    usageInDriveBytes: Number.isFinite(usageInDriveBytes) ? usageInDriveBytes : 0,
    usageInDriveTrashBytes: Number.isFinite(usageInDriveTrashBytes) ? usageInDriveTrashBytes : 0,
    remainingBytes,
    percentUsed,
  };
}

async function parseDriveApiError(res: Response, fallback: string): Promise<Error> {
  const rawText = await res.text().catch(() => '');
  let apiMessage = '';
  let reason = '';
  let status = '';
  try {
    const parsed = JSON.parse(rawText) as {
      error?: {
        message?: string;
        status?: string;
        errors?: { reason?: string; message?: string }[];
      };
    };
    apiMessage = parsed?.error?.message || '';
    status = parsed?.error?.status || '';
    reason = parsed?.error?.errors?.[0]?.reason || '';
  } catch {
    apiMessage = rawText.slice(0, 160);
  }

  if (res.status === 401) {
    clearDriveToken();
    return new DriveAuthError('Google Drive session expired. Please reconnect your Google account.');
  }

  if (res.status === 403) {
    const combined = `${reason} ${status} ${apiMessage}`.toLowerCase();
    if (
      combined.includes('access_token_scope_insufficient') ||
      combined.includes('insufficientpermissions') ||
      combined.includes('insufficient authentication scopes')
    ) {
      clearDriveToken();
      return new DriveAuthError(
        'Google Drive permission was not granted for this account. Click Sign in with Google again and make sure to allow access to Google Drive.',
      );
    }
    if (combined.includes('accessnotconfigured') || combined.includes('servicedisabled') || combined.includes('has not been used')) {
      return new Error(
        'Google Drive API is not enabled for this app project (fiery-academy-g8spf). Enable the Google Drive API in Google Cloud Console and try again.',
      );
    }
    if (combined.includes('domain') || combined.includes('admin') || combined.includes('policy')) {
      clearDriveToken();
      return new DriveAuthError(
        `This Google account restricts external Drive access (${apiMessage || reason || 'blocked by admin policy'}). Try a personal Gmail account or ask your Google Workspace admin to allow this app.`,
      );
    }
    clearDriveToken();
    return new DriveAuthError(
      `Google Drive denied access for this account (${apiMessage || reason || '403 Forbidden'}). Make sure Drive permission is allowed and retry.`,
    );
  }

  return new Error(`${fallback} (${res.status})${apiMessage ? `: ${apiMessage.slice(0, 140)}` : ''}`);
}

export async function fetchDriveAccountAndQuota(
  accessToken: string,
  options?: { updateCache?: boolean },
): Promise<DriveConnectionState> {
  const res = await fetch(
    `${DRIVE_API_BASE}/about?fields=user(displayName,emailAddress,photoLink),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw await parseDriveApiError(res, 'Could not read Google Drive storage');
  }
  const data = (await res.json()) as {
    user?: { displayName?: string; emailAddress?: string; photoLink?: string };
    storageQuota?: Record<string, string | undefined>;
  };

  const state: DriveConnectionState = {
    account: {
      displayName: data.user?.displayName || auth.currentUser?.displayName || 'Google Account',
      email: data.user?.emailAddress || auth.currentUser?.email || '',
      photoLink: data.user?.photoLink || auth.currentUser?.photoURL || undefined,
    },
    quota: parseQuota(data.storageQuota),
  };
  if (options?.updateCache !== false) {
    cachedConnection = state;
  }
  return state;
}

function formatDriveAuthError(err: unknown, elapsedMs: number): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (code) {
    console.warn('Google Drive sign-in error:', code, `(elapsed ${elapsedMs}ms)`);
  }

  switch (code) {
    case 'auth/popup-closed-by-user':
      if (elapsedMs < 1500) {
        return new Error(
          'The Google sign-in popup closed immediately. Allow pop-ups and third-party cookies for this site, pause any ad/popup blocker, and try again.',
        );
      }
      return new Error(
        'The Google sign-in window closed before finishing. If another Google account showed "Access blocked" or "has not completed the Google verification process", add that email under Test Users (or click Publish App) on the OAuth Consent Screen in Google Cloud Console for project fiery-academy-g8spf.',
      );
    case 'auth/popup-blocked':
      return new Error(
        'Your browser blocked the Google sign-in popup. Allow pop-ups for this site in your address bar and click Sign in with Google again.',
      );
    case 'auth/cancelled-popup-request':
      return new Error(
        'Another Google sign-in popup was already open. Finish signing in there or try again.',
      );
    case 'auth/unauthorized-domain':
      return new Error(
        `This domain (${window.location.hostname}) is not authorized for Google Sign-In. Add it under Firebase Authentication → Settings → Authorized domains.`,
      );
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operation':
      return new Error(
        'Google Sign-In is disabled or restricted in Firebase Authentication. Check Firebase Console → Authentication → Sign-in method.',
      );
    case 'auth/account-exists-with-different-credential':
    case 'auth/credential-already-in-use':
      return new Error(
        'That Google account is linked with a different sign-in method. Disconnect first and sign in again with that account.',
      );
    case 'auth/web-storage-unsupported':
      return new Error(
        'Browser storage or third-party cookies are blocked. Enable cookies/storage for this site and try again.',
      );
    case 'auth/network-request-failed':
      return new Error('Network error while connecting to Google. Check your connection and retry.');
    case 'auth/user-disabled':
      return new Error('This Google account has been disabled in Firebase Authentication.');
    case 'auth/internal-error':
      return new Error(
        'Google Sign-In returned an internal error. Make sure third-party cookies are allowed and try switching accounts again.',
      );
    default:
      if (err instanceof Error && err.message) {
        return err;
      }
      return new Error('Could not connect Google Drive. Please allow pop-ups and try again.');
  }
}

export async function connectGoogleDrive(): Promise<{
  token: string;
  connection: DriveConnectionState;
}> {
  if (isSigningIn) {
    throw new Error('A Google sign-in window is already open. Please finish signing in there.');
  }
  isSigningIn = true;
  const startedAt = Date.now();
  try {
    const provider = createDriveProvider();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      clearDriveToken();
      throw new Error(
        'Google did not grant Drive access for that account. Sign in again and make sure the Google Drive permission checkbox is checked.',
      );
    }
    const newToken = credential.accessToken;
    // Clear previous cached account before validating the new token so onAuthStateChanged
    // never briefly renders the previous Drive account while switching.
    clearDriveToken();
    const connection = await fetchDriveAccountAndQuota(newToken, { updateCache: false });
    cachedAccessToken = newToken;
    cachedConnection = connection;
    return { token: newToken, connection };
  } catch (err) {
    throw formatDriveAuthError(err, Date.now() - startedAt);
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleDrive(): Promise<void> {
  clearDriveToken();
  await auth.signOut().catch(() => undefined);
}

async function getOrCreateClassFolder(accessToken: string): Promise<string> {
  const query = encodeURIComponent(
    `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const searchRes = await fetch(
    `${DRIVE_API_BASE}/files?q=${query}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!searchRes.ok) {
    throw await parseDriveApiError(searchRes, 'Unable to access your Google Drive folder');
  }
  const found = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (found.files && found.files.length > 0) {
    return found.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!createRes.ok) {
    throw await parseDriveApiError(
      createRes,
      'Could not create the CSE-C Class Files folder in Google Drive',
    );
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadFileToGoogleDrive(params: {
  accessToken: string;
  file: File;
  fileName: string;
}): Promise<{
  driveFileId: string;
  viewUrl: string;
  downloadUrl: string;
  sizeBytes: number;
  mimeType: string;
}> {
  const { accessToken, file, fileName } = params;
  if (file.size <= 0) {
    throw new Error('The selected file is empty (0 bytes). Please choose a valid file.');
  }
  if (file.size > 100 * 1024 * 1024) {
    throw new Error('Files uploaded through the portal can be up to 100 MB.');
  }

  const mimeType = file.type || 'application/octet-stream';
  const folderId = await getOrCreateClassFolder(accessToken);

  // Start resumable upload session so large PDFs/slides/videos upload reliably
  const initRes = await fetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,webContentLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: fileName,
        parents: [folderId],
      }),
    },
  );
  if (!initRes.ok) {
    throw await parseDriveApiError(initRes, 'Google Drive rejected the upload');
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return an upload session URL.');
  }

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': mimeType,
    },
    body: file,
  });
  if (!putRes.ok) {
    throw await parseDriveApiError(putRes, 'Upload to Google Drive failed');
  }

  const uploaded = (await putRes.json()) as {
    id: string;
    name?: string;
    size?: string;
    mimeType?: string;
    webViewLink?: string;
    webContentLink?: string;
  };

  // Share view-only by link so CSE-C students can open/download without signing into Google
  await fetch(`${DRIVE_API_BASE}/files/${uploaded.id}/permissions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      role: 'reader',
      type: 'anyone',
    }),
  }).catch((err) => {
    console.warn('Could not auto-set Drive link sharing:', err);
  });

  const viewUrl = `https://drive.google.com/file/d/${uploaded.id}/view?usp=sharing`;
  const downloadUrl = `https://drive.google.com/uc?export=download&id=${uploaded.id}`;

  return {
    driveFileId: uploaded.id,
    viewUrl,
    downloadUrl,
    sizeBytes: Number(uploaded.size) || file.size,
    mimeType: uploaded.mimeType || mimeType,
  };
}

export async function renameGoogleDriveFile(
  accessToken: string,
  driveFileId: string,
  newName: string,
): Promise<boolean> {
  const res = await fetch(`${DRIVE_API_BASE}/files/${driveFileId}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name: newName }),
  });
  if (res.status === 401) {
    clearDriveToken();
    throw new DriveAuthError();
  }
  return res.ok;
}

export async function deleteGoogleDriveFile(
  accessToken: string,
  driveFileId: string,
): Promise<'deleted' | 'not_owned_or_missing'> {
  const res = await fetch(`${DRIVE_API_BASE}/files/${driveFileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    clearDriveToken();
    throw new DriveAuthError();
  }
  if (res.status === 404 || res.status === 403) {
    return 'not_owned_or_missing';
  }
  if (!res.ok && res.status !== 204) {
    throw new Error(`Could not delete file from Google Drive (${res.status}).`);
  }
  return 'deleted';
}

export function extractDriveFileId(url: string): string | null {
  if (!url) return null;
  const match = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:.*&)?id=)([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

export function isGoogleDriveUrl(url: string): boolean {
  return Boolean(extractDriveFileId(url));
}

export function getDrivePreviewUrl(url: string): string | null {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/file/d/${id}/preview` : null;
}

export function getDriveDownloadUrl(url: string): string | null {
  const id = extractDriveFileId(url);
  return id ? `https://drive.google.com/uc?export=download&id=${id}` : null;
}

export function formatDriveBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
