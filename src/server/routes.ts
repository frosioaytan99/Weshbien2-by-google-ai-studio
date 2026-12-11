import {Router} from 'express';
import {and, desc, eq, ilike, inArray, ne, or, sql} from 'drizzle-orm';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {z} from 'zod';
import {db} from '../db/index.ts';
import {
  adminLogs,
  albums,
  appSettings,
  blockedUsers,
  comments,
  conversationMembers,
  conversations,
  friendships,
  messages,
  moderationResults,
  notifications,
  photos,
  posts,
  profiles,
  questions,
  reactions,
  reports,
} from '../db/schema.ts';
import type {RequestHandler} from 'express';
import {
  clearSessionCookie,
  ensureProfile,
  hashPassword,
  hasValidModeratorToken,
  isModeratorRequest,
  optionalAuth,
  requireAdmin,
  requireAuth,
  requireModerator,
  sanitizeProfile,
  setSessionCookie,
  signModeratorToken,
  signSessionToken,
  verifyPassword,
  verifyPlaintextSecret,
  type AuthRequest,
  type PublicProfile,
} from '../middleware/auth.ts';
import {createRateLimiter} from './rateLimit.ts';
import {analyzeWithLia} from './lia.ts';
import {
  fetchSafeRemoteImageDataUrl,
  generateArtworkSvg,
} from './studio.ts';
import {
  buildStoredTransferCodeEntry,
  decryptSecretVaultNote,
  decryptWithMasterKey,
  encryptSecretVaultNote,
  encryptWithMasterKey,
  generateTransferCodes,
  parseTransferVaultPayload,
  summarizeTransferVault,
  verifyTransferCodeEntry,
} from './transferVault.ts';
import {emitToProfiles} from './ws.ts';

const rawRouter = Router();

const wrapHandler = (fn: RequestHandler): RequestHandler => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

// Assure qu'aucune erreur asynchrone ne fait planter le serveur Express
export const apiRouter = new Proxy(rawRouter, {
  get(target, prop, receiver) {
    if (
      prop === 'get' ||
      prop === 'post' ||
      prop === 'patch' ||
      prop === 'put' ||
      prop === 'delete'
    ) {
      return (pathArg: string, ...handlers: RequestHandler[]) =>
        (target[prop] as (...args: unknown[]) => unknown)(
          pathArg,
          ...handlers.map((h) => wrapHandler(h)),
        );
    }
    return Reflect.get(target, prop, receiver);
  },
});

const mutationLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  keyPrefix: 'mut',
});

const strictLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  keyPrefix: 'strict',
});

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, {recursive: true});
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  if (url.startsWith('/uploads/') || url.startsWith('/src/assets/images/')) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function getBlockedPairIds(profileId: number): Promise<Set<number>> {
  const rows = await db
    .select()
    .from(blockedUsers)
    .where(
      or(
        eq(blockedUsers.blockerId, profileId),
        eq(blockedUsers.blockedId, profileId),
      ),
    );
  const blocked = new Set<number>();
  for (const r of rows) {
    if (r.blockerId === profileId) blocked.add(r.blockedId);
    if (r.blockedId === profileId) blocked.add(r.blockerId);
  }
  return blocked;
}

async function getFriendIds(profileId: number): Promise<Set<number>> {
  const rows = await db
    .select()
    .from(friendships)
    .where(
      and(
        eq(friendships.status, 'accepted'),
        or(
          eq(friendships.requesterId, profileId),
          eq(friendships.addresseeId, profileId),
        ),
      ),
    );
  const friends = new Set<number>();
  for (const r of rows) {
    friends.add(r.requesterId === profileId ? r.addresseeId : r.requesterId);
  }
  return friends;
}

async function createNotification(params: {
  recipientId: number;
  actorId: number | null;
  type: string;
  title: string;
  body: string;
  linkPath: string;
}) {
  if (params.actorId && params.recipientId === params.actorId) return;
  const [inserted] = await db
    .insert(notifications)
    .values(params)
    .returning();
  if (inserted) {
    emitToProfiles([params.recipientId], 'notification:new', inserted);
  }
}

// Health check
apiRouter.get('/health', (_req, res) => {
  res.json({status: 'ok', app: 'Weshbien2', timestamp: Date.now()});
});

const ONLINE_GRACE_MS = 2 * 60 * 1000; // 2 minutes d'activité récente = En ligne

function computeIsOnline(isOnline: boolean, lastSeenAt: Date | string): boolean {
  if (isOnline) return true;
  const ts = new Date(lastSeenAt).getTime();
  return Number.isFinite(ts) && Date.now() - ts < ONLINE_GRACE_MS;
}

// Authentification directe sécurisée (scrypt + jeton HMAC + cookie HttpOnly)
const PRIMARY_ADMIN_EMAIL = 'frosioaytan92@gmail.com';

const registerAuthSchema = z.object({
  email: z.string().email('Adresse e-mail invalide.').max(160),
  password: z
    .string()
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
    .max(128),
  displayName: z.string().trim().min(2).max(50).optional(),
  rememberMe: z.boolean().optional(),
});

apiRouter.post('/auth/register', strictLimiter, async (req, res) => {
  const parsed = registerAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({error: parsed.error.issues[0]?.message || 'Données invalides.'});
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const existing = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, email))
    .limit(1);

  if (existing[0] && existing[0].status !== 'deleted') {
    res.status(409).json({
      error:
        'Un compte existe déjà avec cette adresse e-mail. Connectez-vous ou utilisez Google.',
    });
    return;
  }

  const baseName =
    parsed.data.displayName || email.split('@')[0] || 'membre';
  const pseudoBase = baseName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 16);
  const safeBase = pseudoBase.length >= 3 ? pseudoBase : 'membre';
  const suffix = crypto.randomBytes(2).toString('hex');
  const pseudo = `${safeBase}_${suffix}`;
  const uid = `local_${crypto.randomUUID()}`;
  const passwordHash = hashPassword(parsed.data.password);
  const role = email === PRIMARY_ADMIN_EMAIL ? 'admin' : 'member';

  const [created] = await db
    .insert(profiles)
    .values({
      uid,
      email,
      pseudo,
      displayName: baseName.slice(0, 50),
      passwordHash,
      coverUrl: '/src/assets/images/weshbien_cover_urban_1796836228614.jpg',
      role,
      isVerified: true,
      isOnline: true,
    })
    .returning();

  const token = signSessionToken(created.uid, created.email);
  setSessionCookie(req, res, token, parsed.data.rememberMe !== false);
  res.status(201).json({token, profile: sanitizeProfile(created)});
});

const loginAuthSchema = z.object({
  email: z.string().email('Adresse e-mail invalide.').max(160),
  password: z.string().min(1, 'Mot de passe requis.').max(128),
  rememberMe: z.boolean().optional(),
});

apiRouter.post('/auth/login', strictLimiter, async (req, res) => {
  const parsed = loginAuthSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({error: parsed.error.issues[0]?.message || 'Identifiants invalides.'});
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.email, email))
    .limit(1);

  if (!user || user.status === 'deleted') {
    res.status(401).json({error: 'E-mail ou mot de passe incorrect.'});
    return;
  }
  if (user.status === 'suspended') {
    res.status(403).json({error: 'Ce compte est actuellement suspendu.'});
    return;
  }
  if (!user.passwordHash) {
    res.status(401).json({
      error:
        'Ce compte a été créé via Google. Cliquez sur « Continuer avec Google » pour vous connecter.',
    });
    return;
  }

  if (!verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({error: 'E-mail ou mot de passe incorrect.'});
    return;
  }

  const [updated] = await db
    .update(profiles)
    .set({isOnline: true, lastSeenAt: new Date()})
    .where(eq(profiles.id, user.id))
    .returning();

  const token = signSessionToken(updated.uid, updated.email);
  setSessionCookie(req, res, token, parsed.data.rememberMe !== false);
  res.json({token, profile: sanitizeProfile(updated)});
});

apiRouter.post('/auth/logout', optionalAuth, async (req: AuthRequest, res) => {
  if (req.profile) {
    await db
      .update(profiles)
      .set({isOnline: false, lastSeenAt: new Date()})
      .where(eq(profiles.id, req.profile.id));
  }
  clearSessionCookie(req, res);
  res.json({ok: true});
});

apiRouter.post(
  '/auth/change-password',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({
        error: 'Le nouveau mot de passe doit contenir entre 8 et 128 caractères.',
      });
      return;
    }
    const passwordHash = hashPassword(newPassword);
    await db
      .update(profiles)
      .set({passwordHash})
      .where(eq(profiles.id, req.profile!.id));
    res.json({ok: true});
  },
);

apiRouter.post('/auth/reset-request', strictLimiter, async (_req, res) => {
  res.json({
    ok: true,
    message:
      'Si un compte correspond à cette adresse, les instructions ont été enregistrées. Vous pouvez aussi utiliser « Continuer avec Google ».',
  });
});

// Vérification directe d'un jeton ID Google (GIS / FedCM fallback multi-navigateurs)
function getConfiguredGoogleClientId(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      oAuthClientId?: string;
    };
    return parsed.oAuthClientId || '';
  } catch {
    return '';
  }
}

const googleTokenSchema = z.object({
  idToken: z.string().min(20).max(8192),
  rememberMe: z.boolean().optional(),
});

