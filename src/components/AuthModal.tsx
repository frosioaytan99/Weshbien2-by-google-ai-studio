import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import {
  isInIframe,
  renderGoogleFallbackButton,
  resetPassword,
  setCookieSessionActive,
  setMemorySessionToken,
  signInUnified,
  signInWithGoogle,
  signUpUnified,
} from '../lib/firebase';
import {copyWithFallback} from '../lib/clipboardFallback';
import {safeApiFetch} from '../lib/apiClient';
import {useOnlineStatus} from '../lib/pwa';
import type {Profile} from '../types';

interface AuthModalProps {
  initialMode?: 'login' | 'register' | 'reset' | 'transfer';
  serverReachable?: boolean;
  onClose: () => void;
  onSuccess: (serverProfile?: Profile) => void;
  onOfflineGuestMode?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  initialMode = 'login',
  serverReachable = true,
  onClose,
  onSuccess,
  onOfflineGuestMode,
}) => {
  const isOnline = useOnlineStatus();
  const [mode, setMode] = useState<'login' | 'register' | 'reset' | 'transfer'>(
    initialMode,
  );
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [transferCode, setTransferCode] = useState('');
  const [transferMethod, setTransferMethod] = useState<'code' | 'token'>('code');
  const [handoffInput, setHandoffInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Appairage Google multi-navigateurs (WebView, iframe, navigateur bloquant les popups)
  const [googleHandoff, setGoogleHandoff] = useState<{
    handoffId: string;
    secret: string;
    pairCode: string;
    pairUrl: string;
    reason: string;
  } | null>(null);
  const [handoffCopied, setHandoffCopied] = useState<'idle' | 'copied' | 'selected'>('idle');
  const handoffLinkInputRef = useRef<HTMLInputElement | null>(null);
  const gsiContainerRef = useRef<HTMLDivElement | null>(null);
  const [gsiReady, setGsiReady] = useState(false);

  const extractHandoffToken = (raw: string): string => {
    const trimmed = raw.trim();
    const hashMatch = trimmed.match(/#transfer=([^&\s]+)/i);
    if (hashMatch?.[1]) {
      return decodeURIComponent(hashMatch[1]);
    }
    return trimmed;
  };

  const startCrossBrowserGooglePairing = useCallback(
    async (reason: string) => {
      if (!isOnline) {
        setError('Une connexion Internet est nécessaire pour vous connecter.');
        return;
      }
      setError('');
      setNotice('');
      const res = await safeApiFetch<{
        handoffId: string;
        secret: string;
        pairCode: string;
        expiresAt: number;
      }>('/api/auth/google-handoff/create', {
        method: 'POST',
        requireToken: false,
      });

      if (!res.ok || !res.data?.handoffId || !res.data.secret) {
        setError(
          res.error ||
            'Impossible de préparer le lien de connexion Google externe.',
        );
        return;
      }

      const origin =
        typeof window !== 'undefined' ? window.location.origin : '';
      const pairUrl = `${origin}/?google_pair=${encodeURIComponent(
        res.data.pairCode,
      )}&hid=${encodeURIComponent(res.data.handoffId)}`;

      setGoogleHandoff({
        handoffId: res.data.handoffId,
        secret: res.data.secret,
        pairCode: res.data.pairCode,
        pairUrl,
        reason,
      });
    },
    [isOnline],
  );

  // Rendu permanent du bouton Google direct intégré à la page (sans ouvrir Chrome)
  useEffect(() => {
    if (!isOnline || !gsiContainerRef.current) {
      setGsiReady(false);
      return;
    }
    let cancelled = false;
    renderGoogleFallbackButton(
      gsiContainerRef.current,
      (serverProfile) => {
        if (!cancelled) {
          onSuccess(serverProfile);
        }
      },
      (msg) => {
        if (!cancelled) setError(msg);
      },
      rememberMe,
    ).then((ok) => {
      if (!cancelled) setGsiReady(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [isOnline, onSuccess, rememberMe]);

  // Surveillance automatique de l'appairage inter-navigateurs
  useEffect(() => {
    if (!googleHandoff || !isOnline) return;
    let active = true;
    const poll = async () => {
      const res = await safeApiFetch<{
        status: 'pending' | 'completed';
        token?: string;
        profile?: Profile;
      }>(
        `/api/auth/google-handoff/status/${encodeURIComponent(
          googleHandoff.handoffId,
        )}?secret=${encodeURIComponent(googleHandoff.secret)}`,
        {requireToken: false},
      );
      if (!active) return;
      if (
        res.ok &&
        res.data?.status === 'completed' &&
        res.data.token &&
        res.data.profile
      ) {
        setMemorySessionToken(res.data.token);
        setCookieSessionActive(true);
        setGoogleHandoff(null);
        onSuccess(res.data.profile);
      }
    };
    const timer = setInterval(poll, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [googleHandoff, isOnline, onSuccess]);

  const handleGoogle = async () => {
    if (!isOnline) {
      setError('Une connexion Internet est nécessaire pour vous connecter.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await signInWithGoogle(rememberMe);
      if (res.type === 'firebase') {
        onSuccess();
      } else if (res.type === 'server') {
        onSuccess(res.profile);
      } else if (res.type === 'use_inpage_gsi') {
        setNotice(res.reason);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Impossible de finaliser la connexion Google.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setError('Impossible de vérifier vos identifiants hors connexion.');
      return;
    }
    setLoading(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'reset') {
        const msg = await resetPassword(email.trim());
        setNotice(msg);
      } else if (mode === 'transfer') {
        const payload =
          transferMethod === 'token'
            ? {
                handoffToken: extractHandoffToken(handoffInput),
                ...(password.trim().length >= 8
                  ? {newPassword: password.trim()}
                  : {}),
                rememberMe,
              }
            : {
                identifier: email.trim(),
                transferCode: transferCode.trim(),
                ...(password.trim().length >= 8
                  ? {newPassword: password.trim()}
                  : {}),
                rememberMe,
              };
        const res = await safeApiFetch<{token: string; profile: Profile}>(
          '/api/account/transfer-vault/redeem',
          {
            method: 'POST',
            requireToken: false,
            body: JSON.stringify(payload),
          },
        );
        if (!res.ok || !res.data?.token || !res.data.profile) {
          throw new Error(
            res.error || 'Code ou jeton de transfert invalide ou déjà utilisé.',
          );
        }
        setMemorySessionToken(res.data.token);
        setCookieSessionActive(true);
        onSuccess(res.data.profile);
      } else if (mode === 'register') {
        if (password.length < 8) {
          throw new Error('Le mot de passe doit contenir au moins 8 caractères.');
        }
        const result = await signUpUnified(
          email.trim(),
          password,
          displayName.trim(),
          rememberMe,
        );
        onSuccess(result.profile);
      } else {
        const result = await signInUnified(email.trim(), password, rememberMe);
        onSuccess(result.profile);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erreur d’authentification.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
              {mode === 'login'
                ? 'Connexion à Weshbien2'
                : mode === 'register'
                  ? 'Créer un compte Weshbien2'
                  : mode === 'transfer'
                    ? 'Transfert par code secret'
                    : 'Mot de passe oublié'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Compte unifié Google &amp; E-mail compatible tous navigateurs
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {(!isOnline || !serverReachable) && (
          <div className="mt-4 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2 text-xs text-amber-700 dark:text-amber-300">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>
                {!isOnline
                  ? 'Connexion Internet absente.'
                  : 'Serveur momentanément indisponible — connexion Google ou consultation locale possible.'}
              </span>
            </div>
            {onOfflineGuestMode && (
              <button
                type="button"
                onClick={onOfflineGuestMode}
                className="w-full min-h-[38px] rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-800 dark:text-amber-200 transition"
              >
                Explorer le fil public hors connexion
              </button>
            )}
          </div>
        )}

        <div className="mt-5 space-y-3">
          {/* Bouton Google Identity Services (FedCM) intégré directement sur le site */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-2">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 text-center">
              Connexion Google directe sur Weshbien2 (sans application externe)
            </div>
            <div ref={gsiContainerRef} className="flex justify-center min-h-[42px]" />
            {!gsiReady && (
              <p className="text-[11px] text-center text-slate-400">
                Chargement du module Google intégré...
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleGoogle}
            disabled={loading || !isOnline}
            className="w-full min-h-[44px] flex items-center justify-center gap-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/90 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white transition disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4 wb-accent-text" />
            <span>Continuer avec Google (sur le site)</span>
          </button>

          {!googleHandoff && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <button
                type="button"
                disabled={!isOnline}
                onClick={() =>
                  void startCrossBrowserGooglePairing(
                    'Optionnel : générez un code de synchronisation pour valider ce compte depuis un autre appareil déjà connecté.',
                  )
                }
                className="inline-flex items-center gap-1 hover:underline wb-accent-text font-medium"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Synchroniser depuis un autre appareil (optionnel)</span>
              </button>
              {isInIframe() && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline text-slate-500"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Plein écran</span>
                </a>
              )}
            </div>
          )}

          {googleHandoff && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                  {googleHandoff.reason}
                </p>
                <button
                  type="button"
                  onClick={() => setGoogleHandoff(null)}
                  className="text-slate-400 hover:text-slate-600 shrink-0"
                  aria-label="Fermer l’assistant Google"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Lien d’appairage multi-appareils :</span>
                  <button
                    type="button"
                    onClick={() =>
                      void startCrossBrowserGooglePairing(googleHandoff.reason)
                    }
                    className="wb-accent-text hover:underline inline-flex items-center gap-1 font-medium"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Actualiser</span>
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    ref={handoffLinkInputRef}
                    type="text"
                    readOnly
                    value={googleHandoff.pairUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="flex-1 min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-mono text-[11px] text-slate-800 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const status = await copyWithFallback(
                        googleHandoff.pairUrl,
                        handoffLinkInputRef.current,
                      );
                      setHandoffCopied(status);
                      setTimeout(() => setHandoffCopied('idle'), 2500);
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    {handoffCopied === 'copied' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {handoffCopied === 'copied'
                        ? 'Copié'
                        : handoffCopied === 'selected'
                          ? 'Sélectionné'
                          : 'Copier'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                <span>
                  Code :{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {googleHandoff.pairCode}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1 wb-accent-text font-medium">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>En attente de validation...</span>
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="relative my-5 flex items-center">
          <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
          <span className="px-3 text-xs text-slate-400">ou par e-mail</span>
          <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Nom ou pseudo affiché
              </label>
              <div className="relative">
                <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  minLength={2}
                  maxLength={50}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex: Camille Martin"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {mode === 'transfer' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTransferMethod('code')}
                className={`min-h-[36px] rounded-xl border text-xs font-semibold ${
                  transferMethod === 'code'
                    ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                Code de transfert
              </button>
              <button
                type="button"
                onClick={() => setTransferMethod('token')}
                className={`min-h-[36px] rounded-xl border text-xs font-semibold ${
                  transferMethod === 'token'
                    ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                Lien / jeton rapide
              </button>
            </div>
          )}

          {(mode !== 'transfer' || transferMethod === 'code') && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {mode === 'transfer' ? 'E-mail ou @pseudo' : 'Adresse e-mail'}
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={mode === 'transfer' ? 'text' : 'email'}
                  required={mode !== 'transfer' || transferMethod === 'code'}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'transfer' ? 'vous@exemple.fr ou @pseudo' : 'vous@exemple.fr'
                  }
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {mode === 'transfer' && transferMethod === 'code' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Code de transfert (usage unique)
              </label>
              <input
                type="text"
                required
                value={transferCode}
                onChange={(e) => setTransferCode(e.target.value)}
                placeholder="WB2-XXXX-XXXX"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 font-mono text-sm text-slate-900 dark:text-slate-100 uppercase"
              />
            </div>
          )}

          {mode === 'transfer' && transferMethod === 'token' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Collez le lien ou jeton généré depuis votre compte
              </label>
              <input
                type="text"
                required
                value={handoffInput}
                onChange={(e) => setHandoffInput(e.target.value)}
                placeholder="wb2t_... ou lien https://.../#transfer=..."
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 font-mono text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {mode === 'transfer'
                  ? 'Nouveau mot de passe (optionnel, 8+ car.)'
                  : 'Mot de passe'}
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required={mode !== 'transfer'}
                  minLength={
                    mode === 'register' || (mode === 'transfer' && password.length > 0)
                      ? 8
                      : undefined
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    mode === 'register'
                      ? '8 caractères minimum'
                      : mode === 'transfer'
                        ? 'Laisser vide pour conserver l’actuel'
                        : 'Votre mot de passe'
                  }
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-10 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Afficher ou masquer le mot de passe"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          )}

          {mode !== 'reset' && (
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Rester connecté après fermeture de l’application</span>
            </label>
          )}

          {error && (
            <p className="text-xs text-rose-500 font-medium">{error}</p>
          )}
          {notice && (
            <p className="text-xs text-emerald-500 font-medium">{notice}</p>
          )}

          <button
            type="submit"
            disabled={loading || !isOnline}
            className="w-full min-h-[46px] rounded-xl wb-accent-bg wb-neon-shadow text-slate-950 font-semibold text-sm transition disabled:opacity-50"
          >
            {loading
              ? 'Connexion en cours...'
              : mode === 'login'
                ? 'Se connecter'
                : mode === 'register'
                  ? 'Créer mon compte'
                  : mode === 'transfer'
                    ? 'Valider le code de transfert'
                    : 'Envoyer le lien de réinitialisation'}
          </button>
        </form>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          {mode === 'login' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setNotice('');
                }}
                className="hover:underline wb-accent-text font-medium"
              >
                S’inscrire
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('transfer');
                  setError('');
                  setNotice('');
                }}
                className="hover:underline wb-accent-text font-medium"
              >
                Code de transfert
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setError('');
                  setNotice('');
                }}
                className="hover:underline"
              >
                Mot de passe oublié ?
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
                setNotice('');
              }}
              className="hover:underline wb-accent-text font-medium"
            >
              Retour à la connexion
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
