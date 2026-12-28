import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Session signing key (uses env var when configured, otherwise secure random in-memory key)
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

// Default permanent CSE-C admin credentials stored only as salted scrypt hash
const DEFAULT_ADMIN_USERNAME = 'CSE-C';
const DEFAULT_ADMIN_SALT = 'csec_admin_v1_salt_9f3a';
const DEFAULT_ADMIN_HASH =
  '1b38158744aa9c52039d36b11de79e43d208d1c13d4998724edd8e160318d63179037f15160269e7f0d82d26cd7c8fa59b073e262183709471891443ce037d15';

const ROLL_NO_REGEX = /^(23X|24X|25X)[A-Z0-9]{6,8}[0-9]$/;
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

type Role = 'student' | 'faculty' | 'admin';

interface TokenPayload {
  role: Role;
  userId: string;
  displayName: string;
  subject?: string;
  batch?: 'ALL' | '23X' | '24X' | '25X';
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signToken(payload: Omit<TokenPayload, 'exp'>): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const data = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string | undefined): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(data)) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    if (!['student', 'faculty', 'admin'].includes(parsed.role)) return null;
    if (typeof parsed.userId !== 'string' || typeof parsed.displayName !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : undefined;
}

function hashPasswordScrypt(password: string, salt?: string): { hash: string; salt: string } {
  const useSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, useSalt, 64).toString('hex');
  return { hash, salt: useSalt };
}

function verifyScrypt(password: string, salt: string, expectedHex: string): boolean {
  try {
    const computed = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

function verifyAdminCredentials(username: string, password: string): boolean {
  const envUser = process.env.ADMIN_USERNAME?.trim();
  const envPass = process.env.ADMIN_PASSWORD;
  const expectedUser = envUser && envUser.length > 0 ? envUser : DEFAULT_ADMIN_USERNAME;

  const userBuf = Buffer.from(username.trim());
  const expectedUserBuf = Buffer.from(expectedUser);
  if (userBuf.length !== expectedUserBuf.length) return false;
  if (!crypto.timingSafeEqual(userBuf, expectedUserBuf)) return false;

  if (envPass && envPass.length > 0) {
    const passBuf = Buffer.from(password);
    const expectedPassBuf = Buffer.from(envPass);
    if (passBuf.length !== expectedPassBuf.length) return false;
    return crypto.timingSafeEqual(passBuf, expectedPassBuf);
  }

  return verifyScrypt(password, DEFAULT_ADMIN_SALT, DEFAULT_ADMIN_HASH);
}

function requireRole(allowed: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const session = verifyToken(extractBearer(req));
    if (!session) {
      res.status(401).json({ error: 'Authentication required. Please sign in again.' });
      return;
    }
    if (!allowed.includes(session.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    (req as Request & { session?: TokenPayload }).session = session;
    next();
  };
}

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Basic security headers compatible with iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Admin Login (permanent CSE-C credentials verified server-side via scrypt)
  app.post('/api/auth/admin-login', (req, res) => {
    const { username, password } = (req.body ?? {}) as { username?: unknown; password?: unknown };
    if (typeof username !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }
    if (username.length > 64 || password.length > 128) {
      res.status(400).json({ error: 'Invalid credential length.' });
      return;
    }
    if (!verifyAdminCredentials(username, password)) {
      res.status(401).json({ error: 'Invalid admin username or password.' });
      return;
    }
    const resolvedUser =
      process.env.ADMIN_USERNAME?.trim() && process.env.ADMIN_USERNAME.trim().length > 0
        ? process.env.ADMIN_USERNAME.trim()
        : DEFAULT_ADMIN_USERNAME;
    const token = signToken({
      role: 'admin',
      userId: resolvedUser,
      displayName: 'CSE-C Administrator',
    });
    res.json({
      role: 'admin',
      token,
      userId: resolvedUser,
      displayName: 'CSE-C Administrator',
    });
  });

  // Student Login (College ID only, no password)
  app.post('/api/auth/student-login', (req, res) => {
    const { rollNo } = (req.body ?? {}) as { rollNo?: unknown };
    if (typeof rollNo !== 'string') {
      res.status(400).json({ error: 'College ID is required.' });
      return;
    }
    const normalized = rollNo.trim().toUpperCase();
    if (!ROLL_NO_REGEX.test(normalized)) {
      res.status(400).json({
        error:
          'College ID must be 10–12 letters/numbers, start with 23X, 24X, or 25X, and end with a number.',
      });
      return;
    }
    const batch = normalized.slice(0, 3) as '23X' | '24X' | '25X';
    const token = signToken({
      role: 'student',
      userId: normalized,
      displayName: normalized,
      batch,
    });
    res.json({
      role: 'student',
      token,
      userId: normalized,
      displayName: normalized,
      batch,
    });
  });

  // Admin-only password hashing endpoint so plaintext faculty passwords are never stored in Firestore
  app.post('/api/auth/hash-password', requireRole(['admin']), (req, res) => {
    const { password } = (req.body ?? {}) as { password?: unknown };
    if (typeof password !== 'string' || password.trim().length < 4 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
      return;
    }
    const { hash, salt } = hashPasswordScrypt(password);
    res.json({ passwordHash: hash, passwordSalt: salt });
  });

  // Verify faculty login credentials against stored salted scrypt hash
  app.post('/api/auth/verify-faculty', (req, res) => {
    const {
      password,
      passwordHash,
      passwordSalt,
      facultyId,
      displayId,
      name,
      subject,
      active,
    } = (req.body ?? {}) as {
      password?: unknown;
      passwordHash?: unknown;
      passwordSalt?: unknown;
      facultyId?: unknown;
      displayId?: unknown;
      name?: unknown;
      subject?: unknown;
      active?: unknown;
    };

    if (
      typeof password !== 'string' ||
      typeof passwordHash !== 'string' ||
      typeof passwordSalt !== 'string' ||
      typeof facultyId !== 'string' ||
      typeof name !== 'string'
    ) {
      res.status(400).json({ error: 'Incomplete faculty authentication payload.' });
      return;
    }
    if (active === false) {
      res.status(403).json({ error: 'This faculty account has been disabled by Admin.' });
      return;
    }
    if (password.length > 128 || passwordHash.length > 160 || passwordSalt.length > 64) {
      res.status(400).json({ error: 'Invalid credential format.' });
      return;
    }
    if (!verifyScrypt(password, passwordSalt, passwordHash)) {
      res.status(401).json({ error: 'Invalid Faculty ID or password.' });
      return;
    }
    const safeDisplayId = typeof displayId === 'string' && displayId.trim() ? displayId.trim() : facultyId;
    const safeSubject = typeof subject === 'string' ? subject.slice(0, 80) : '';
    const token = signToken({
      role: 'faculty',
      userId: facultyId.slice(0, 64),
      displayName: name.slice(0, 80),
      subject: safeSubject,
    });
    res.json({
      role: 'faculty',
      token,
      userId: facultyId.slice(0, 64),
      displayId: safeDisplayId,
      displayName: name.slice(0, 80),
      subject: safeSubject,
    });
  });

  app.get('/api/auth/me', (req, res) => {
    const session = verifyToken(extractBearer(req));
    if (!session) {
      res.status(401).json({ error: 'Not authenticated' });
      return;
    }
    res.json({
      role: session.role,
      userId: session.userId,
      displayName: session.displayName,
      subject: session.subject,
      batch: session.batch,
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CSE-C Connect server listening on http://localhost:${PORT}`);
  });
}

void createApp();