apiRouter.post('/auth/google-token', strictLimiter, async (req, res) => {
  const parsed = googleTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Jeton Google invalide.'});
    return;
  }

  const expectedClientId = getConfiguredGoogleClientId();
  if (!expectedClientId) {
    res.status(503).json({error: 'Configuration Google OAuth indisponible.'});
    return;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(
        parsed.data.idToken,
      )}`,
      {signal: controller.signal},
    ).finally(() => clearTimeout(timer));

    const info = (await verifyRes.json().catch(() => ({}))) as {
      aud?: string;
      iss?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
      exp?: string;
    };

    const expMs = Number(info.exp || 0) * 1000;
    const validIssuer =
      info.iss === 'https://accounts.google.com' ||
      info.iss === 'accounts.google.com';
    const emailVerified =
      info.email_verified === true || info.email_verified === 'true';

    if (
      !verifyRes.ok ||
      info.aud !== expectedClientId ||
      !validIssuer ||
      !info.sub ||
      !info.email ||
      !emailVerified ||
      !Number.isFinite(expMs) ||
      expMs <= Date.now()
    ) {
      res.status(401).json({error: 'Jeton Google refusé ou expiré.'});
      return;
    }

    const ensured = await ensureProfile({
      uid: `google_${info.sub}`,
      email: info.email,
      name: info.name,
      picture: info.picture,
      email_verified: true,
    });

    if (ensured.status === 'suspended' || ensured.status === 'deleted') {
      res.status(403).json({error: 'Ce compte est suspendu ou supprimé.'});
      return;
    }

    const token = signSessionToken(ensured.uid, ensured.email);
    setSessionCookie(req, res, token, parsed.data.rememberMe !== false);
    res.json({token, profile: ensured});
  } catch {
    res.status(502).json({
      error: 'Impossible de joindre Google pour vérifier votre connexion.',
    });
  }
});

// Appairage Google inter-navigateurs (pour WebViews Messenger/Instagram ou navigateurs restreints)
interface GoogleHandoffEntry {
  handoffId: string;
  secret: string;
  pairCode: string;
  expiresAt: number;
  status: 'pending' | 'completed';
  token?: string;
  profile?: PublicProfile;
}

const googleHandoffStore = new Map<string, GoogleHandoffEntry>();

function pruneGoogleHandoffs() {
  const now = Date.now();
  for (const [id, entry] of googleHandoffStore.entries()) {
    if (entry.expiresAt <= now) {
      googleHandoffStore.delete(id);
    }
  }
}

apiRouter.post('/auth/google-handoff/create', strictLimiter, (_req, res) => {
  pruneGoogleHandoffs();
  if (googleHandoffStore.size > 500) {
    const oldestKey = googleHandoffStore.keys().next().value;
    if (oldestKey) googleHandoffStore.delete(oldestKey);
  }

  const handoffId = crypto.randomBytes(12).toString('hex');
  const secret = crypto.randomBytes(24).toString('hex');
  const p1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const p2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const pairCode = `WB2G-${p1}-${p2}`;
  const expiresAt = Date.now() + 5 * 60 * 1000;

  googleHandoffStore.set(handoffId, {
    handoffId,
    secret,
    pairCode,
    expiresAt,
    status: 'pending',
  });

  res.json({handoffId, secret, pairCode, expiresAt});
});

apiRouter.get('/auth/google-handoff/status/:handoffId', (req, res) => {
  pruneGoogleHandoffs();
  const handoffId = String(req.params.handoffId || '').trim();
  const secret = String(req.query.secret || '').trim();
  const entry = googleHandoffStore.get(handoffId);

  if (!entry || !secret) {
    res.status(404).json({error: 'Demande d’appairage expirée ou introuvable.'});
    return;
  }

  const a = Buffer.from(secret);
  const b = Buffer.from(entry.secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    res.status(403).json({error: 'Accès refusé.'});
    return;
  }

  if (entry.status === 'completed' && entry.token && entry.profile) {
    setSessionCookie(req, res, entry.token, true);
    googleHandoffStore.delete(handoffId);
    res.json({
      status: 'completed',
      token: entry.token,
      profile: entry.profile,
    });
    return;
  }

  res.json({status: 'pending', expiresAt: entry.expiresAt});
});

const completeHandoffSchema = z.object({
  handoffId: z.string().trim().optional(),
  pairCode: z.string().trim().optional(),
});

apiRouter.post(
  '/auth/google-handoff/complete',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    pruneGoogleHandoffs();
    const parsed = completeHandoffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Paramètres invalides.'});
      return;
    }

    const hid = parsed.data.handoffId?.trim() || '';
    const code = parsed.data.pairCode?.trim().toUpperCase() || '';
    let matched: GoogleHandoffEntry | undefined;

    if (hid) {
      matched = googleHandoffStore.get(hid);
    } else if (code) {
      for (const entry of googleHandoffStore.values()) {
        if (entry.pairCode === code) {
          matched = entry;
          break;
        }
      }
    }

    if (!matched || matched.status !== 'pending' || matched.expiresAt <= Date.now()) {
      res.status(404).json({
        error: 'Code ou lien d’appairage expiré ou déjà utilisé.',
      });
      return;
    }

    const sessionToken = signSessionToken(req.profile!.uid, req.profile!.email);
    matched.status = 'completed';
    matched.token = sessionToken;
    matched.profile = req.profile!;

    res.json({
      ok: true,
      displayName: req.profile!.displayName,
    });
  },
);

// Upload image ou note vocale (base64 validé -> /uploads avec vérification stricte MIME & taille)
const uploadSchema = z.object({
  dataUrl: z.string().min(20),
});

const UPLOAD_EXT_BY_MIME: Record<string, {ext: string; prefix: string}> = {
  'image/jpeg': {ext: 'jpg', prefix: ''},
  'image/png': {ext: 'png', prefix: ''},
  'image/webp': {ext: 'webp', prefix: ''},
  'audio/webm': {ext: 'webm', prefix: 'voice-'},
  'audio/ogg': {ext: 'ogg', prefix: 'voice-'},
  'audio/mp4': {ext: 'm4a', prefix: 'voice-'},
  'audio/mpeg': {ext: 'mp3', prefix: 'voice-'},
};

apiRouter.post('/upload', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const parsed = uploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Fichier invalide.'});
    return;
  }

  const match = parsed.data.dataUrl.match(
    /^data:((?:image\/(?:jpeg|png|webp)|audio\/(?:webm|ogg|mp4|mpeg)))(?:;[a-zA-Z0-9.=_-]+)?;base64,([A-Za-z0-9+/=]+)$/,
  );
  if (!match) {
    res.status(400).json({
      error: 'Format non supporté. Utilisez JPEG, PNG, WebP ou audio WebM/OGG/MP4/MP3.',
    });
    return;
  }

  const mimeType = match[1];
  const meta = UPLOAD_EXT_BY_MIME[mimeType];
  if (!meta) {
    res.status(400).json({error: 'Type MIME non autorisé.'});
    return;
  }

  const buffer = Buffer.from(match[2], 'base64');
  const maxBytes = 2.5 * 1024 * 1024; // 2.5 Mo max
  if (buffer.length === 0 || buffer.length > maxBytes) {
    res.status(400).json({error: 'Taille de fichier limitée à 2,5 Mo.'});
    return;
  }

  const filename = `${meta.prefix}${crypto.randomUUID()}.${meta.ext}`;
  const targetPath = path.resolve(uploadsDir, filename);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    res.status(400).json({error: 'Chemin de fichier invalide.'});
    return;
  }

  fs.writeFileSync(targetPath, buffer);
  res.json({
    url: `/uploads/${filename}`,
    mimeType,
    sizeBytes: buffer.length,
  });
});

// Current profile
apiRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const [fresh] = await db
    .update(profiles)
    .set({isOnline: true, lastSeenAt: new Date()})
    .where(eq(profiles.id, req.profile!.id))
    .returning();
  res.json({profile: sanitizeProfile(fresh || req.profile!)});
});

// Heartbeat & Présence en ligne / dernière connexion
apiRouter.post('/presence/ping', requireAuth, async (req: AuthRequest, res) => {
  await db
    .update(profiles)
    .set({isOnline: true, lastSeenAt: new Date()})
    .where(eq(profiles.id, req.profile!.id));
  res.json({ok: true, serverTime: new Date().toISOString()});
});

apiRouter.get('/presence', optionalAuth, async (req: AuthRequest, res) => {
  const meId = req.profile?.id ?? null;
  const blocked = meId ? await getBlockedPairIds(meId) : new Set<number>();

  const rows = await db
    .select({
      id: profiles.id,
      pseudo: profiles.pseudo,
      displayName: profiles.displayName,
      avatarUrl: profiles.avatarUrl,
      isOnline: profiles.isOnline,
      lastSeenAt: profiles.lastSeenAt,
      moodText: profiles.moodText,
    })
    .from(profiles)
    .where(eq(profiles.status, 'active'))
    .orderBy(desc(profiles.isOnline), desc(profiles.lastSeenAt))
    .limit(50);

  const visible = rows
    .filter((p) => !blocked.has(p.id))
    .map((p) => ({
      ...p,
      isOnline: computeIsOnline(p.isOnline, p.lastSeenAt),
    }));

  res.json({
    onlineMembers: visible.filter((p) => p.isOnline),
    recentMembers: visible,
  });
});

const updateProfileSchema = z.object({
  pseudo: z
    .string()
    .regex(/^[a-z0-9_]{3,24}$/, 'Le pseudo doit contenir 3 à 24 caractères (a-z, 0-9, _).')
    .optional(),
  displayName: z.string().min(2).max(50).optional(),
  bio: z.string().max(400).optional(),
  moodText: z.string().max(140).optional(),
  avatarUrl: z.string().max(500).optional(),
  coverUrl: z.string().max(500).optional(),
  privacyProfile: z.enum(['public', 'friends', 'private']).optional(),
  themeMode: z.enum(['dark', 'light']).optional(),
  accentColor: z.enum(['cyan', 'emerald', 'rose', 'amber', 'blue']).optional(),
});

apiRouter.patch('/me', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: parsed.error.issues[0]?.message || 'Données invalides.'});
    return;
  }

  const data = parsed.data;
  if (data.avatarUrl && !isSafeImageUrl(data.avatarUrl)) {
    res.status(400).json({error: 'URL d’avatar non autorisée.'});
    return;
  }
  if (data.coverUrl && !isSafeImageUrl(data.coverUrl)) {
    res.status(400).json({error: 'URL de couverture non autorisée.'});
    return;
  }

  if (data.pseudo && data.pseudo !== req.profile!.pseudo) {
    const conflict = await db
      .select({id: profiles.id})
      .from(profiles)
      .where(and(eq(profiles.pseudo, data.pseudo), ne(profiles.id, req.profile!.id)))
      .limit(1);
    if (conflict[0]) {
      res.status(409).json({error: 'Ce pseudo est déjà utilisé.'});
      return;
    }
  }

  const [updated] = await db
    .update(profiles)
    .set({
      ...data,
      lastSeenAt: new Date(),
    })
    .where(eq(profiles.id, req.profile!.id))
    .returning();

  res.json({profile: sanitizeProfile(updated)});
});

apiRouter.delete('/me', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const me = req.profile!;
  await db
    .update(profiles)
    .set({
      status: 'deleted',
      isOnline: false,
      displayName: 'Compte supprimé',
      bio: '',
      avatarUrl: '',
      coverUrl: '',
    })
    .where(eq(profiles.id, me.id));

  await db.insert(adminLogs).values({
    adminId: me.id,
    action: 'account_self_delete',
    targetType: 'profile',
    targetId: me.id,
    details: `Suppression volontaire du compte @${me.pseudo}`,
  });

  res.json({ok: true});
});

// Search members & public profiles
apiRouter.get('/profiles', optionalAuth, async (req: AuthRequest, res) => {
  const q = String(req.query.q || '').trim();
  const meId = req.profile?.id ?? null;
  const blocked = meId ? await getBlockedPairIds(meId) : new Set<number>();

  const rows = await db
    .select({
      id: profiles.id,
      pseudo: profiles.pseudo,
      displayName: profiles.displayName,
      bio: profiles.bio,
      moodText: profiles.moodText,
      avatarUrl: profiles.avatarUrl,
      coverUrl: profiles.coverUrl,
      isOnline: profiles.isOnline,
      lastSeenAt: profiles.lastSeenAt,
      privacyProfile: profiles.privacyProfile,
      createdAt: profiles.createdAt,
      role: profiles.role,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.status, 'active'),
        q
          ? or(
              ilike(profiles.pseudo, `%${q}%`),
              ilike(profiles.displayName, `%${q}%`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(profiles.isOnline), desc(profiles.lastSeenAt))
    .limit(40);

  const visible = rows
    .filter((p) => !blocked.has(p.id))
    .map((p) => ({
      ...p,
      isOnline: computeIsOnline(p.isOnline, p.lastSeenAt),
    }));
  res.json({profiles: visible});
});

apiRouter.get('/profiles/:pseudo', optionalAuth, async (req: AuthRequest, res) => {
  const pseudo = String(req.params.pseudo || '').toLowerCase();
  const [target] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.pseudo, pseudo), eq(profiles.status, 'active')))
    .limit(1);

  if (!target) {
    res.status(404).json({error: 'Membre introuvable.'});
    return;
  }

  const meId = req.profile?.id ?? null;
  if (meId) {
    const blocked = await getBlockedPairIds(meId);
    if (blocked.has(target.id)) {
      res.status(403).json({error: 'Profil inaccessible.'});
      return;
    }
  }

  const friends = meId ? await getFriendIds(meId) : new Set<number>();
  const isOwner = meId === target.id;
  const isFriend = friends.has(target.id);
  const canViewDetails =
    isOwner ||
    target.privacyProfile === 'public' ||
    (target.privacyProfile === 'friends' && isFriend);

  const publicProfile = {
    id: target.id,
    pseudo: target.pseudo,
    displayName: target.displayName,
    bio: canViewDetails ? target.bio : '',
    moodText: canViewDetails ? target.moodText : '',
    avatarUrl: target.avatarUrl,
    coverUrl: target.coverUrl,
    isOnline: computeIsOnline(target.isOnline, target.lastSeenAt),
    lastSeenAt: target.lastSeenAt,
    privacyProfile: target.privacyProfile,
    createdAt: target.createdAt,
    role: target.role,
  };

  if (!canViewDetails) {
    res.json({
      profile: publicProfile,
      restricted: true,
      posts: [],
      albums: [],
      friendsCount: 0,
    });
    return;
  }

  const targetPosts = await db
    .select()
    .from(posts)
    .where(and(eq(posts.authorId, target.id), eq(posts.isDeleted, false)))
    .orderBy(desc(posts.createdAt))
    .limit(25);

  const visiblePosts = targetPosts.filter(
    (p) => p.visibility === 'public' || isOwner || isFriend,
  );

  const targetAlbums = await db
    .select()
    .from(albums)
    .where(eq(albums.ownerId, target.id))
    .orderBy(desc(albums.createdAt));

  const visibleAlbums = targetAlbums.filter(
    (a) =>
      isOwner ||
      a.visibility === 'public' ||
      (a.visibility === 'friends' && isFriend) ||
      (a.visibility === 'custom' &&
        meId !== null &&
        Array.isArray(a.allowedViewerIds) &&
        a.allowedViewerIds.includes(meId)),
  );

  const targetFriends = await getFriendIds(target.id);

  res.json({
    profile: publicProfile,
    restricted: false,
    posts: visiblePosts,
    albums: visibleAlbums,
    friendsCount: targetFriends.size,
  });
});

// Friendships & Blocking
apiRouter.get('/friends', requireAuth, async (req: AuthRequest, res) => {
  const meId = req.profile!.id;
  const rows = await db
    .select()
    .from(friendships)
    .where(
      or(
        eq(friendships.requesterId, meId),
        eq(friendships.addresseeId, meId),
      ),
    )
    .orderBy(desc(friendships.updatedAt));

  const relatedIds = Array.from(
    new Set(
      rows.flatMap((r) => [r.requesterId, r.addresseeId]).filter((id) => id !== meId),
    ),
  );

  const memberRows =
    relatedIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
            isOnline: profiles.isOnline,
            lastSeenAt: profiles.lastSeenAt,
          })
          .from(profiles)
          .where(inArray(profiles.id, relatedIds))
      : [];
  const byId = new Map(
    memberRows.map((m) => [
      m.id,
      {...m, isOnline: computeIsOnline(m.isOnline, m.lastSeenAt)},
    ]),
  );

  const blockedRows = await db
    .select()
    .from(blockedUsers)
    .where(eq(blockedUsers.blockerId, meId));

  const blockedIds = blockedRows.map((b) => b.blockedId);
  const blockedProfiles =
    blockedIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
          })
          .from(profiles)
          .where(inArray(profiles.id, blockedIds))
      : [];

  res.json({
    friends: rows
      .filter((r) => r.status === 'accepted')
      .map((r) => ({
        friendshipId: r.id,
        profile: byId.get(r.requesterId === meId ? r.addresseeId : r.requesterId),
      }))
      .filter((item) => Boolean(item.profile)),
    incomingRequests: rows
      .filter((r) => r.status === 'pending' && r.addresseeId === meId)
      .map((r) => ({
        friendshipId: r.id,
        profile: byId.get(r.requesterId),
        createdAt: r.createdAt,
      }))
      .filter((item) => Boolean(item.profile)),
    outgoingRequests: rows
      .filter((r) => r.status === 'pending' && r.requesterId === meId)
      .map((r) => ({
        friendshipId: r.id,
        profile: byId.get(r.addresseeId),
      }))
      .filter((item) => Boolean(item.profile)),
    blocked: blockedProfiles,
  });
});

apiRouter.post('/friends/request', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const targetId = Number(req.body?.targetId);
  const me = req.profile!;
  if (!targetId || targetId === me.id) {
    res.status(400).json({error: 'Destinataire invalide.'});
    return;
  }

  const blocked = await getBlockedPairIds(me.id);
  if (blocked.has(targetId)) {
    res.status(403).json({error: 'Action impossible avec ce membre.'});
    return;
  }

  const existing = await db
    .select()
    .from(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, targetId)),
        and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, me.id)),
      ),
    )
    .limit(1);

  if (existing[0]) {
    if (existing[0].status === 'accepted') {
      res.status(400).json({error: 'Vous êtes déjà amis.'});
      return;
    }
    if (existing[0].status === 'pending') {
      res.status(400).json({error: 'Une demande est déjà en attente.'});
      return;
    }
    const [updated] = await db
      .update(friendships)
      .set({
        requesterId: me.id,
        addresseeId: targetId,
        status: 'pending',
        updatedAt: new Date(),
      })
      .where(eq(friendships.id, existing[0].id))
      .returning();
    res.json({friendship: updated});
    return;
  }

  const [created] = await db
    .insert(friendships)
    .values({
      requesterId: me.id,
      addresseeId: targetId,
      status: 'pending',
    })
    .returning();

  await createNotification({
    recipientId: targetId,
    actorId: me.id,
    type: 'friend_request',
    title: 'Nouvelle demande d’amitié',
    body: `@${me.pseudo} souhaite rejoindre votre liste d’amis.`,
    linkPath: 'friends',
  });

  res.status(201).json({friendship: created});
});

apiRouter.post('/friends/:id/respond', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const action = req.body?.action;
  const me = req.profile!;

  if (action !== 'accept' && action !== 'reject') {
    res.status(400).json({error: 'Action invalide.'});
    return;
  }

  const [row] = await db
    .select()
    .from(friendships)
    .where(and(eq(friendships.id, id), eq(friendships.addresseeId, me.id)))
    .limit(1);

  if (!row) {
    res.status(404).json({error: 'Demande introuvable.'});
    return;
  }

  const [updated] = await db
    .update(friendships)
    .set({
      status: action === 'accept' ? 'accepted' : 'rejected',
      updatedAt: new Date(),
    })
    .where(eq(friendships.id, id))
    .returning();

  if (action === 'accept') {
    await createNotification({
      recipientId: row.requesterId,
      actorId: me.id,
      type: 'friend_accept',
      title: 'Demande acceptée',
      body: `@${me.pseudo} a accepté votre demande d’amitié.`,
      linkPath: 'friends',
    });
  }

  res.json({friendship: updated});
});

apiRouter.delete('/friends/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const meId = req.profile!.id;

  await db
    .delete(friendships)
    .where(
      and(
        eq(friendships.id, id),
        or(eq(friendships.requesterId, meId), eq(friendships.addresseeId, meId)),
      ),
    );

  res.json({ok: true});
});

apiRouter.post('/blocks', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const targetId = Number(req.body?.targetId);
  const reason = String(req.body?.reason || '').slice(0, 200);
  const meId = req.profile!.id;
  if (!targetId || targetId === meId) {
    res.status(400).json({error: 'Membre invalide.'});
    return;
  }

  const existing = await db
    .select()
    .from(blockedUsers)
    .where(
      and(eq(blockedUsers.blockerId, meId), eq(blockedUsers.blockedId, targetId)),
    )
    .limit(1);

  if (!existing[0]) {
    await db.insert(blockedUsers).values({
      blockerId: meId,
      blockedId: targetId,
      reason,
    });
  }

  await db
    .delete(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, meId), eq(friendships.addresseeId, targetId)),
        and(eq(friendships.requesterId, targetId), eq(friendships.addresseeId, meId)),
      ),
    );

  res.json({ok: true});
});

apiRouter.delete('/blocks/:targetId', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const targetId = Number(req.params.targetId);
  const meId = req.profile!.id;

  await db
    .delete(blockedUsers)
    .where(
      and(eq(blockedUsers.blockerId, meId), eq(blockedUsers.blockedId, targetId)),
    );

  res.json({ok: true});
});

// Feed & Posts
apiRouter.get('/posts', optionalAuth, async (req: AuthRequest, res) => {
  const meId = req.profile?.id ?? null;
  const blocked = meId ? await getBlockedPairIds(meId) : new Set<number>();
  const friends = meId ? await getFriendIds(meId) : new Set<number>();

  const rows = await db
    .select()
    .from(posts)
    .where(eq(posts.isDeleted, false))
    .orderBy(desc(posts.createdAt))
    .limit(50);

  const visiblePosts = rows.filter((p) => {
    if (blocked.has(p.authorId)) return false;
    if (p.visibility === 'public') return true;
    if (!meId) return false;
    return p.authorId === meId || friends.has(p.authorId);
  });

  const postIds = visiblePosts.map((p) => p.id);
  const authorIds = Array.from(new Set(visiblePosts.map((p) => p.authorId)));

  const postComments =
    postIds.length > 0
      ? await db
          .select()
          .from(comments)
          .where(inArray(comments.postId, postIds))
          .orderBy(comments.createdAt)
      : [];

  const commentAuthorIds = postComments.map((c) => c.authorId);
  const allAuthorIds = Array.from(new Set([...authorIds, ...commentAuthorIds]));

  const authorRows =
    allAuthorIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
            isOnline: profiles.isOnline,
            lastSeenAt: profiles.lastSeenAt,
          })
          .from(profiles)
          .where(inArray(profiles.id, allAuthorIds))
      : [];
  const authorMap = new Map(
    authorRows.map((a) => [
      a.id,
      {...a, isOnline: computeIsOnline(a.isOnline, a.lastSeenAt)},
    ]),
  );

  const postReactions =
    postIds.length > 0
      ? await db
          .select()
          .from(reactions)
          .where(
            and(
              eq(reactions.targetType, 'post'),
              inArray(reactions.targetId, postIds),
            ),
          )
      : [];

  const enriched = visiblePosts.map((p) => ({
    ...p,
    author: authorMap.get(p.authorId) || null,
    comments: postComments
      .filter((c) => c.postId === p.id && !blocked.has(c.authorId))
      .map((c) => ({
        ...c,
        author: authorMap.get(c.authorId) || null,
      })),
    reactions: postReactions.filter((r) => r.targetId === p.id),
  }));

  res.json({posts: enriched});
});

const postSchema = z.object({
  content: z.string().min(1).max(2000),
  imageUrl: z.string().max(500).optional(),
  visibility: z.enum(['public', 'friends']).default('public'),
  pollOptions: z.array(z.string().trim().min(1).max(80)).min(2).max(4).optional(),
});

apiRouter.post('/posts', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const parsed = postSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Contenu de publication invalide.'});
    return;
  }
  if (parsed.data.imageUrl && !isSafeImageUrl(parsed.data.imageUrl)) {
    res.status(400).json({error: 'URL d’image non autorisée.'});
    return;
  }

  const [created] = await db
    .insert(posts)
    .values({
      authorId: req.profile!.id,
      content: parsed.data.content.trim(),
      imageUrl: parsed.data.imageUrl || '',
      visibility: parsed.data.visibility,
      pollOptions: parsed.data.pollOptions || [],
      pollVotes: {},
    })
    .returning();

  res.status(201).json({
    post: {
      ...created,
      author: {
        id: req.profile!.id,
        pseudo: req.profile!.pseudo,
        displayName: req.profile!.displayName,
        avatarUrl: req.profile!.avatarUrl,
        isOnline: req.profile!.isOnline,
      },
      comments: [],
      reactions: [],
    },
  });
});

apiRouter.post('/posts/:id/vote', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const postId = Number(req.params.id);
  const optionIndex = Number(req.body?.optionIndex);
  const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
  if (!post || post.isDeleted || !Array.isArray(post.pollOptions) || post.pollOptions.length === 0) {
    res.status(404).json({error: 'Sondage introuvable.'});
    return;
  }
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= post.pollOptions.length) {
    res.status(400).json({error: 'Option de vote invalide.'});
    return;
  }

  const nextVotes: Record<string, number> = {...(post.pollVotes || {})};
  nextVotes[String(req.profile!.id)] = optionIndex;

  const [updated] = await db
    .update(posts)
    .set({pollVotes: nextVotes})
    .where(eq(posts.id, postId))
    .returning();

  res.json({post: updated});
});

const editPostSchema = z.object({
  content: z.string().trim().min(1).max(2000),
  visibility: z.enum(['public', 'friends']).optional(),
});

apiRouter.patch('/posts/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const me = req.profile!;
  const parsed = editPostSchema.safeParse(req.body);
  if (!Number.isInteger(id) || id <= 0 || !parsed.success) {
    res.status(400).json({error: 'Contenu de publication invalide.'});
    return;
  }

  const [post] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!post || post.isDeleted) {
    res.status(404).json({error: 'Publication introuvable.'});
    return;
  }
  if (post.authorId !== me.id) {
    res.status(403).json({error: 'Vous ne pouvez modifier que vos propres publications.'});
    return;
  }

  const [updated] = await db
    .update(posts)
    .set({
      content: parsed.data.content,
      visibility: parsed.data.visibility ?? post.visibility,
    })
    .where(eq(posts.id, id))
    .returning();

  res.json({post: updated});
});

apiRouter.delete('/posts/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const me = req.profile!;
  const [post] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!post) {
    res.status(404).json({error: 'Publication introuvable.'});
    return;
  }
  if (post.authorId !== me.id && !isModeratorRequest(req)) {
    res.status(403).json({error: 'Suppression non autorisée.'});
    return;
  }
  await db.update(posts).set({isDeleted: true}).where(eq(posts.id, id));
  res.json({ok: true});
});

// Comments & Reactions
apiRouter.post('/comments', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const postId = req.body?.postId ? Number(req.body.postId) : null;
  const questionId = req.body?.questionId ? Number(req.body.questionId) : null;
  const content = String(req.body?.content || '').trim();

  if ((!postId && !questionId) || content.length === 0 || content.length > 1000) {
    res.status(400).json({error: 'Commentaire invalide.'});
    return;
  }

  const me = req.profile!;
  const [created] = await db
    .insert(comments)
    .values({
      postId,
      questionId,
      authorId: me.id,
      content,
    })
    .returning();

  if (postId) {
    const [post] = await db.select().from(posts).where(eq(posts.id, postId)).limit(1);
    if (post) {
      await createNotification({
        recipientId: post.authorId,
        actorId: me.id,
        type: 'comment',
        title: 'Nouveau commentaire',
        body: `@${me.pseudo} a commenté votre publication.`,
        linkPath: 'feed',
      });
    }
  } else if (questionId) {
    const [question] = await db
      .select()
      .from(questions)
      .where(eq(questions.id, questionId))
      .limit(1);
    if (question) {
      await createNotification({
        recipientId: question.authorId,
        actorId: me.id,
        type: 'comment',
        title: 'Nouvelle réponse à votre discussion',
        body: `@${me.pseudo} a répondu : "${question.title}"`,
        linkPath: 'discussions',
      });
    }
  }

  res.status(201).json({
    comment: {
      ...created,
      author: {
        id: me.id,
        pseudo: me.pseudo,
        displayName: me.displayName,
        avatarUrl: me.avatarUrl,
      },
    },
  });
});

apiRouter.post('/reactions/toggle', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    targetType: z.enum(['post', 'comment', 'question', 'photo']),
    targetId: z.number().int().positive(),
    emoji: z.enum(['like', 'fire', 'heart', 'idea']).default('like'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Réaction invalide.'});
    return;
  }

  const me = req.profile!;
  const existing = await db
    .select()
    .from(reactions)
    .where(
      and(
        eq(reactions.targetType, parsed.data.targetType),
        eq(reactions.targetId, parsed.data.targetId),
        eq(reactions.profileId, me.id),
        eq(reactions.emoji, parsed.data.emoji),
      ),
    )
    .limit(1);

  if (existing[0]) {
    await db.delete(reactions).where(eq(reactions.id, existing[0].id));
    res.json({active: false});
    return;
  }

  const [created] = await db
    .insert(reactions)
    .values({
      ...parsed.data,
      profileId: me.id,
    })
    .returning();

  if (parsed.data.targetType === 'post') {
    const [post] = await db
      .select()
      .from(posts)
      .where(eq(posts.id, parsed.data.targetId))
      .limit(1);
    if (post) {
      await createNotification({
        recipientId: post.authorId,
        actorId: me.id,
        type: 'reaction',
        title: 'Nouvelle réaction',
        body: `@${me.pseudo} a réagi à votre publication.`,
        linkPath: 'feed',
      });
    }
  }

  res.status(201).json({active: true, reaction: created});
});

// Discussions & Questions
apiRouter.get('/questions', optionalAuth, async (req: AuthRequest, res) => {
  const meId = req.profile?.id ?? null;
  const blocked = meId ? await getBlockedPairIds(meId) : new Set<number>();

  const rows = await db
    .select()
    .from(questions)
    .orderBy(desc(questions.createdAt))
    .limit(50);

  const visible = rows.filter((q) => !blocked.has(q.authorId));
  const qIds = visible.map((q) => q.id);

  const qComments =
    qIds.length > 0
      ? await db
          .select()
          .from(comments)
          .where(inArray(comments.questionId, qIds))
          .orderBy(comments.createdAt)
      : [];

  const qReactions =
    qIds.length > 0
      ? await db
          .select()
          .from(reactions)
          .where(
            and(
              eq(reactions.targetType, 'question'),
              inArray(reactions.targetId, qIds),
            ),
          )
      : [];

  const authorIds = Array.from(
    new Set([...visible.map((q) => q.authorId), ...qComments.map((c) => c.authorId)]),
  );
  const authorRows =
    authorIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
            isOnline: profiles.isOnline,
            lastSeenAt: profiles.lastSeenAt,
          })
          .from(profiles)
          .where(inArray(profiles.id, authorIds))
      : [];
  const authorMap = new Map(
    authorRows.map((a) => [
      a.id,
      {...a, isOnline: computeIsOnline(a.isOnline, a.lastSeenAt)},
    ]),
  );

  res.json({
    questions: visible.map((q) => ({
      ...q,
      author: authorMap.get(q.authorId) || null,
      comments: qComments
        .filter((c) => c.questionId === q.id && !blocked.has(c.authorId))
        .map((c) => ({...c, author: authorMap.get(c.authorId) || null})),
      reactions: qReactions.filter((r) => r.targetId === q.id),
    })),
  });
});

apiRouter.post('/questions', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(4).max(160),
    body: z.string().max(2000).default(''),
    category: z.string().min(2).max(40).default('Général'),
    imageUrl: z.string().max(500).optional(),
    isIcebreaker: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Discussion invalide.'});
    return;
  }
  if (parsed.data.imageUrl && !isSafeImageUrl(parsed.data.imageUrl)) {
    res.status(400).json({error: 'URL d’image invalide.'});
    return;
  }

  const [created] = await db
    .insert(questions)
    .values({
      authorId: req.profile!.id,
      title: parsed.data.title.trim(),
      body: parsed.data.body.trim(),
      category: parsed.data.category,
      imageUrl: parsed.data.imageUrl || '',
      isIcebreaker: parsed.data.isIcebreaker,
    })
    .returning();

  res.status(201).json({question: created});
});

// Albums & Photos
apiRouter.get('/albums', optionalAuth, async (req: AuthRequest, res) => {
  const meId = req.profile?.id ?? null;
  const blocked = meId ? await getBlockedPairIds(meId) : new Set<number>();
  const friends = meId ? await getFriendIds(meId) : new Set<number>();

  const allAlbums = await db.select().from(albums).orderBy(desc(albums.createdAt));
  const visibleAlbums = allAlbums.filter((a) => {
    if (blocked.has(a.ownerId)) return false;
    if (meId === a.ownerId) return true;
    if (a.visibility === 'public') return true;
    if (a.visibility === 'friends' && friends.has(a.ownerId)) return true;
    if (
      a.visibility === 'custom' &&
      meId !== null &&
      Array.isArray(a.allowedViewerIds) &&
      a.allowedViewerIds.includes(meId)
    ) {
      return true;
    }
    return false;
  });

  const allPhotos = await db.select().from(photos).orderBy(desc(photos.createdAt));
  const visiblePhotos = allPhotos.filter((ph) => {
    if (blocked.has(ph.ownerId)) return false;
    if (meId === ph.ownerId) return true;
    if (ph.visibility === 'public') return true;
    if (ph.visibility === 'friends' && friends.has(ph.ownerId)) return true;
    return false;
  });

  const ownerIds = Array.from(
    new Set([...visibleAlbums.map((a) => a.ownerId), ...visiblePhotos.map((p) => p.ownerId)]),
  );
  const ownerRows =
    ownerIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
            isOnline: profiles.isOnline,
            lastSeenAt: profiles.lastSeenAt,
          })
          .from(profiles)
          .where(inArray(profiles.id, ownerIds))
      : [];
  const ownerMap = new Map(
    ownerRows.map((o) => [
      o.id,
      {...o, isOnline: computeIsOnline(o.isOnline, o.lastSeenAt)},
    ]),
  );

  res.json({
    albums: visibleAlbums.map((a) => ({...a, owner: ownerMap.get(a.ownerId) || null})),
    photos: visiblePhotos.map((p) => ({...p, owner: ownerMap.get(p.ownerId) || null})),
  });
});

apiRouter.post('/albums', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(2).max(100),
    description: z.string().max(400).default(''),
    visibility: z.enum(['public', 'friends', 'custom', 'private']).default('public'),
    allowedViewerIds: z.array(z.number().int().positive()).default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Paramètres d’album invalides.'});
    return;
  }

  const [created] = await db
    .insert(albums)
    .values({
      ownerId: req.profile!.id,
      ...parsed.data,
    })
    .returning();

  res.status(201).json({album: created});
});

apiRouter.patch('/albums/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const [album] = await db.select().from(albums).where(eq(albums.id, id)).limit(1);
  if (!album || album.ownerId !== req.profile!.id) {
    res.status(403).json({error: 'Modification non autorisée.'});
    return;
  }

  const schema = z.object({
    title: z.string().min(2).max(100).optional(),
    description: z.string().max(400).optional(),
    visibility: z.enum(['public', 'friends', 'custom', 'private']).optional(),
    allowedViewerIds: z.array(z.number().int().positive()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Données invalides.'});
    return;
  }

  const [updated] = await db
    .update(albums)
    .set(parsed.data)
    .where(eq(albums.id, id))
    .returning();

  res.json({album: updated});
});

apiRouter.post('/photos', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    albumId: z.number().int().positive().nullable().optional(),
    url: z.string().min(5).max(500),
    caption: z.string().max(300).default(''),
    mimeType: z.string().default('image/jpeg'),
    sizeBytes: z.number().int().nonnegative().default(0),
    visibility: z.enum(['public', 'friends', 'private']).default('public'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !isSafeImageUrl(parsed.data.url)) {
    res.status(400).json({error: 'Photo invalide.'});
    return;
  }

  if (parsed.data.albumId) {
    const [album] = await db
      .select()
      .from(albums)
      .where(eq(albums.id, parsed.data.albumId))
      .limit(1);
    if (!album || album.ownerId !== req.profile!.id) {
      res.status(403).json({error: 'Album introuvable ou non autorisé.'});
      return;
    }
  }

  const [created] = await db
    .insert(photos)
    .values({
      ownerId: req.profile!.id,
      albumId: parsed.data.albumId ?? null,
      url: parsed.data.url,
      caption: parsed.data.caption,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.sizeBytes,
      visibility: parsed.data.visibility,
    })
    .returning();

  res.status(201).json({photo: created});
});

apiRouter.delete('/photos/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const me = req.profile!;
  const [photo] = await db.select().from(photos).where(eq(photos.id, id)).limit(1);
  if (!photo) {
    res.status(404).json({error: 'Photo introuvable.'});
    return;
  }
  if (photo.ownerId !== me.id && !isModeratorRequest(req)) {
    res.status(403).json({error: 'Suppression non autorisée.'});
    return;
  }
  await db.delete(photos).where(eq(photos.id, id));
  res.json({ok: true});
});

// Private Messaging (Strict Membership Confidentiality)
apiRouter.get('/conversations', requireAuth, async (req: AuthRequest, res) => {
  const meId = req.profile!.id;
  const memberships = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.profileId, meId));

  if (memberships.length === 0) {
    res.json({conversations: []});
    return;
  }

  const convIds = memberships.map((m) => m.conversationId);
  const convRows = await db
    .select()
    .from(conversations)
    .where(inArray(conversations.id, convIds))
    .orderBy(desc(conversations.lastMessageAt));

  const allMembers = await db
    .select()
    .from(conversationMembers)
    .where(inArray(conversationMembers.conversationId, convIds));

  const memberProfileIds = Array.from(new Set(allMembers.map((m) => m.profileId)));
  const memberProfiles = await db
    .select({
      id: profiles.id,
      pseudo: profiles.pseudo,
      displayName: profiles.displayName,
      avatarUrl: profiles.avatarUrl,
      isOnline: profiles.isOnline,
      lastSeenAt: profiles.lastSeenAt,
    })
    .from(profiles)
    .where(inArray(profiles.id, memberProfileIds));
  const profileMap = new Map(
    memberProfiles.map((p) => [
      p.id,
      {...p, isOnline: computeIsOnline(p.isOnline, p.lastSeenAt)},
    ]),
  );

  const latestMessages = await db
    .select()
    .from(messages)
    .where(inArray(messages.conversationId, convIds))
    .orderBy(desc(messages.createdAt));

  const result = convRows.map((c) => {
    const myMembership = memberships.find((m) => m.conversationId === c.id);
    const convMembers = allMembers
      .filter((m) => m.conversationId === c.id)
      .map((m) => ({
        ...m,
        profile: profileMap.get(m.profileId) || null,
      }));
    const convMsgs = latestMessages.filter((msg) => msg.conversationId === c.id);
    const lastMessage = convMsgs[0] || null;
    const unreadCount = myMembership
      ? convMsgs.filter(
          (msg) =>
            msg.senderId !== meId &&
            new Date(msg.createdAt) > new Date(myMembership.lastReadAt),
        ).length
      : 0;

    return {
      ...c,
      members: convMembers,
      lastMessage,
      unreadCount,
    };
  });

  res.json({conversations: result});
});

apiRouter.post('/conversations', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const me = req.profile!;
  const targetProfileId = Number(req.body?.targetProfileId);
  if (!targetProfileId || targetProfileId === me.id) {
    res.status(400).json({error: 'Destinataire invalide.'});
    return;
  }

  const blocked = await getBlockedPairIds(me.id);
  if (blocked.has(targetProfileId)) {
    res.status(403).json({error: 'Conversation impossible (utilisateur bloqué).'});
    return;
  }

  // Chercher conversation 1-à-1 existante
  const myConvs = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.profileId, me.id));

  if (myConvs.length > 0) {
    const myConvIds = myConvs.map((c) => c.conversationId);
    const targetMemberships = await db
      .select()
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.profileId, targetProfileId),
          inArray(conversationMembers.conversationId, myConvIds),
        ),
      );
    for (const tm of targetMemberships) {
      const [conv] = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, tm.conversationId), eq(conversations.isGroup, false)))
        .limit(1);
      if (conv) {
        res.json({conversation: conv});
        return;
      }
    }
  }

  const [created] = await db
    .insert(conversations)
    .values({
      title: '',
      isGroup: false,
      createdBy: me.id,
    })
    .returning();

  await db.insert(conversationMembers).values([
    {conversationId: created.id, profileId: me.id},
    {conversationId: created.id, profileId: targetProfileId},
  ]);

  res.status(201).json({conversation: created});
});

const groupConvSchema = z.object({
  title: z.string().trim().min(2).max(80),
  memberIds: z.array(z.number().int().positive()).min(1).max(20),
});

apiRouter.post('/conversations/group', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const me = req.profile!;
  const parsed = groupConvSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Nom de groupe ou liste de membres invalide.'});
    return;
  }

  const uniqueOtherIds = Array.from(
    new Set(parsed.data.memberIds.filter((id) => id !== me.id)),
  );
  if (uniqueOtherIds.length === 0) {
    res.status(400).json({error: 'Sélectionnez au moins un autre membre.'});
    return;
  }

  const blocked = await getBlockedPairIds(me.id);
  if (uniqueOtherIds.some((id) => blocked.has(id))) {
    res.status(403).json({error: 'Un des membres sélectionnés est bloqué.'});
    return;
  }

  const validTargets = await db
    .select({id: profiles.id})
    .from(profiles)
    .where(and(inArray(profiles.id, uniqueOtherIds), eq(profiles.status, 'active')));

  const validIds = validTargets.map((p) => p.id);
  if (validIds.length === 0) {
    res.status(400).json({error: 'Aucun membre actif sélectionné.'});
    return;
  }

  const [created] = await db
    .insert(conversations)
    .values({
      title: parsed.data.title,
      isGroup: true,
      createdBy: me.id,
    })
    .returning();

  const allMemberIds = [me.id, ...validIds];
  await db.insert(conversationMembers).values(
    allMemberIds.map((profileId) => ({
      conversationId: created.id,
      profileId,
    })),
  );

  emitToProfiles(allMemberIds, 'conversation:new', created);

  for (const recipientId of validIds) {
    await createNotification({
      recipientId,
      actorId: me.id,
      type: 'message',
      title: `Nouveau groupe : ${created.title}`,
      body: `@${me.pseudo} vous a ajouté au salon de discussion.`,
      linkPath: 'messages',
    });
  }

  res.status(201).json({conversation: created});
});

apiRouter.get('/conversations/:id/pin', requireAuth, async (req: AuthRequest, res) => {
  const convId = Number(req.params.id);
  const meId = req.profile!.id;
  const [membership] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, convId),
        eq(conversationMembers.profileId, meId),
      ),
    )
    .limit(1);

  if (!membership) {
    res.status(403).json({error: 'Accès refusé à cette conversation.'});
    return;
  }

  const key = `conv_pin_${convId}`;
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .limit(1);

  if (!row) {
    res.json({pinnedMessage: null});
    return;
  }

  try {
    res.json({pinnedMessage: JSON.parse(row.value)});
  } catch {
    res.json({pinnedMessage: null});
  }
});

apiRouter.post('/conversations/:id/pin', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const convId = Number(req.params.id);
  const me = req.profile!;
  const [membership] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, convId),
        eq(conversationMembers.profileId, me.id),
      ),
    )
    .limit(1);

  if (!membership) {
    res.status(403).json({error: 'Accès refusé à cette conversation.'});
    return;
  }

  const schema = z.object({
    messageId: z.number().int().positive().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Identifiant de message invalide.'});
    return;
  }

  const key = `conv_pin_${convId}`;
  const allMembers = await db
    .select({profileId: conversationMembers.profileId})
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, convId));
  const recipientIds = allMembers.map((m) => m.profileId);

  if (parsed.data.messageId === null) {
    await db.delete(appSettings).where(eq(appSettings.key, key));
    emitToProfiles(recipientIds, 'conversation:pinned', {
      conversationId: convId,
      pinnedMessage: null,
    });
    res.json({pinnedMessage: null});
    return;
  }

  const [msg] = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.id, parsed.data.messageId),
        eq(messages.conversationId, convId),
        eq(messages.isDeleted, false),
      ),
    )
    .limit(1);

  if (!msg) {
    res.status(404).json({error: 'Message à épingler introuvable.'});
    return;
  }

  const payload = {
    id: msg.id,
    senderId: msg.senderId,
    content: msg.content,
    imageUrl: msg.imageUrl,
    pinnedBy: me.pseudo,
    pinnedAt: new Date().toISOString(),
  };

  await db
    .insert(appSettings)
    .values({key, value: JSON.stringify(payload), updatedAt: new Date()})
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {value: JSON.stringify(payload), updatedAt: new Date()},
    });

  emitToProfiles(recipientIds, 'conversation:pinned', {
    conversationId: convId,
    pinnedMessage: payload,
  });

  res.json({pinnedMessage: payload});
});

apiRouter.get('/conversations/:id/messages', requireAuth, async (req: AuthRequest, res) => {
  const convId = Number(req.params.id);
  const meId = req.profile!.id;

  const [membership] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, convId),
        eq(conversationMembers.profileId, meId),
      ),
    )
    .limit(1);

  if (!membership) {
    res.status(403).json({error: 'Accès refusé : vous ne faites pas partie de cette conversation.'});
    return;
  }

  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, convId))
    .orderBy(messages.createdAt)
    .limit(200);

  const allMembers = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, convId));

  const memberIds = Array.from(new Set(allMembers.map((m) => m.profileId)));
  const memberProfileRows =
    memberIds.length > 0
      ? await db
          .select({
            id: profiles.id,
            pseudo: profiles.pseudo,
            displayName: profiles.displayName,
            avatarUrl: profiles.avatarUrl,
            isOnline: profiles.isOnline,
            lastSeenAt: profiles.lastSeenAt,
          })
          .from(profiles)
          .where(inArray(profiles.id, memberIds))
      : [];
  const memberProfileMap = new Map(
    memberProfileRows.map((p) => [
      p.id,
      {...p, isOnline: computeIsOnline(p.isOnline, p.lastSeenAt)},
    ]),
  );

  // Mettre à jour l'indicateur de lecture
  const now = new Date();
  await db
    .update(conversationMembers)
    .set({lastReadAt: now})
    .where(eq(conversationMembers.id, membership.id));

  emitToProfiles(
    allMembers.map((m) => m.profileId),
    'message:read',
    {conversationId: convId, profileId: meId, readAt: now.toISOString()},
  );

  res.json({
    messages: rows,
    members: allMembers.map((m) => ({
      ...m,
      profile: memberProfileMap.get(m.profileId) || null,
    })),
  });
});

apiRouter.post('/conversations/:id/messages', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const convId = Number(req.params.id);
  const me = req.profile!;

  const [membership] = await db
    .select()
    .from(conversationMembers)
    .where(
      and(
        eq(conversationMembers.conversationId, convId),
        eq(conversationMembers.profileId, me.id),
      ),
    )
    .limit(1);

  if (!membership) {
    res.status(403).json({error: 'Accès refusé à cette conversation.'});
    return;
  }

  const allMembers = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, convId));

  const blocked = await getBlockedPairIds(me.id);
  const hasBlockedOther = allMembers.some(
    (m) => m.profileId !== me.id && blocked.has(m.profileId),
  );
  if (hasBlockedOther) {
    res.status(403).json({error: 'Envoi impossible : un membre de la conversation est bloqué.'});
    return;
  }

  const schema = z.object({
    content: z.string().max(2000).default(''),
    imageUrl: z.string().max(500).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (
    !parsed.success ||
    (!parsed.data.content.trim() && !parsed.data.imageUrl.trim()) ||
    !isSafeImageUrl(parsed.data.imageUrl)
  ) {
    res.status(400).json({error: 'Message vide ou invalide.'});
    return;
  }

  const [created] = await db
    .insert(messages)
    .values({
      conversationId: convId,
      senderId: me.id,
      content: parsed.data.content.trim(),
      imageUrl: parsed.data.imageUrl.trim(),
    })
    .returning();

  await db
    .update(conversations)
    .set({lastMessageAt: new Date()})
    .where(eq(conversations.id, convId));

  await db
    .update(conversationMembers)
    .set({lastReadAt: new Date()})
    .where(eq(conversationMembers.id, membership.id));

  const recipientIds = allMembers.map((m) => m.profileId);
  emitToProfiles(recipientIds, 'message:new', created);

  for (const m of allMembers) {
    if (m.profileId !== me.id) {
      await createNotification({
        recipientId: m.profileId,
        actorId: me.id,
        type: 'message',
        title: `Message de @${me.pseudo}`,
        body: created.content
          ? created.content.slice(0, 90)
          : /\.(webm|ogg|m4a|mp3)$/i.test(created.imageUrl)
            ? 'Note vocale envoyée'
            : 'Photo envoyée',
        linkPath: 'messages',
      });
    }
  }

  res.status(201).json({message: created});
});

apiRouter.delete('/messages/:id', requireAuth, mutationLimiter, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  const me = req.profile!;
  const [msg] = await db.select().from(messages).where(eq(messages.id, id)).limit(1);
  if (!msg) {
    res.status(404).json({error: 'Message introuvable.'});
    return;
  }

  // Règle de suppression : auteur du message ou modérateur/admin
  if (msg.senderId !== me.id && !isModeratorRequest(req)) {
    res.status(403).json({error: 'Vous ne pouvez supprimer que vos propres messages.'});
    return;
  }

  const [updated] = await db
    .update(messages)
    .set({isDeleted: true, content: '', imageUrl: '', deletedBy: me.id})
    .where(eq(messages.id, id))
    .returning();

  const members = await db
    .select()
    .from(conversationMembers)
    .where(eq(conversationMembers.conversationId, msg.conversationId));

  emitToProfiles(
    members.map((m) => m.profileId),
    'message:deleted',
    {id: msg.id, conversationId: msg.conversationId},
  );

  res.json({message: updated});
});

// Notifications
apiRouter.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.recipientId, req.profile!.id))
    .orderBy(desc(notifications.createdAt))
    .limit(60);

  res.json({notifications: rows});
});

apiRouter.post('/notifications/read', requireAuth, async (req: AuthRequest, res) => {
  const id = req.body?.id ? Number(req.body.id) : null;
  const meId = req.profile!.id;

  if (id) {
    await db
      .update(notifications)
      .set({isRead: true})
      .where(and(eq(notifications.id, id), eq(notifications.recipientId, meId)));
  } else {
    await db
      .update(notifications)
      .set({isRead: true})
      .where(eq(notifications.recipientId, meId));
  }

  res.json({ok: true});
});

// Reports & Lia Moderation
apiRouter.post('/reports', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const schema = z.object({
    targetType: z.enum(['post', 'photo', 'message', 'profile', 'question']),
    targetId: z.number().int().positive(),
    reason: z.string().min(3).max(120),
    details: z.string().max(1000).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Signalement invalide.'});
    return;
  }

  const [created] = await db
    .insert(reports)
    .values({
      reporterId: req.profile!.id,
      ...parsed.data,
    })
    .returning();

  res.status(201).json({report: created});
});

// Admin & Moderator routes (strictly enforced server-side)
apiRouter.get('/admin/overview', requireAuth, requireModerator, async (_req, res) => {
  const [usersCount] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(profiles);
  const [postsCount] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(posts);
  const [photosCount] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(photos);
  const [pendingReports] = await db
    .select({count: sql<number>`count(*)::int`})
    .from(reports)
    .where(eq(reports.status, 'pending'));

  const allProfiles = await db
    .select({
      id: profiles.id,
      pseudo: profiles.pseudo,
      displayName: profiles.displayName,
      email: profiles.email,
      role: profiles.role,
      status: profiles.status,
      isOnline: profiles.isOnline,
      lastSeenAt: profiles.lastSeenAt,
      createdAt: profiles.createdAt,
    })
    .from(profiles)
    .orderBy(desc(profiles.createdAt))
    .limit(100);

  const reportRows = await db
    .select()
    .from(reports)
    .orderBy(desc(reports.createdAt))
    .limit(50);

  const modRows = await db
    .select()
    .from(moderationResults)
    .orderBy(desc(moderationResults.analyzedAt))
    .limit(100);

  const logs = await db
    .select()
    .from(adminLogs)
    .orderBy(desc(adminLogs.createdAt))
    .limit(50);

  res.json({
    stats: {
      users: usersCount?.count ?? 0,
      posts: postsCount?.count ?? 0,
      photos: photosCount?.count ?? 0,
      pendingReports: pendingReports?.count ?? 0,
    },
    users: allProfiles.map((u) => ({
      ...u,
      isOnline: computeIsOnline(u.isOnline, u.lastSeenAt),
    })),
    reports: reportRows,
    moderationResults: modRows,
    logs,
  });
});

apiRouter.post('/lia/analyze/:reportId', requireAuth, requireModerator, strictLimiter, async (req: AuthRequest, res) => {
  const reportId = Number(req.params.reportId);
  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, reportId))
    .limit(1);

  if (!report) {
    res.status(404).json({error: 'Signalement introuvable.'});
    return;
  }

  let textContent = '';
  let imageUrl = '';

  if (report.targetType === 'post') {
    const [p] = await db.select().from(posts).where(eq(posts.id, report.targetId)).limit(1);
    textContent = p?.content || '';
    imageUrl = p?.imageUrl || '';
  } else if (report.targetType === 'photo') {
    const [ph] = await db.select().from(photos).where(eq(photos.id, report.targetId)).limit(1);
    textContent = ph?.caption || '';
    imageUrl = ph?.url || '';
  } else if (report.targetType === 'message') {
    const [m] = await db.select().from(messages).where(eq(messages.id, report.targetId)).limit(1);
    textContent = m?.content || '';
    imageUrl = m?.imageUrl || '';
  } else if (report.targetType === 'question') {
    const [q] = await db.select().from(questions).where(eq(questions.id, report.targetId)).limit(1);
    textContent = q ? `${q.title}\n${q.body}` : '';
    imageUrl = q?.imageUrl || '';
  } else if (report.targetType === 'profile') {
    const [pr] = await db.select().from(profiles).where(eq(profiles.id, report.targetId)).limit(1);
    textContent = pr ? `@${pr.pseudo} — ${pr.bio}` : '';
    imageUrl = pr?.avatarUrl || '';
  }

  const analysis = await analyzeWithLia({
    targetType: report.targetType,
    reason: report.reason,
    details: report.details,
    textContent,
    imageUrl,
  });

  const [saved] = await db
    .insert(moderationResults)
    .values({
      reportId: report.id,
      analyzedBy: 'Lia',
      visualDescription: analysis.visualDescription,
      visibleElements: analysis.visibleElements,
      elementsToVerify: analysis.elementsToVerify,
      confidenceNote: analysis.confidenceNote,
      analysisStatus: analysis.analysisStatus,
      recommendedAction: analysis.recommendedAction,
      humanDecision: 'pending',
    })
    .returning();

  await db
    .update(reports)
    .set({status: 'reviewing'})
    .where(eq(reports.id, report.id));

  await db.insert(adminLogs).values({
    adminId: req.profile!.id,
    action: 'lia_analysis_requested',
    targetType: 'report',
    targetId: report.id,
    details: `Analyse Lia (${analysis.analysisStatus}) enregistrée pour le signalement #${report.id}`,
  });

  res.status(201).json({result: saved});
});

