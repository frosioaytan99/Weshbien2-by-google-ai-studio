import crypto from 'crypto';
import type {Request, Response, NextFunction} from 'express';
import type {DecodedIdToken} from 'firebase-admin/auth';
import {eq} from 'drizzle-orm';
import {adminAuth} from '../lib/firebase-admin.ts';
import {db} from '../db/index.ts';
import {profiles} from '../db/schema.ts';

export type ProfileRow = typeof profiles.$inferSelect;
export type PublicProfile = Omit<ProfileRow, 'passwordHash'>;

export interface AuthRequest extends Request {
  user?: {uid: string; email?: string; name?: string; picture?: string; email_verified?: boolean};
  profile?: PublicProfile;
}

const PRIMARY_ADMIN_EMAIL = 'frosioaytan92@gmail.com';
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours

export function sanitizeProfile<T extends Record<string, unknown>>(
  row: T,
): Omit<T, 'passwordHash'> {
  const {passwordHash: _removed, ...safe} = row;
  return safe;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hexHash] = storedHash.split(':');
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(hexHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function signSessionToken(uid: string, email: string): string {
  const payload = {
    uid,
    email,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `wb2.${payloadB64}.${sig}`;
}

export function verifySessionToken(
  token: string,
): {uid: string; email: string} | null {
  if (!token.startsWith('wb2.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as {uid?: string; email?: string; exp?: number};
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return {uid: parsed.uid, email: parsed.email || ''};
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'wb2_session';

export function parseSessionCookie(cookieHeader?: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return null;
}

export function extractAuthToken(req: Pick<Request, 'headers'>): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) return bearer;
  }
  return parseSessionCookie(req.headers.cookie);
}

export function setSessionCookie(
  req: Request,
  res: Response,
  token: string,
  rememberMe = true,
): void {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: '/',
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    ...(rememberMe ? {maxAge: SESSION_TTL_MS} : {}),
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    path: '/',
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
  });
}

const MODERATOR_TTL_MS = 12 * 60 * 60 * 1000; // 12 heures en mémoire uniquement

export function verifyPlaintextSecret(
  candidate: string,
  expectedSecret: string,
): boolean {
  if (!candidate || !expectedSecret) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(expectedSecret).digest();
  return crypto.timingSafeEqual(a, b);
}

export function signModeratorToken(uid: string): string {
  const payload = {
    uid,
    scope: 'moderator',
    exp: Date.now() + MODERATOR_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`mod:${payloadB64}`)
    .digest('base64url');
  return `wb2mod.${payloadB64}.${sig}`;
}

export function verifyModeratorToken(token: string): {uid: string} | null {
  if (!token.startsWith('wb2mod.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(`mod:${payloadB64}`)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8'),
    ) as {uid?: string; scope?: string; exp?: number};
    if (
      !parsed.uid ||
      parsed.scope !== 'moderator' ||
      !parsed.exp ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {uid: parsed.uid};
  } catch {
    return null;
  }
}

function buildPseudoBase(email: string, name?: string): string {
  const raw = (name || email.split('@')[0] || 'membre')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 18);
  return raw.length >= 3 ? raw : 'membre';
}

