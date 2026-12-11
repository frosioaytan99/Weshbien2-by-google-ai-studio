import {initializeApp, getApps, getApp} from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  updatePassword,
  deleteUser,
  signOut,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  type User,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {Profile} from '../types';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({prompt: 'select_account'});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testFirestoreConnection();

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/calendar.acls.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  'https://www.googleapis.com/auth/calendar.events.public.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.settings.readonly',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.body.readonly',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/presentations.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/tasks.readonly',
  'https://www.googleapis.com/auth/chat.delete',
  'https://www.googleapis.com/auth/chat.memberships',
  'https://www.googleapis.com/auth/chat.memberships.readonly',
  'https://www.googleapis.com/auth/chat.messages',
  'https://www.googleapis.com/auth/chat.messages.create',
  'https://www.googleapis.com/auth/chat.messages.reactions',
  'https://www.googleapis.com/auth/chat.messages.reactions.create',
  'https://www.googleapis.com/auth/chat.messages.reactions.readonly',
  'https://www.googleapis.com/auth/chat.messages.readonly',
  'https://www.googleapis.com/auth/chat.spaces',
  'https://www.googleapis.com/auth/chat.spaces.create',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.users.readstate',
  'https://www.googleapis.com/auth/chat.users.readstate.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
  'https://www.googleapis.com/auth/meetings.space.settings',
  'https://www.googleapis.com/auth/contacts',
  'https://www.googleapis.com/auth/contacts.other.readonly',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/user.addresses.read',
  'https://www.googleapis.com/auth/user.birthday.read',
  'https://www.googleapis.com/auth/user.emails.read',
  'https://www.googleapis.com/auth/user.gender.read',
  'https://www.googleapis.com/auth/user.organization.read',
  'https://www.googleapis.com/auth/user.phonenumbers.read',
  'https://www.googleapis.com/auth/classroom.addons.student',
  'https://www.googleapis.com/auth/classroom.addons.teacher',
  'https://www.googleapis.com/auth/classroom.announcements',
  'https://www.googleapis.com/auth/classroom.announcements.readonly',
  'https://www.googleapis.com/auth/classroom.courses',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.me',
  'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
  'https://www.googleapis.com/auth/classroom.courseworkmaterials',
  'https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly',
  'https://www.googleapis.com/auth/classroom.guardianlinks.me.readonly',
  'https://www.googleapis.com/auth/classroom.guardianlinks.students',
  'https://www.googleapis.com/auth/classroom.guardianlinks.students.readonly',
  'https://www.googleapis.com/auth/classroom.profile.emails',
  'https://www.googleapis.com/auth/classroom.profile.photos',
  'https://www.googleapis.com/auth/classroom.push-notifications',
  'https://www.googleapis.com/auth/classroom.rosters',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
  'https://www.googleapis.com/auth/classroom.topics',
  'https://www.googleapis.com/auth/classroom.topics.readonly',
];

export const googleWorkspaceProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => googleWorkspaceProvider.addScope(scope));
googleWorkspaceProvider.setCustomParameters({prompt: 'consent select_account'});

// Jetons & état de session conservés uniquement en mémoire JS (jamais en localStorage)
let memorySessionToken: string | null = null;
let memoryModeratorToken: string | null = null;
let cachedWorkspaceToken: string | null = null;
let isWorkspaceSigningIn = false;
let cookieSessionActive = false;
const authListeners = new Set<() => void>();
const moderatorListeners = new Set<() => void>();
const workspaceListeners = new Set<() => void>();