apiRouter.post('/admin/moderation/:resultId/decide', requireAuth, requireModerator, async (req: AuthRequest, res) => {
  const resultId = Number(req.params.resultId);
  const schema = z.object({
    decision: z.enum(['approved_keep', 'removed', 'warned', 'suspended']),
    note: z.string().max(600).default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Décision invalide.'});
    return;
  }

  const [modResult] = await db
    .select()
    .from(moderationResults)
    .where(eq(moderationResults.id, resultId))
    .limit(1);
  if (!modResult) {
    res.status(404).json({error: 'Analyse introuvable.'});
    return;
  }

  const [report] = await db
    .select()
    .from(reports)
    .where(eq(reports.id, modResult.reportId))
    .limit(1);

  const [updated] = await db
    .update(moderationResults)
    .set({
      humanDecision: parsed.data.decision,
      moderatorId: req.profile!.id,
      moderatorNote: parsed.data.note,
      decidedAt: new Date(),
    })
    .where(eq(moderationResults.id, resultId))
    .returning();

  if (report) {
    await db
      .update(reports)
      .set({status: 'resolved'})
      .where(eq(reports.id, report.id));

    if (parsed.data.decision === 'removed') {
      if (report.targetType === 'post') {
        await db.update(posts).set({isDeleted: true}).where(eq(posts.id, report.targetId));
      } else if (report.targetType === 'photo') {
        await db.delete(photos).where(eq(photos.id, report.targetId));
      } else if (report.targetType === 'message') {
        await db
          .update(messages)
          .set({isDeleted: true, content: '', imageUrl: '', deletedBy: req.profile!.id})
          .where(eq(messages.id, report.targetId));
      }
    }

    await createNotification({
      recipientId: report.reporterId,
      actorId: req.profile!.id,
      type: 'moderation',
      title: 'Décision de modération',
      body: `Votre signalement #${report.id} a été traité par l’équipe de modération.`,
      linkPath: 'notifications',
    });
  }

  await db.insert(adminLogs).values({
    adminId: req.profile!.id,
    action: `moderation_decision_${parsed.data.decision}`,
    targetType: 'moderation_result',
    targetId: resultId,
    details: parsed.data.note || `Décision humaine : ${parsed.data.decision}`,
  });

  res.json({result: updated});
});

apiRouter.patch('/admin/users/:id', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const targetId = Number(req.params.id);
  const schema = z.object({
    role: z.enum(['member', 'moderator', 'admin']).optional(),
    status: z.enum(['active', 'suspended']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Paramètres invalides.'});
    return;
  }

  const [updated] = await db
    .update(profiles)
    .set(parsed.data)
    .where(eq(profiles.id, targetId))
    .returning();

  if (!updated) {
    res.status(404).json({error: 'Utilisateur introuvable.'});
    return;
  }

  await db.insert(adminLogs).values({
    adminId: req.profile!.id,
    action: 'user_account_updated',
    targetType: 'profile',
    targetId,
    details: JSON.stringify(parsed.data),
  });

  res.json({user: sanitizeProfile(updated)});
});

// Espace Modérateur protégé par code d'accès (env ou configuration initiale hachée)
const MODERATOR_HASH_KEY = 'moderator_code_hash';

apiRouter.get('/moderator/status', optionalAuth, async (req: AuthRequest, res) => {
  const envCode = (process.env.MODERATOR_ACCESS_CODE || '').trim();
  const unlocked = Boolean(
    req.profile &&
      (req.profile.role === 'admin' ||
        req.profile.role === 'moderator' ||
        hasValidModeratorToken(req)),
  );

  if (envCode.length > 0) {
    res.json({configured: true, viaEnv: true, unlocked});
    return;
  }

  const [stored] = await db
    .select({key: appSettings.key})
    .from(appSettings)
    .where(eq(appSettings.key, MODERATOR_HASH_KEY))
    .limit(1);

  res.json({
    configured: Boolean(stored),
    viaEnv: false,
    unlocked,
  });
});

apiRouter.post('/moderator/setup', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const envCode = (process.env.MODERATOR_ACCESS_CODE || '').trim();
  if (envCode.length > 0) {
    res.status(409).json({
      error: 'Le code modérateur est déjà géré par les variables d’environnement du serveur.',
    });
    return;
  }

  const code = String(req.body?.code || '').trim();
  if (code.length < 6 || code.length > 64) {
    res.status(400).json({
      error: 'Le code modérateur doit contenir entre 6 et 64 caractères.',
    });
    return;
  }

  const hashed = hashPassword(code);
  const inserted = await db
    .insert(appSettings)
    .values({
      key: MODERATOR_HASH_KEY,
      value: hashed,
      updatedAt: new Date(),
    })
    .onConflictDoNothing({target: appSettings.key})
    .returning();

  if (inserted.length === 0) {
    res.status(409).json({
      error: 'Un code modérateur a déjà été configuré. Saisissez-le pour déverrouiller.',
    });
    return;
  }

  await db.insert(adminLogs).values({
    adminId: req.profile!.id,
    action: 'moderator_code_configured',
    targetType: 'system',
    details: `Configuration initiale du code modérateur par @${req.profile!.pseudo}`,
  });

  res.status(201).json({
    configured: true,
    modToken: signModeratorToken(req.profile!.uid),
  });
});

apiRouter.post('/moderator/unlock', requireAuth, strictLimiter, async (req: AuthRequest, res) => {
  const code = String(req.body?.code || '').trim();
  if (!code || code.length > 64) {
    res.status(400).json({error: 'Veuillez saisir un code modérateur valide.'});
    return;
  }

  const envCode = (process.env.MODERATOR_ACCESS_CODE || '').trim();
  let isValid = false;

  if (envCode.length > 0) {
    isValid = verifyPlaintextSecret(code, envCode);
  } else {
    const [stored] = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, MODERATOR_HASH_KEY))
      .limit(1);

    if (!stored) {
      res.status(400).json({
        error: 'Aucun code modérateur n’est encore configuré. Définissez le premier code ci-dessous.',
      });
      return;
    }
    isValid = verifyPassword(code, stored.value);
  }

  if (!isValid) {
    res.status(401).json({error: 'Code modérateur incorrect.'});
    return;
  }

  await db.insert(adminLogs).values({
    adminId: req.profile!.id,
    action: 'moderator_space_unlocked',
    targetType: 'system',
    details: `Espace modérateur déverrouillé par @${req.profile!.pseudo}`,
  });

  res.json({
    modToken: signModeratorToken(req.profile!.uid),
  });
});

