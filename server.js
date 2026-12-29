// server.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var IS_PROD = process.env.NODE_ENV === "production";
var SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16 ? process.env.SESSION_SECRET.trim() : crypto.randomBytes(32).toString("hex");
var DEFAULT_ADMIN_USERNAME = "CSE-C";
var DEFAULT_ADMIN_SALT = "csec_admin_v1_salt_9f3a";
var DEFAULT_ADMIN_HASH = "1b38158744aa9c52039d36b11de79e43d208d1c13d4998724edd8e160318d63179037f15160269e7f0d82d26cd7c8fa59b073e262183709471891443ce037d15";
var ROLL_NO_REGEX = /^(23X|24X|25X)[A-Z0-9]{6,8}[0-9]$/;
var TOKEN_TTL_MS = 1e3 * 60 * 60 * 12;
function base64UrlEncode(input) {
  return Buffer.from(input, "utf8").toString("base64url");
}
function base64UrlDecode(input) {
  return Buffer.from(input, "base64url").toString("utf8");
}
function signToken(payload) {
  const fullPayload = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS
  };
  const data = base64UrlEncode(JSON.stringify(fullPayload));
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}
function verifyToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(base64UrlDecode(data));
    if (!parsed || typeof parsed.exp !== "number" || parsed.exp < Date.now()) return null;
    if (!["student", "faculty", "admin"].includes(parsed.role)) return null;
    if (typeof parsed.userId !== "string" || typeof parsed.displayName !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}
function extractBearer(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return void 0;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : void 0;
}
function hashPasswordScrypt(password, salt) {
  const useSalt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, useSalt, 64).toString("hex");
  return { hash, salt: useSalt };
}
function verifyScrypt(password, salt, expectedHex) {
  try {
    const computed = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}
function verifyAdminCredentials(username, password) {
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
function requireRole(allowed) {
  return (req, res, next) => {
    const session = verifyToken(extractBearer(req));
    if (!session) {
      res.status(401).json({ error: "Authentication required. Please sign in again." });
      return;
    }
    if (!allowed.includes(session.role)) {
      res.status(403).json({ error: "You do not have permission for this action." });
      return;
    }
    req.session = session;
    next();
  };
}
async function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "512kb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  app.post("/api/auth/admin-login", (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== "string" || typeof password !== "string") {
      res.status(400).json({ error: "Username and password are required." });
      return;
    }
    if (username.length > 64 || password.length > 128) {
      res.status(400).json({ error: "Invalid credential length." });
      return;
    }
    if (!verifyAdminCredentials(username, password)) {
      res.status(401).json({ error: "Invalid admin username or password." });
      return;
    }
    const resolvedUser = process.env.ADMIN_USERNAME?.trim() && process.env.ADMIN_USERNAME.trim().length > 0 ? process.env.ADMIN_USERNAME.trim() : DEFAULT_ADMIN_USERNAME;
    const token = signToken({
      role: "admin",
      userId: resolvedUser,
      displayName: "CSE-C Administrator"
    });
    res.json({
      role: "admin",
      token,
      userId: resolvedUser,
      displayName: "CSE-C Administrator"
    });
  });
  app.post("/api/auth/student-login", (req, res) => {
    const { rollNo } = req.body ?? {};
    if (typeof rollNo !== "string") {
      res.status(400).json({ error: "College ID is required." });
      return;
    }
    const normalized = rollNo.trim().toUpperCase();
    if (!ROLL_NO_REGEX.test(normalized)) {
      res.status(400).json({
        error: "College ID must be 10\u201312 letters/numbers, start with 23X, 24X, or 25X, and end with a number."
      });
      return;
    }
    const batch = normalized.slice(0, 3);
    const token = signToken({
      role: "student",
      userId: normalized,
      displayName: normalized,
      batch
    });
    res.json({
      role: "student",
      token,
      userId: normalized,
      displayName: normalized,
      batch
    });
  });
  app.post("/api/auth/hash-password", requireRole(["admin"]), (req, res) => {
    const { password } = req.body ?? {};
    if (typeof password !== "string" || password.trim().length < 4 || password.length > 128) {
      res.status(400).json({ error: "Password must be between 4 and 128 characters." });
      return;
    }
    const { hash, salt } = hashPasswordScrypt(password);
    res.json({ passwordHash: hash, passwordSalt: salt });
  });
  app.post("/api/auth/verify-faculty", (req, res) => {
    const {
      password,
      passwordHash,
      passwordSalt,
      facultyId,
      displayId,
      name,
      subject,
      active
    } = req.body ?? {};
    if (typeof password !== "string" || typeof passwordHash !== "string" || typeof passwordSalt !== "string" || typeof facultyId !== "string" || typeof name !== "string") {
      res.status(400).json({ error: "Incomplete faculty authentication payload." });
      return;
    }
    if (active === false) {
      res.status(403).json({ error: "This faculty account has been disabled by Admin." });
      return;
    }
    if (password.length > 128 || passwordHash.length > 160 || passwordSalt.length > 64) {
      res.status(400).json({ error: "Invalid credential format." });
      return;
    }
    if (!verifyScrypt(password, passwordSalt, passwordHash)) {
      res.status(401).json({ error: "Invalid Faculty ID or password." });
      return;
    }
    const safeDisplayId = typeof displayId === "string" && displayId.trim() ? displayId.trim() : facultyId;
    const safeSubject = typeof subject === "string" ? subject.slice(0, 80) : "";
    const token = signToken({
      role: "faculty",
      userId: facultyId.slice(0, 64),
      displayName: name.slice(0, 80),
      subject: safeSubject
    });
    res.json({
      role: "faculty",
      token,
      userId: facultyId.slice(0, 64),
      displayId: safeDisplayId,
      displayName: name.slice(0, 80),
      subject: safeSubject
    });
  });
  app.get("/api/auth/me", (req, res) => {
    const session = verifyToken(extractBearer(req));
    if (!session) {
      res.status(401).json({ error: "Not authenticated" });
      return;
    }
    res.json({
      role: session.role,
      userId: session.userId,
      displayName: session.displayName,
      subject: session.subject,
      batch: session.batch
    });
  });
  app.post("/api/auth/logout", (_req, res) => {
    res.json({ ok: true });
  });
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`CSE-C Connect server listening on http://localhost:${PORT}`);
  });
}
void createApp();