function notifyWorkspaceListeners() {
  for (const listener of workspaceListeners) {
    listener();
  }
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export function clearWorkspaceAccessToken() {
  cachedWorkspaceToken = null;
  notifyWorkspaceListeners();
}

export function subscribeWorkspaceToken(listener: () => void): () => void {
  workspaceListeners.add(listener);
  return () => {
    workspaceListeners.delete(listener);
  };
}

export const connectGoogleWorkspace = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  isWorkspaceSigningIn = true;
  try {
    const result = await signInWithPopup(auth, googleWorkspaceProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error(
        'Jeton Google Workspace non reçu. Réessayez en autorisant les permissions.',
      );
    }
    cachedWorkspaceToken = credential.accessToken;
    notifyWorkspaceListeners();
    return {user: result.user, accessToken: credential.accessToken};
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Connexion Google Workspace annulée avant validation.');
    }
    if (
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment') &&
      !isInIframe()
    ) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('wb2_workspace_redirect_pending', '1');
        }
        await signInWithRedirect(auth, googleWorkspaceProvider);
      } catch {
        // Repli géré ci-dessous
      }
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Autorisez les fenêtres de connexion pour Google Workspace dans votre navigateur ou utilisez la connexion directe sur le site.',
      );
    }
    throw err instanceof Error
      ? err
      : new Error('Impossible de connecter Google Workspace.');
  } finally {
    isWorkspaceSigningIn = false;
  }
};

export function isEmbeddedWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Messenger|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|BytedanceWebview|;\s*wv\)/i.test(
    ua,
  );
}

export function isInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function setCookieSessionActive(active: boolean) {
  cookieSessionActive = active;
}

export function hasCookieSession(): boolean {
  return cookieSessionActive;
}

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
  if (!token) {
    setMemoryModeratorToken(null);
  }
  for (const listener of authListeners) {
    listener();
  }
}

export function setMemoryModeratorToken(token: string | null) {
  memoryModeratorToken = token;
  for (const listener of moderatorListeners) {
    listener();
  }
}

export function getMemoryModeratorToken(): string | null {
  return memoryModeratorToken;
}

export function subscribeModeratorSession(listener: () => void): () => void {
  moderatorListeners.add(listener);
  return () => {
    moderatorListeners.delete(listener);
  };
}

export function subscribeMemorySession(listener: () => void): () => void {
  authListeners.add(listener);
  return () => {
    authListeners.delete(listener);
  };
}

export function hasMemorySession(): boolean {
  return Boolean(memorySessionToken);
}

export async function getActiveAuthToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    return null;
  }
  return null;
}

export function buildOpenInExternalBrowserUrl(targetUrl: string): string {
  if (typeof navigator === 'undefined') return targetUrl;
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) {
    try {
      const parsed = new URL(targetUrl);
      const pathWithQuery = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
      return `intent://${pathWithQuery}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(targetUrl)};end`;
    } catch {
      return targetUrl;
    }
  }
  return targetUrl;
}

interface GoogleAccountsIdApi {
  initialize: (cfg: {
    client_id: string;
    callback: (res: {credential?: string}) => void;
    use_fedcm_for_prompt?: boolean;
    itp_support?: boolean;
    auto_select?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with';
      width?: number;
      locale?: string;
    },
  ) => void;
  prompt: (
    cb?: (notification: {
      isNotDisplayed?: () => boolean;
      isSkippedMoment?: () => boolean;
    }) => void,
  ) => void;
}

function getWindowGoogleId(): GoogleAccountsIdApi | null {
  if (typeof window === 'undefined') return null;
  const g = (
    window as unknown as {google?: {accounts?: {id?: GoogleAccountsIdApi}}}
  ).google;
  return g?.accounts?.id || null;
}

export async function loadGoogleGsiScript(): Promise<GoogleAccountsIdApi | null> {
  const existing = getWindowGoogleId();
  if (existing) return existing;
  if (typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src*="accounts.google.com/gsi/client"]',
    );
    if (existingScript) {
      existingScript.addEventListener('load', () => resolve(getWindowGoogleId()), {
        once: true,
      });
      setTimeout(() => resolve(getWindowGoogleId()), 2500);
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(getWindowGoogleId());
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
}

export async function signInWithGoogleIdToken(
  idToken: string,
  rememberMe = true,
): Promise<
  | {type: 'firebase'; user: User}
  | {type: 'server'; profile: Profile}