apiRouter.get('/moderator/recent-posts', requireAuth, requireModerator, async (_req, res) => {
  const rows = await db
    .select({
      id: posts.id,
      authorId: posts.authorId,
      content: posts.content,
      imageUrl: posts.imageUrl,
      visibility: posts.visibility,
      createdAt: posts.createdAt,
      pseudo: profiles.pseudo,
      displayName: profiles.displayName,
    })
    .from(posts)
    .innerJoin(profiles, eq(posts.authorId, profiles.id))
    .where(eq(posts.isDeleted, false))
    .orderBy(desc(posts.createdAt))
    .limit(25);

  res.json({posts: rows});
});

// Studio de création d'images gratuit, illimité et sans restriction
const studioSvgSchema = z.object({
  prompt: z.string().trim().min(2).max(500),
  style: z.string().trim().min(2).max(60).default('Photo Réaliste'),
  aspectRatio: z.enum(['1:1', '16:9', '4:3', '9:16']).default('1:1'),
  palette: z.array(z.string().max(24)).max(5).default([]),
  lighting: z.string().trim().max(60).optional(),
  seed: z.number().int().min(1).max(1_000_000).optional(),
});

apiRouter.post('/studio/generate-svg', optionalAuth, async (req, res) => {
  const parsed = studioSvgSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({error: 'Décrivez votre image (au moins 2 caractères).'});
    return;
  }

  const result = await generateArtworkSvg(parsed.data);
  res.json(result);
});