export async function ensureProfile(decoded: {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
}): Promise<PublicProfile> {
  const existing = await db
    .select()
    .from(profiles)
    .where(eq(profiles.uid, decoded.uid))
    .limit(1);

  if (existing[0]) {
    if (
      decoded.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL &&
      existing[0].role !== 'admin'
    ) {
      const updated = await db
        .update(profiles)
        .set({
          role: 'admin',
          isVerified: Boolean(decoded.email_verified),
          isOnline: true,
          lastSeenAt: new Date(),
        })
        .where(eq(profiles.id, existing[0].id))
        .returning();
      return sanitizeProfile(updated[0]);
    }
    return sanitizeProfile(existing[0]);
  }

  const email = (decoded.email ?? '').toLowerCase();
  // Si un compte local existe déjà avec le même e-mail, le rattacher proprement si uid local
  if (email) {
    const byEmail = await db
      .select()
      .from(profiles)
      .where(eq(profiles.email, email))
      .limit(1);
    if (byEmail[0] && byEmail[0].status === 'active') {
      return sanitizeProfile(byEmail[0]);
    }
  }

  const base = buildPseudoBase(email, decoded.name);
  const suffix = decoded.uid.slice(-4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
  const pseudo = `${base}_${suffix}`;
  const displayName = decoded.name || base;
  const role = email === PRIMARY_ADMIN_EMAIL ? 'admin' : 'member';

  const inserted = await db
    .insert(profiles)
    .values({
      uid: decoded.uid,
      email,
      pseudo,
      displayName,
      avatarUrl: decoded.picture ?? '',
      coverUrl: '/src/assets/images/weshbien_cover_urban_1796836228614.jpg',
      role,
      isVerified: Boolean(decoded.email_verified),
      isOnline: true,
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email,
        isVerified: Boolean(decoded.email_verified),
        lastSeenAt: new Date(),
      },
    })
    .returning();

  return sanitizeProfile(inserted[0]);
}

export async function resolveTokenToProfile(token: string): Promise<{
  user: {uid: string; email?: string; name?: string; picture?: string; email_verified?: boolean};
  profile: PublicProfile;
} | null> {
  if (token.startsWith('wb2.')) {
    const verified = verifySessionToken(token);
    if (!verified) return null;
    const [found] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, verified.uid))
      .limit(1);
    if (!found) return null;
    return {
      user: {
        uid: found.uid,
        email: found.email,
        name: found.displayName,
        email_verified: found.isVerified,
      },
      profile: sanitizeProfile(found),
    };
  }

  const decoded: DecodedIdToken = await adminAuth.verifyIdToken(token);
  const profile = await ensureProfile(decoded);
  return {user: decoded, profile};
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractAuthToken(req);
  if (!token) {
    res.status(401).json({error: 'Authentification requise.'});
    return;
  }

  try {
    const resolved = await resolveTokenToProfile(token);
    if (!resolved) {
      res.status(401).json({error: 'Session invalide ou expirée.'});
      return;
    }
    if (
      resolved.profile.status === 'suspended' ||
      resolved.profile.status === 'deleted'
    ) {
      res
        .status(403)
        .json({error: 'Ce compte est actuellement suspendu ou supprimé.'});
      return;
    }
    req.user = resolved.user;
    req.profile = resolved.profile;
    next();
  } catch (error) {
    console.error('Erreur de vérification du jeton:', error);
    res.status(401).json({error: 'Session invalide ou expirée.'});
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractAuthToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const resolved = await resolveTokenToProfile(token);
    if (resolved && resolved.profile.status === 'active') {
      req.user = resolved.user;
      req.profile = resolved.profile;
    }
  } catch {
    // Continuer en visiteur si le jeton est invalide
  }
  next();
};

export function hasValidModeratorToken(req: AuthRequest): boolean {
  if (!req.profile) return false;
  const headerVal = req.headers['x-moderator-token'];
  const modToken = typeof headerVal === 'string' ? headerVal.trim() : '';
  if (!modToken) return false;
  const verified = verifyModeratorToken(modToken);
  return Boolean(verified && verified.uid === req.profile.uid);
}

export function isModeratorRequest(req: AuthRequest): boolean {
  if (!req.profile) return false;
  return (
    req.profile.role === 'admin' ||
    req.profile.role === 'moderator' ||
    hasValidModeratorToken(req)
  );
}

export const requireModerator = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!isModeratorRequest(req)) {
    res
      .status(403)
      .json({error: 'Accès réservé aux modérateurs autorisés par rôle ou code.'});
    return;
  }
  next();
};

export const requireAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.profile || req.profile.role !== 'admin') {
    res
      .status(403)
      .json({error: 'Accès strictement réservé aux administrateurs.'});
    return;
  }
  next();
};