> {
  try {
    const cred = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, cred);
    setMemorySessionToken(null);
    setCookieSessionActive(false);
    setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => {});
    return {type: 'firebase', user: result.user};
  } catch {
    // Repli serveur vérifié si Firebase Auth bloque le domaine courant
    const res = await fetch('/api/auth/google-token', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({idToken, rememberMe}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      profile?: Profile;
      error?: string;
    };
    if (!res.ok || !data.token || !data.profile) {
      throw new Error(data.error || 'Connexion Google refusée.');
    }
    setCookieSessionActive(true);
    setMemorySessionToken(data.token);
    return {type: 'server', profile: data.profile};
  }
}

export async function renderGoogleFallbackButton(
  container: HTMLElement,
  onSuccess: (profile?: Profile) => void,
  onError: (msg: string) => void,
  rememberMe = true,
): Promise<boolean> {
  const clientId = (firebaseConfig as {oAuthClientId?: string}).oAuthClientId;
  if (!clientId) return false;
  const gsi = await loadGoogleGsiScript();
  if (!gsi) return false;

  gsi.initialize({
    client_id: clientId,
    use_fedcm_for_prompt: true,
    itp_support: true,
    callback: async (response) => {
      if (!response.credential) {
        onError('Jeton Google non reçu.');
        return;
      }
      try {
        const res = await signInWithGoogleIdToken(response.credential, rememberMe);
        onSuccess(res.type === 'server' ? res.profile : undefined);
      } catch (err) {
        onError(
          err instanceof Error ? err.message : 'Connexion Google impossible.',
        );
      }
    },
  });

  container.innerHTML = '';
  gsi.renderButton(container, {
    theme: 'outline',
    size: 'large',
    text: 'continue_with',
    width: Math.min(340, Math.max(220, container.clientWidth || 300)),
    locale: 'fr',
  });
  return true;
}

export async function checkGoogleRedirectResult(): Promise<{
  user: User | null;
  errorMessage?: string;
}> {
  const hadWorkspacePending =
    typeof sessionStorage !== 'undefined' &&
    sessionStorage.getItem('wb2_workspace_redirect_pending') === '1';
  const hadPending =
    (typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem('wb2_google_redirect_pending') === '1') ||
    hadWorkspacePending;
  try {
    const result = await getRedirectResult(auth);
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('wb2_google_redirect_pending');
      sessionStorage.removeItem('wb2_workspace_redirect_pending');
    }
    if (result?.user) {
      const oauthCred = GoogleAuthProvider.credentialFromResult(result);
      if (hadWorkspacePending && oauthCred?.accessToken) {
        cachedWorkspaceToken = oauthCred.accessToken;
        notifyWorkspaceListeners();
      }
      return {user: result.user};
    }
    return {user: null};
  } catch (err) {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('wb2_google_redirect_pending');
      sessionStorage.removeItem('wb2_workspace_redirect_pending');
    }
    const msg =
      hadPending && err instanceof Error
        ? err.message
        : undefined;
    console.warn('Vérification redirect Google:', err);
    return {user: null, errorMessage: msg};
  }
}

export async function triggerGoogleInSitePrompt(): Promise<boolean> {
  const clientId = (firebaseConfig as {oAuthClientId?: string}).oAuthClientId;
  if (!clientId) return false;
  const gsi = await loadGoogleGsiScript();
  return Boolean(gsi);
}

export type GoogleSignInOutcome =
  | {type: 'firebase'; user: User}
  | {type: 'redirect'; user: null}
  | {type: 'server'; profile: Profile}
  | {type: 'use_inpage_gsi'; reason: string};