apiRouter.post(
  '/studio/import-url',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      url: z.string().trim().url('URL invalide.').max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: parsed.error.issues[0]?.message || 'URL invalide.'});
      return;
    }

    try {
      const imported = await fetchSafeRemoteImageDataUrl(parsed.data.url);
      res.json(imported);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible d’importer cette image distante.',
      });
    }
  },
);

// Coffre secret de transfert de compte accessible par le site (clé maître serveur AES-256-GCM + codes à usage unique)
const SERVER_MASTER_KEY_SETTING = 'server_transfer_master_key';
let masterKeyCachePromise: Promise<string> | null = null;

async function getOrCreateVaultMasterKey(): Promise<string> {
  const envSecret = (process.env.TRANSFER_VAULT_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (!masterKeyCachePromise) {
    masterKeyCachePromise = (async () => {
      const generated = crypto.randomBytes(32).toString('hex');
      await db
        .insert(appSettings)
        .values({
          key: SERVER_MASTER_KEY_SETTING,
          value: generated,
          updatedAt: new Date(),
        })
        .onConflictDoNothing({target: appSettings.key});

      const [row] = await db
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, SERVER_MASTER_KEY_SETTING))
        .limit(1);
      return row?.value || generated;
    })().catch((err) => {
      masterKeyCachePromise = null;
      throw err;
    });
  }
  return masterKeyCachePromise;
}

