// Connection hardening for the bridge daemon's loopback WebSocket.
//
//  1. Reject any handshake that carries an Origin header (browsers always send
//     one; none of our legitimate clients do — Swift URLSessionWebSocketTask and
//     the Node `ws` client omit it).
//  2. Reject any Host header other than 127.0.0.1:<port> / localhost:<port>
//     (DNS-rebinding defence).
//  3. Require a shared secret in the `X-CIS-Token` header. The daemon creates it
//     on first start (32 random bytes, hex) at TOKEN_FILE with mode 0600. The
//     sandboxed Safari extension reads the same file through a read-only
//     temporary-exception entitlement scoped to exactly this path.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const TOKEN_HEADER = "x-cis-token";
export const TOKEN_FILE = process.env.CIS_TOKEN_FILE ||
  path.join(os.homedir(), "Library/Application Support/Claude in Safari/bridge-token");

const VALID = /^[0-9a-f]{64,}$/;

// Client side: current token, or null if the daemon hasn't created it yet.
export function readToken() {
  try {
    const t = fs.readFileSync(TOKEN_FILE, "utf8").trim();
    return VALID.test(t) ? t : null;
  } catch { return null; }
}

export function authHeaders() {
  const t = readToken();
  return t ? { [TOKEN_HEADER]: t } : {};
}

// Daemon side: load the token, creating it (0600) if missing or malformed.
export function ensureToken() {
  const existing = readToken();
  if (existing) {
    try { fs.chmodSync(TOKEN_FILE, 0o600); } catch {}
    return existing;
  }
  const t = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
  const tmp = `${TOKEN_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, t + "\n", { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, TOKEN_FILE);
  return t;
}

const digest = (s) => crypto.createHash("sha256").update(String(s)).digest();
function tokenMatches(presented, expected) {
  if (typeof presented !== "string" || !presented) return false;
  // Hash both so the buffers are equal length; compare in constant time.
  return crypto.timingSafeEqual(digest(presented), digest(expected));
}

// Returns a `verifyClient` for `new WebSocketServer(...)`. `onReject(reason)`
// is called with a short reason (never the token itself).
export function makeVerifyClient({ host, port, token, onReject = () => {} }) {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `${host}:${port}`].map((h) => h.toLowerCase()));
  return (info, cb) => {
    const h = info.req.headers;
    if (h.origin !== undefined) { onReject(`origin not allowed (${String(h.origin).slice(0, 80)})`); return cb(false, 403, "Forbidden"); }
    if (!allowedHosts.has(String(h.host || "").toLowerCase())) { onReject(`bad host header (${String(h.host || "").slice(0, 80)})`); return cb(false, 403, "Forbidden"); }
    if (!tokenMatches(h[TOKEN_HEADER], token)) { onReject(h[TOKEN_HEADER] ? "wrong token" : "missing token"); return cb(false, 401, "Unauthorized"); }
    cb(true);
  };
}