// Connexion Google directe depuis le site (sans ouvrir Chrome ni autre application)
export const signInWithGoogle = async (
  rememberMe = true,
): Promise<GoogleSignInOutcome> => {
  try {
    const credential = await signInWithPopup(auth, googleAuthProvider);
    setMemorySessionToken(null);
    setCookieSessionActive(false);
    setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => {});
    return {type: 'firebase', user: credential.user};
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error(
        'La fenêtre de connexion Google a été fermée avant la validation.',
      );
    }
    // Repli 1 : Redirection directe dans l'onglet courant du site (sans Chrome externe)
    if (!isInIframe()) {
      try {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.setItem('wb2_google_redirect_pending', '1');
        }
        await signInWithRedirect(auth, googleAuthProvider);
        return {type: 'redirect', user: null};
      } catch {
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem('wb2_google_redirect_pending');
        }
      }
    }
    // Repli 2 : Sélecteur Google intégré directement dans la page (GIS / FedCM)
    await triggerGoogleInSitePrompt();
    return {
      type: 'use_inpage_gsi',
      reason:
        'Utilisez le bouton Google intégré directement ci-dessous pour vous connecter sans quitter Weshbien2.',
    };
  }
};

async function postServerAuth(
  endpoint: '/api/auth/login' | '/api/auth/register',
  payload: Record<string, unknown>,
): Promise<{
  ok: boolean;
  status: number;
  token?: string;
  profile?: Profile;
  error?: string;
  serverUnavailable?: boolean;
}> {
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      serverUnavailable: true,
      error: 'Serveur momentanément inaccessible.',
    };
  }

  let data: {token?: string; profile?: Profile; error?: string} = {};
  try {
    data = await res.json();
  } catch {
    return {
      ok: false,
      status: res.status,
      serverUnavailable: res.status >= 500,
      error: 'Réponse inattendue du serveur.',
    };
  }

  if (!res.ok || !data.token || !data.profile) {
    return {
      ok: false,
      status: res.status,
      serverUnavailable: res.status >= 500,
      error: data.error || 'Authentification refusée.',
    };
  }

  setCookieSessionActive(true);
  setMemorySessionToken(data.token);
  return {ok: true, status: res.status, token: data.token, profile: data.profile};
}

export const signInUnified = async (
  email: string,
  password: string,
  rememberMe = true,
): Promise<{mode: 'firebase' | 'server'; profile?: Profile}> => {
  const cleanEmail = email.trim().toLowerCase();

  // 1. Authentification directe serveur (scrypt + cookie HttpOnly, fonctionne partout même en WebView)
  const serverAttempt = await postServerAuth('/api/auth/login', {
    email: cleanEmail,
    password,
    rememberMe,
  });

  if (serverAttempt.ok && serverAttempt.profile) {
    return {mode: 'server', profile: serverAttempt.profile};
  }

  // 2. Si serveur indisponible ou compte créé uniquement dans Firebase Auth, tenter Firebase
  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      cleanEmail,
      password,
    );
    setMemorySessionToken(null);
    setCookieSessionActive(false);
    setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence,
    ).catch(() => {});
    if (credential.user) {
      return {mode: 'firebase'};
    }
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/too-many-requests') {
      throw new Error('Trop de tentatives. Patientez quelques instants.');
    }
  }

  throw new Error(
    serverAttempt.error ||
      'E-mail ou mot de passe incorrect. Vérifiez vos identifiants ou créez un compte.',
  );
};

