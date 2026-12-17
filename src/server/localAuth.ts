import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';

/**
 * Local (non-Firebase) sign-in.
 *
 * Purpose: the app must stay usable when Firebase's authorized-domain list does
 * not include the origin it is served from. Accounts live in PostgreSQL
 * (`local_credentials` + the existing `profiles` table), passwords are hashed
 * with scrypt, and the server issues its own HMAC-signed bearer token that
 * `requireAuth` accepts alongside Firebase ID tokens. RBAC, manager facility
 * scoping and audit logging are untouched: both paths resolve to the same
 * `profiles` row.
 *
 * It is on by default; set LOCAL_AUTH_ENABLED=false to switch it off.
 */

export const LOCAL_SESSION_PREFIX = 'slotix_local.';
export const LOCAL_SESSION_COOKIE = 'slotix_session';
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;
/** File used to keep one stable signing secret when no env secret is set. */
const SECRET_FILE = path.resolve(process.cwd(), '.slotix-session-secret');
const KEY_LENGTH = 64;
const MAX_ATTEMPTS = 8;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: string,
  keylen: number
) => Promise<Buffer>;

export function isLocalAuthEnabled(): boolean {
  // Email + password must work without Firebase, so this is on unless the
  // operator explicitly turns it off.
  return (process.env.LOCAL_AUTH_ENABLED || '').trim().toLowerCase() !== 'false';
}

let cachedSecret: string | null = null;

/**
 * Returns one stable signing secret. It prefers AUTH_SESSION_SECRET (or
 * QR_SIGNING_SECRET) and otherwise keeps a random secret in a local file, so a
 * server restart does not expire every signed-in session.
 */
function sessionSecret(): string {
  if (cachedSecret) return cachedSecret;
  const configured = (process.env.AUTH_SESSION_SECRET || process.env.QR_SIGNING_SECRET || '').trim();
  if (configured) {
    cachedSecret = configured;
    return configured;
  }
  try {
    if (existsSync(SECRET_FILE)) {
      const stored = readFileSync(SECRET_FILE, 'utf8').trim();
      if (stored) {
        cachedSecret = stored;
        return stored;
      }
    }
    const generated = randomBytes(48).toString('hex');
    writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    cachedSecret = generated;
    return generated;
  } catch (error) {
    throw new Error(
      'Local sign-in needs AUTH_SESSION_SECRET (or QR_SIGNING_SECRET), or a writable project folder for .slotix-session-secret.',
      { cause: error }
    );
  }
}

export function readCookieValue(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/** Sets the persistent session cookie: HttpOnly, SameSite=Lax, 7 days. */
export function setLocalSessionCookie(
  res: { setHeader: (name: string, value: string) => void },
  token: string,
  secure = false
): void {
  const parts = [
    `${LOCAL_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearLocalSessionCookie(
  res: { setHeader: (name: string, value: string) => void },
  secure = false
): void {
  const parts = [
    `${LOCAL_SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  if (expected.length !== KEY_LENGTH) return false;
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return timingSafeEqual(derived, expected);
}

export interface LocalSessionClaims {
  profileId: string | number;
  email: string;
  expiresAt: number;
}

export function issueLocalSessionToken(profileId: string | number, email: string): string {
  const claims: LocalSessionClaims = {
    profileId,
    email,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${LOCAL_SESSION_PREFIX}${payload}.${signature}`;
}

export function isLocalSessionToken(token: string): boolean {
  return token.startsWith(LOCAL_SESSION_PREFIX);
}

export function readLocalSessionToken(token: string): LocalSessionClaims | null {
  if (!isLocalSessionToken(token)) return null;
  const [payload, signature] = token.slice(LOCAL_SESSION_PREFIX.length).split('.');
  if (!payload || !signature) return null;

  let expectedSignature: string;
  try {
    expectedSignature = createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  } catch {
    return null;
  }

  const given = Buffer.from(signature);
  const expected = Buffer.from(expectedSignature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as unknown;
    if (
      typeof claims !== 'object' ||
      claims === null ||
      typeof (claims as LocalSessionClaims).email !== 'string' ||
      typeof (claims as LocalSessionClaims).expiresAt !== 'number'
    ) {
      return null;
    }
    // profileId can be a number (legacy SERIAL ids) or a string (UUID ids)
    const profileId = (claims as LocalSessionClaims).profileId;
    if (typeof profileId !== 'number' && typeof profileId !== 'string') return null;
    if ((claims as LocalSessionClaims).expiresAt <= Date.now()) return null;
    return claims as LocalSessionClaims;
  } catch {
    return null;
  }
}

let credentialTableEnsured = false;

/** Additive, idempotent DDL: creates only the new credential table. */
export async function ensureLocalCredentialTable(): Promise<void> {
  if (credentialTableEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS local_credentials (
      id SERIAL PRIMARY KEY,
      profile_id INTEGER NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    )
  `);
  // Username was added after the table shipped; ADD COLUMN IF NOT EXISTS keeps
  // this safe to run on every boot.
  await db.execute(sql`
    ALTER TABLE local_credentials
    ADD COLUMN IF NOT EXISTS username TEXT NOT NULL DEFAULT ''
  `);
  credentialTableEnsured = true;
}

const attempts = new Map<string, { count: number; resetAt: number }>();

export function isThrottled(key: string): boolean {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}

export function noteFailedAttempt(key: string): void {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now > entry.resetAt) {
    attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return;
  }
  entry.count += 1;
}

export function clearAttempts(key: string): void {
  attempts.delete(key);
}