function transferVaultKey(userId: number): string {
  return `transfer_vault_user_${userId}`;
}

function transferHandoffKey(tokenHash: string): string {
  return `transfer_handoff_${tokenHash}`;
}

function hashHandoffToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

async function readTransferVault(userId: number) {
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, transferVaultKey(userId)))
    .limit(1);
  return parseTransferVaultPayload(row?.value);
}

async function writeTransferVault(
  userId: number,
  payload: ReturnType<typeof parseTransferVaultPayload>,
) {
  const serialized = JSON.stringify(payload);
  await db
    .insert(appSettings)
    .values({
      key: transferVaultKey(userId),
      value: serialized,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: {
        value: serialized,
        updatedAt: new Date(),
      },
    });
}

function decryptStoredPlaintextCodes(
  vault: ReturnType<typeof parseTransferVaultPayload>,
  masterKey: string,
): Array<{code: string; hint: string; used: boolean; usedAt: string | null}> {
  if (!vault.encryptedCodes?.ciphertext) return [];
  try {
    const raw = decryptWithMasterKey(vault.encryptedCodes, masterKey);
    const parsed = JSON.parse(raw) as Array<{
      code?: string;
      hint?: string;
      used?: boolean;
      usedAt?: string | null;
    }>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((c) => typeof c.code === 'string' && c.code.length >= 6)
      .map((c, idx) => {
        const meta = vault.codes?.[idx];
        return {
          code: c.code!,
          hint: meta?.hint || c.hint || `WB2-••••-${c.code!.slice(-4)}`,
          used: Boolean(meta?.used ?? c.used),
          usedAt: meta?.usedAt ?? c.usedAt ?? null,
        };
      });
  } catch {
    return [];
  }
}