export const signUpUnified = async (
  email: string,
  password: string,
  displayName?: string,
  rememberMe = true,
): Promise<{mode: 'firebase' | 'server'; profile?: Profile}> => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = displayName?.trim();

  // 1. Création directe sur le serveur (fonctionne partout sans dépendre de Firebase Email/Password)
  const serverAttempt = await postServerAuth('/api/auth/register', {
    email: cleanEmail,
    password,
    rememberMe,
    ...(cleanName && cleanName.length >= 2 ? {displayName: cleanName} : {}),
  });

  if (serverAttempt.ok && serverAttempt.profile) {
    return {mode: 'server', profile: serverAttempt.profile};
  }

  // Si erreur métier explicite (ex: e-mail déjà pris, mot de passe < 8), la remonter immédiatement
  if (!serverAttempt.serverUnavailable) {
    throw new Error(
      serverAttempt.error || 'Impossible de créer ce compte.',
    );
  }

  // 2. Si serveur hors ligne/indisponible, repli vers Firebase Auth
  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      password,
    );
    setMemorySessionToken(null);
    setCookieSessionActive(false);
    try {
      await sendEmailVerification(credential.user);
    } catch {
      // ignorer
    }
    return {mode: 'firebase'};
  } catch (err) {
    const code = (err as {code?: string})?.code || '';
    if (code === 'auth/email-already-in-use') {
      throw new Error('Cette adresse e-mail est déjà utilisée. Connectez-vous.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
    }
    throw new Error(
      serverAttempt.error ||
        'Serveur indisponible. Vérifiez votre connexion Internet.',
    );
  }
};

export const resetPassword = async (email: string): Promise<string> => {
  const cleanEmail = email.trim();
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return 'Un lien de réinitialisation vient d’être envoyé à votre adresse e-mail.';
  } catch {
    const res = await fetch('/api/auth/reset-request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: cleanEmail}),
    }).catch(() => null);
    if (res && res.ok) {
      const data = (await res.json().catch(() => ({}))) as {message?: string};
      return (
        data.message ||
        'Demande enregistrée. Vous pouvez également vous connecter avec Google.'
      );
    }
    throw new Error(
      'Impossible d’envoyer la demande de réinitialisation pour le moment.',
    );
  }
};

export const resendVerification = async () => {
  if (auth.currentUser) {
    await sendEmailVerification(auth.currentUser);
  }
};

export const changeUserPassword = async (newPassword: string) => {
  if (auth.currentUser) {
    await updatePassword(auth.currentUser, newPassword);
    return;
  }
  const token = await getActiveAuthToken();
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({newPassword}),
  });
  const data = (await res.json().catch(() => ({}))) as {error?: string};
  if (!res.ok) {
    throw new Error(data.error || 'Modification du mot de passe impossible.');
  }
};

export const deleteAuthUser = async () => {
  if (auth.currentUser) {
    await deleteUser(auth.currentUser);
  }
  setCookieSessionActive(false);
  setMemorySessionToken(null);
};

export const logOut = async () => {
  setCookieSessionActive(false);
  setMemorySessionToken(null);
  setMemoryModeratorToken(null);
  if (!isWorkspaceSigningIn) {
    clearWorkspaceAccessToken();
  }
  fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'same-origin',
  }).catch(() => {});
  try {
    await signOut(auth);
  } catch {
    // ignorer si déjà déconnecté
  }
};

export function buildFallbackProfileFromFirebaseUser(
  user: User,
  cached: Profile | null,
): Profile {
  if (cached && (!cached.uid || cached.uid === user.uid)) {
    return {...cached, isOnline: false, offlineFallback: true};
  }
  const baseName =
    user.displayName || user.email?.split('@')[0] || 'Membre Weshbien2';
  const pseudo =
    baseName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 18) || 'membre';
  return {
    id: 0,
    uid: user.uid,
    email: user.email || '',
    pseudo,
    displayName: baseName,
    bio: '',
    moodText: '',
    avatarUrl: user.photoURL || '',
    coverUrl: '/src/assets/images/weshbien_cover_urban_1796836228614.jpg',
    role: 'member',
    isVerified: user.emailVerified,
    isOnline: false,
    lastSeenAt: new Date().toISOString(),
    privacyProfile: 'public',
    themeMode: 'dark',
    accentColor: 'cyan',
    status: 'active',
    createdAt: new Date().toISOString(),
    offlineFallback: true,
  };
}

export async function authFetch(
  input: string,
  init: RequestInit = {},
): Promise<Response> {
  const token = await getActiveAuthToken();
  if (!token && !cookieSessionActive) {
    throw new Error('Connexion requise pour accéder à cette ressource.');
  }
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, {...init, credentials: 'same-origin', headers});
}
