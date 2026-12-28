import type { SessionState } from './types';

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function loginAdminApi(username: string, password: string): Promise<SessionState> {
  const res = await fetch('/api/auth/admin-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return readJson<SessionState>(res);
}

export async function loginStudentApi(rollNo: string): Promise<SessionState> {
  const res = await fetch('/api/auth/student-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rollNo }),
  });
  return readJson<SessionState>(res);
}

export async function hashFacultyPasswordApi(
  adminToken: string,
  password: string,
): Promise<{ passwordHash: string; passwordSalt: string }> {
  const res = await fetch('/api/auth/hash-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ password }),
  });
  return readJson<{ passwordHash: string; passwordSalt: string }>(res);
}

export async function verifyFacultyApi(params: {
  password: string;
  passwordHash: string;
  passwordSalt: string;
  facultyId: string;
  displayId: string;
  name: string;
  subject: string;
  active: boolean;
}): Promise<SessionState> {
  const res = await fetch('/api/auth/verify-faculty', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return readJson<SessionState>(res);
}

export async function verifySessionApi(
  token: string,
): Promise<{ status: 'valid'; session: Omit<SessionState, 'token'> } | { status: 'invalid' } | { status: 'error' }> {
  try {
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 || res.status === 403) {
      return { status: 'invalid' };
    }
    if (!res.ok) {
      return { status: 'error' };
    }
    const data = (await res.json()) as Omit<SessionState, 'token'>;
    return { status: 'valid', session: data };
  } catch {
    return { status: 'error' };
  }
}

export async function logoutApi(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
}