apiRouter.get('/account/transfer-vault', requireAuth, async (req: AuthRequest, res) => {
  const payload = await readTransferVault(req.profile!.id);
  res.json(summarizeTransferVault(payload));
});

apiRouter.post(
  '/account/transfer-vault/generate-codes',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const me = req.profile!;
    const existing = await readTransferVault(me.id);
    const masterKey = await getOrCreateVaultMasterKey();
    const plaintextCodes = generateTransferCodes(6);
    const entries = plaintextCodes.map((c) => buildStoredTransferCodeEntry(c));
    const encryptedCodes = encryptWithMasterKey(
      JSON.stringify(
        plaintextCodes.map((code, idx) => ({
          code,
          hint: entries[idx].hint,
          used: false,
          usedAt: null,
        })),
      ),
      masterKey,
    );

    const nextPayload = {
      ...existing,
      codes: entries,
      encryptedCodes,
      codesGeneratedAt: new Date().toISOString(),
    };
    await writeTransferVault(me.id, nextPayload);

    await db.insert(adminLogs).values({
      adminId: me.id,
      action: 'transfer_codes_generated',
      targetType: 'profile',
      targetId: me.id,
      details: `6 codes de transfert régénérés et enregistrés par @${me.pseudo}`,
    });

    res.status(201).json({
      codes: plaintextCodes,
      ...summarizeTransferVault(nextPayload),
    });
  },
);

apiRouter.post(
  '/account/transfer-vault/reveal',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const me = req.profile!;
    const vault = await readTransferVault(me.id);
    const masterKey = await getOrCreateVaultMasterKey();
    const codes = decryptStoredPlaintextCodes(vault, masterKey);
    let siteManagedCodesText: string | null = null;
    if (vault.siteManagedCodesText?.ciphertext) {
      try {
        siteManagedCodesText = decryptWithMasterKey(
          vault.siteManagedCodesText,
          masterKey,
        );
      } catch {
        siteManagedCodesText = null;
      }
    }

    res.json({
      codes,
      siteManagedCodesText,
      siteManagedCodesUpdatedAt: vault.siteManagedCodesText?.updatedAt || null,
      legacyOnly:
        codes.length === 0 && Array.isArray(vault.codes) && vault.codes.length > 0,
    });
  },
);

