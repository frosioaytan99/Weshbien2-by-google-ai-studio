import {
  getActiveAuthToken,
  getMemoryModeratorToken,
  hasCookieSession,
} from './firebase';

export interface SafeApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string;
  serverDown: boolean;
}

let lastServerReachable = true;
const healthListeners = new Set<(reachable: boolean) => void>();

export function subscribeServerHealth(
  listener: (reachable: boolean) => void,
): () => void {
  healthListeners.add(listener);
  return () => {
    healthListeners.delete(listener);
  };
}

export function getServerReachable(): boolean {
  return lastServerReachable;
}

function setServerReachable(reachable: boolean) {
  if (lastServerReachable !== reachable) {
    lastServerReachable = reachable;
    for (const listener of healthListeners) {
      listener(reachable);
    }
  }
}

export async function safeApiFetch<T = Record<string, unknown>>(
  url: string,
  options: RequestInit & {timeoutMs?: number; requireToken?: boolean} = {},
): Promise<SafeApiResult<T>> {
  const {timeoutMs = 7000, requireToken = true, ...fetchInit} = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = new Headers(fetchInit.headers);
    if (requireToken) {
      const token = await getActiveAuthToken();
      if (!token && !hasCookieSession()) {
        clearTimeout(timer);
        return {
          ok: false,
          status: 401,
          data: null,
          error: 'Session expirée ou non connectée.',
          serverDown: false,
        };
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const modToken = getMemoryModeratorToken();
    if (modToken && !headers.has('X-Moderator-Token')) {
      headers.set('X-Moderator-Token', modToken);
    }

    if (typeof fetchInit.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, {
      ...fetchInit,
      credentials: 'same-origin',
      headers,
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      setServerReachable(false);
      let serverErr = 'Serveur temporairement indisponible. Mode local activé.';
      try {
        const parsedErr = (await res.json()) as {error?: string};
        if (parsedErr?.error) serverErr = parsedErr.error;
      } catch {
        // corps HTML proxy ignoré
      }
      return {
        ok: false,
        status: res.status,
        data: null,
        error: serverErr,
        serverDown: true,
      };
    }

    setServerReachable(true);

    const text = await res.text();
    let data: T | null = null;
    if (text) {
      try {
        data = JSON.parse(text) as T;
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const errMsg =
        (data as {error?: string} | null)?.error ||
        `Erreur ${res.status} lors du traitement.`;
      return {
        ok: false,
        status: res.status,
        data,
        error: errMsg,
        serverDown: res.status >= 500,
      };
    }

    return {
      ok: true,
      status: res.status,
      data,
      error: '',
      serverDown: false,
    };
  } catch (err) {
    clearTimeout(timer);
    setServerReachable(false);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null,
      error: isAbort
        ? 'Le serveur met trop de temps à répondre. Mode local activé.'
        : 'Serveur injoignable. Vos données locales restent accessibles.',
      serverDown: true,
    };
  }
}

export async function pingServerHealth(): Promise<boolean> {
  const res = await safeApiFetch<{status?: string}>('/api/health', {
    requireToken: false,
    timeoutMs: 3500,
  });
  return res.ok && res.data?.status === 'ok';
}
