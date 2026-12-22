import crypto from "node:crypto";

function digest(value) {
  return crypto.createHash("sha256").update(String(value)).digest();
}

function matches(actual, expected) {
  return crypto.timingSafeEqual(digest(actual), digest(expected));
}

export function createAdminAuth({ username, password, sessionHours = 8 }) {
  const sessions = new Map();
  const ttlMs = Math.max(1, Number(sessionHours) || 8) * 60 * 60 * 1000;

  const tokenFrom = request => {
    const header = String(request?.headers?.authorization || "");
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  };

  const removeExpired = () => {
    const now = Date.now();
    for (const [tokenHash, expiresAt] of sessions) if (expiresAt <= now) sessions.delete(tokenHash);
  };

  function login(candidateUsername, candidatePassword) {
    removeExpired();
    if (!matches(String(candidateUsername).trim(), username) || !matches(candidatePassword, password)) return null;
    const token = crypto.randomBytes(32).toString("base64url");
    sessions.set(digest(token).toString("hex"), Date.now() + ttlMs);
    return { token, username, expiresInHours: ttlMs / 60 / 60 / 1000 };
  }

  function authenticate(request) {
    removeExpired();
    const token = tokenFrom(request);
    if (!token) return false;
    return sessions.has(digest(token).toString("hex"));
  }

  function logout(request) {
    const token = tokenFrom(request);
    if (token) sessions.delete(digest(token).toString("hex"));
  }

  return { login, authenticate, logout };
}