apiRouter.post(
  '/account/transfer-vault/save-site-secret',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      text: z
        .string()
        .trim()
        .min(1, 'Saisissez au moins un code ou une information de transfert.')
        .max(8000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({error: parsed.error.issues[0]?.message || 'Données invalides.'});
      return;
    }

    const me = req.profile!;
    const existing = await readTransferVault(me.id);
    const masterKey = await getOrCreateVaultMasterKey();
    const siteManagedCodesText = encryptWithMasterKey(parsed.data.text, masterKey);

    const nextPayload = {
      ...existing,
      siteManagedCodesText,
    };
    await writeTransferVault(me.id, nextPayload);

    await db.insert(adminLogs).values({
      adminId: me.id,
      action: 'transfer_site_secret_saved',
      targetType: 'profile',
      targetId: me.id,
      details: `Codes de transfert accessibles par le site mis à jour par @${me.pseudo}`,
    });

    res.json({
      siteManagedCodesText: parsed.data.text,
      ...summarizeTransferVault(nextPayload),
    });
  },
);

apiRouter.delete(
  '/account/transfer-vault/site-secret',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const me = req.profile!;
    const existing = await readTransferVault(me.id);
    const nextPayload = {
      ...existing,
      siteManagedCodesText: null,
    };
    await writeTransferVault(me.id, nextPayload);
    res.json(summarizeTransferVault(nextPayload));
  },
);

apiRouter.post(
  '/account/transfer-vault/create-handoff',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const me = req.profile!;
    const masterKey = await getOrCreateVaultMasterKey();
    let vault = await readTransferVault(me.id);
    let storedCodes = Array.isArray(vault.codes) ? [...vault.codes] : [];
    let unusedIdx = storedCodes.findIndex((c) => !c.used);

    // Si aucun code disponible, le site en génère automatiquement 6 pour permettre le transfert
    if (unusedIdx === -1) {
      const freshCodes = generateTransferCodes(6);
      const entries = freshCodes.map((c) => buildStoredTransferCodeEntry(c));
      const encryptedCodes = encryptWithMasterKey(
        JSON.stringify(
          freshCodes.map((code, idx) => ({
            code,
            hint: entries[idx].hint,
            used: false,
            usedAt: null,
          })),
        ),
        masterKey,
      );
      vault = {
        ...vault,
        codes: entries,
        encryptedCodes,
        codesGeneratedAt: new Date().toISOString(),
      };
      await writeTransferVault(me.id, vault);
      storedCodes = entries;
      unusedIdx = 0;
    }

    const rawToken = `wb2t_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = hashHandoffToken(rawToken);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await db.insert(appSettings).values({
      key: transferHandoffKey(tokenHash),
      value: JSON.stringify({
        userId: me.id,
        codeHint: storedCodes[unusedIdx]?.hint || null,
        expiresAt,
      }),
      updatedAt: new Date(),
    });

    await db.insert(adminLogs).values({
      adminId: me.id,
      action: 'transfer_handoff_created',
      targetType: 'profile',
      targetId: me.id,
      details: `Lien de transfert rapide généré par @${me.pseudo}`,
    });

    res.status(201).json({
      transferToken: rawToken,
      codeHint: storedCodes[unusedIdx]?.hint || null,
      expiresAt,
      ...summarizeTransferVault(vault),
    });
  },
);

apiRouter.post(
  '/account/transfer-vault/save-note',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const schema = z.object({
      note: z.string().min(1, 'Saisissez un texte ou des codes à protéger.').max(8000),
      passphrase: z
        .string()
        .min(6, 'La phrase secrète du coffre doit contenir au moins 6 caractères.')
        .max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({error: parsed.error.issues[0]?.message || 'Données invalides.'});
      return;
    }

    const me = req.profile!;
    const existing = await readTransferVault(me.id);
    const encryptedNote = encryptSecretVaultNote(
      parsed.data.note,
      parsed.data.passphrase,
    );
    const nextPayload = {
      ...existing,
      encryptedNote,
    };
    await writeTransferVault(me.id, nextPayload);

    await db.insert(adminLogs).values({
      adminId: me.id,
      action: 'transfer_vault_note_saved',
      targetType: 'profile',
      targetId: me.id,
      details: `Coffre personnel chiffré mis à jour par @${me.pseudo}`,
    });

    res.json(summarizeTransferVault(nextPayload));
  },
);

apiRouter.post(
  '/account/transfer-vault/unlock-note',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const passphrase = String(req.body?.passphrase || '');
    if (!passphrase) {
      res.status(400).json({error: 'Phrase secrète requise.'});
      return;
    }
    const existing = await readTransferVault(req.profile!.id);
    if (!existing.encryptedNote) {
      res.status(404).json({error: 'Aucune note secrète enregistrée.'});
      return;
    }
    try {
      const note = decryptSecretVaultNote(existing.encryptedNote, passphrase);
      res.json({
        note,
        secretNoteUpdatedAt: existing.encryptedNote.updatedAt,
      });
    } catch (err) {
      res.status(401).json({
        error:
          err instanceof Error
            ? err.message
            : 'Phrase secrète incorrecte.',
      });
    }
  },
);

apiRouter.delete(
  '/account/transfer-vault/note',
  requireAuth,
  strictLimiter,
  async (req: AuthRequest, res) => {
    const me = req.profile!;
    const existing = await readTransferVault(me.id);
    const nextPayload = {
      ...existing,
      encryptedNote: null,
    };
    await writeTransferVault(me.id, nextPayload);
    res.json(summarizeTransferVault(nextPayload));
  },
);

apiRouter.post('/account/transfer-vault/redeem', strictLimiter, async (req, res) => {
  const schema = z.object({
    identifier: z.string().trim().max(160).optional(),
    transferCode: z.string().trim().max(40).optional(),
    handoffToken: z.string().trim().max(200).optional(),
    newPassword: z
      .string()
      .min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.')
      .max(128)
      .optional(),
    rememberMe: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({error: parsed.error.issues[0]?.message || 'Données invalides.'});
    return;
  }

  let targetUserId: number | null = null;
  let usedCodeIdx = -1;
  let vaultToUpdate: ReturnType<typeof parseTransferVaultPayload> | null = null;

  if (parsed.data.handoffToken) {
    const tokenHash = hashHandoffToken(parsed.data.handoffToken);
    const key = transferHandoffKey(tokenHash);
    const [handoffRow] = await db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, key))
      .limit(1);

    if (!handoffRow?.value) {
      res.status(401).json({error: 'Lien ou jeton de transfert invalide ou déjà utilisé.'});
      return;
    }

    // Suppression immédiate pour garantir un usage unique
    await db.delete(appSettings).where(eq(appSettings.key, key));

    let handoffMeta: {userId?: number; codeHint?: string | null; expiresAt?: string} = {};
    try {
      handoffMeta = JSON.parse(handoffRow.value);
    } catch {
      handoffMeta = {};
    }

    if (
      !handoffMeta.userId ||
      !handoffMeta.expiresAt ||
      new Date(handoffMeta.expiresAt).getTime() < Date.now()
    ) {
      res.status(401).json({error: 'Ce lien de transfert a expiré. Générez-en un nouveau.'});
      return;
    }

    targetUserId = handoffMeta.userId;
    const vault = await readTransferVault(targetUserId);
    const codes = Array.isArray(vault.codes) ? [...vault.codes] : [];
    const idx = handoffMeta.codeHint
      ? codes.findIndex((c) => !c.used && c.hint === handoffMeta.codeHint)
      : codes.findIndex((c) => !c.used);
    if (idx !== -1) {
      usedCodeIdx = idx;
      vaultToUpdate = vault;
    }
  } else {
    if (!parsed.data.identifier || !parsed.data.transferCode) {
      res.status(400).json({error: 'E-mail/pseudo et code de transfert requis.'});
      return;
    }

    const rawId = parsed.data.identifier.trim().toLowerCase().replace(/^@/, '');
    const [user] = await db
      .select()
      .from(profiles)
      .where(or(eq(profiles.email, rawId), eq(profiles.pseudo, rawId)))
      .limit(1);

    if (!user || user.status !== 'active') {
      res
        .status(401)
        .json({error: 'Identifiant ou code de transfert invalide ou déjà utilisé.'});
      return;
    }

    const vault = await readTransferVault(user.id);
    const codes = Array.isArray(vault.codes) ? [...vault.codes] : [];
    const matchIdx = codes.findIndex(
      (entry) =>
        !entry.used && verifyTransferCodeEntry(parsed.data.transferCode!, entry.hash),
    );

    if (matchIdx === -1) {
      res
        .status(401)
        .json({error: 'Identifiant ou code de transfert invalide ou déjà utilisé.'});
      return;
    }

    targetUserId = user.id;
    usedCodeIdx = matchIdx;
    vaultToUpdate = vault;
  }

  const [user] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.id, targetUserId))
    .limit(1);

  if (!user || user.status !== 'active') {
    res.status(401).json({error: 'Compte introuvable ou inactif.'});
    return;
  }

  let remainingCodes = 0;
  if (vaultToUpdate && usedCodeIdx !== -1 && Array.isArray(vaultToUpdate.codes)) {
    const nowIso = new Date().toISOString();
    const updatedCodes = [...vaultToUpdate.codes];
    updatedCodes[usedCodeIdx] = {
      ...updatedCodes[usedCodeIdx],
      used: true,
      usedAt: nowIso,
    };

    let updatedEncryptedCodes = vaultToUpdate.encryptedCodes;
    if (vaultToUpdate.encryptedCodes?.ciphertext) {
      try {
        const masterKey = await getOrCreateVaultMasterKey();
        const plainList = decryptStoredPlaintextCodes(vaultToUpdate, masterKey);
        if (plainList[usedCodeIdx]) {
          plainList[usedCodeIdx] = {
            ...plainList[usedCodeIdx],
            used: true,
            usedAt: nowIso,
          };
          updatedEncryptedCodes = encryptWithMasterKey(
            JSON.stringify(plainList),
            masterKey,
          );
        }
      } catch {
        // conserver l'état haché même si la liste déchiffrée était absente
      }
    }

    await writeTransferVault(user.id, {
      ...vaultToUpdate,
      codes: updatedCodes,
      encryptedCodes: updatedEncryptedCodes,
    });
    remainingCodes = updatedCodes.filter((c) => !c.used).length;
  } else {
    const vault = await readTransferVault(user.id);
    remainingCodes = (vault.codes || []).filter((c) => !c.used).length;
  }

  const profilePatch: Partial<typeof profiles.$inferInsert> = {
    isOnline: true,
    lastSeenAt: new Date(),
  };
  if (parsed.data.newPassword) {
    profilePatch.passwordHash = hashPassword(parsed.data.newPassword);
  }

  const [updatedUser] = await db
    .update(profiles)
    .set(profilePatch)
    .where(eq(profiles.id, user.id))
    .returning();

  await db.insert(adminLogs).values({
    adminId: user.id,
    action: 'transfer_code_redeemed',
    targetType: 'profile',
    targetId: user.id,
    details: `Connexion par transfert sécurisé pour @${user.pseudo}`,
  });

  const token = signSessionToken(updatedUser.uid, updatedUser.email);
  setSessionCookie(req, res, token, parsed.data.rememberMe !== false);

  res.json({
    token,
    profile: sanitizeProfile(updatedUser),
    remainingCodes,
  });
});

