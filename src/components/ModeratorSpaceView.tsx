import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {
  getMemoryModeratorToken,
  setMemoryModeratorToken,
  subscribeModeratorSession,
} from '../lib/firebase';
import {formatFrenchDate} from '../lib/imageCompression';
import type {
  AdminLogItem,
  ModerationResultItem,
  Profile,
  ReportItem,
} from '../types';

interface ModeratorSpaceViewProps {
  currentUser: Profile;
  isOnline: boolean;
  onPostRemoved?: () => Promise<void>;
}

interface RecentPostRow {
  id: number;
  authorId: number;
  content: string;
  imageUrl: string;
  visibility: string;
  createdAt: string;
  pseudo: string;
  displayName: string;
}

export const ModeratorSpaceView: React.FC<ModeratorSpaceViewProps> = ({
  currentUser,
  isOnline,
  onPostRemoved,
}) => {
  const isStaffByRole =
    currentUser.role === 'admin' || currentUser.role === 'moderator';

  const [hasCodeToken, setHasCodeToken] = useState(() =>
    Boolean(getMemoryModeratorToken()),
  );
  const [statusLoading, setStatusLoading] = useState(true);
  const [configured, setConfigured] = useState(true);
  const [viaEnv, setViaEnv] = useState(false);

  const [codeInput, setCodeInput] = useState('');
  const [confirmCodeInput, setConfirmCodeInput] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [stats, setStats] = useState({
    users: 0,
    posts: 0,
    photos: 0,
    pendingReports: 0,
  });
  const [users, setUsers] = useState<Profile[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [modResults, setModResults] = useState<ModerationResultItem[]>([]);
  const [recentPosts, setRecentPosts] = useState<RecentPostRow[]>([]);
  const [logs, setLogs] = useState<AdminLogItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  useEffect(() => {
    return subscribeModeratorSession(() => {
      setHasCodeToken(Boolean(getMemoryModeratorToken()));
    });
  }, []);

  const isUnlocked = isStaffByRole || hasCodeToken;

  const loadStatus = useCallback(async () => {
    if (!isOnline) {
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    const res = await safeApiFetch<{
      configured: boolean;
      viaEnv: boolean;
      unlocked: boolean;
    }>('/api/moderator/status', {requireToken: false});
    setStatusLoading(false);
    if (res.ok && res.data) {
      setConfigured(res.data.configured);
      setViaEnv(res.data.viaEnv);
    }
  }, [isOnline]);

  const loadModerationWorkspace = useCallback(async () => {
    if (!isOnline || !isUnlocked || currentUser.id <= 0) return;
    setError('');
    const [overviewRes, recentRes] = await Promise.all([
      safeApiFetch<{
        stats: typeof stats;
        users: Profile[];
        reports: ReportItem[];
        moderationResults: ModerationResultItem[];
        logs: AdminLogItem[];
      }>('/api/admin/overview'),
      safeApiFetch<{posts: RecentPostRow[]}>('/api/moderator/recent-posts'),
    ]);

    if (!overviewRes.ok || !overviewRes.data) {
      if (overviewRes.status === 403) {
        setMemoryModeratorToken(null);
      }
      setError(
        overviewRes.error || 'Code expiré ou serveur indisponible.',
      );
      return;
    }

    setStats(overviewRes.data.stats);
    setUsers(overviewRes.data.users || []);
    setReports(overviewRes.data.reports || []);
    setModResults(overviewRes.data.moderationResults || []);
    setLogs(overviewRes.data.logs || []);
    if (recentRes.ok && recentRes.data?.posts) {
      setRecentPosts(recentRes.data.posts);
    }
  }, [isOnline, isUnlocked, currentUser.id]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (isUnlocked) {
      loadModerationWorkspace();
    }
  }, [isUnlocked, loadModerationWorkspace]);

  const handleSetupFirstCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    const trimmed = codeInput.trim();
    if (trimmed.length < 6) {
      setError('Le code modérateur doit contenir au moins 6 caractères.');
      return;
    }
    if (trimmed !== confirmCodeInput.trim()) {
      setError('Les deux saisies du code ne correspondent pas.');
      return;
    }
    setAuthBusy(true);
    const res = await safeApiFetch<{configured: boolean; modToken: string}>(
      '/api/moderator/setup',
      {
        method: 'POST',
        body: JSON.stringify({code: trimmed}),
      },
    );
    setAuthBusy(false);
    if (!res.ok || !res.data?.modToken) {
      setError(res.error || 'Configuration du code impossible.');
      await loadStatus();
      return;
    }
    setCodeInput('');
    setConfirmCodeInput('');
    setConfigured(true);
    setMemoryModeratorToken(res.data.modToken);
    setInfoMessage('Code modérateur enregistré et espace déverrouillé.');
  };

  const handleUnlockWithCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMessage('');
    if (!codeInput.trim()) {
      setError('Veuillez saisir le code modérateur.');
      return;
    }
    setAuthBusy(true);
    const res = await safeApiFetch<{modToken: string}>('/api/moderator/unlock', {
      method: 'POST',
      body: JSON.stringify({code: codeInput.trim()}),
    });
    setAuthBusy(false);
    if (!res.ok || !res.data?.modToken) {
      setError(res.error || 'Code modérateur incorrect.');
      return;
    }
    setCodeInput('');
    setMemoryModeratorToken(res.data.modToken);
  };

  const handleAnalyzeWithLia = async (reportId: number) => {
    setAnalyzingId(reportId);
    setError('');
    const res = await safeApiFetch(`/api/lia/analyze/${reportId}`, {
      method: 'POST',
    });
    setAnalyzingId(null);
    if (!res.ok) {
      setError(res.error || 'Analyse Lia impossible.');
      return;
    }
    await loadModerationWorkspace();
  };

  const handleDecision = async (
    resultId: number,
    decision: 'approved_keep' | 'removed' | 'warned' | 'suspended',
  ) => {
    const res = await safeApiFetch(`/api/admin/moderation/${resultId}/decide`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        note: `Validation humaine par @${currentUser.pseudo}`,
      }),
    });
    if (res.ok) {
      await loadModerationWorkspace();
      if (onPostRemoved) await onPostRemoved();
    } else {
      setError(res.error || 'Décision non enregistrée.');
    }
  };

  const handleDeleteRecentPost = async (postId: number) => {
    const res = await safeApiFetch(`/api/posts/${postId}`, {method: 'DELETE'});
    if (res.ok) {
      setRecentPosts((prev) => prev.filter((p) => p.id !== postId));
      if (onPostRemoved) await onPostRemoved();
    } else {
      setError(res.error || 'Suppression impossible.');
    }
  };

  const handleUserUpdate = async (
    userId: number,
    payload: {role?: string; status?: string},
  ) => {
    const res = await safeApiFetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await loadModerationWorkspace();
    } else {
      setError(res.error || 'Modification réservée à l’administrateur.');
    }
  };

  if (currentUser.id <= 0) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
        <Lock className="h-8 w-8 text-amber-500 mx-auto" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Connexion requise
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Connectez-vous avec votre compte Weshbien2 avant de saisir le code
          d’accès modérateur.
        </p>
      </div>
    );
  }

  // Portail verrouillé par code
  if (!isUnlocked) {
    return (
      <div className="max-w-lg mx-auto wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl wb-accent-soft flex items-center justify-center">
            <ShieldCheck className="h-6 w-6 wb-accent-text" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Espace Modérateur
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {statusLoading
                ? 'Vérification de la sécurité serveur...'
                : configured
                  ? 'Saisissez le code d’accès modérateur pour ouvrir les outils.'
                  : 'Configuration initiale : définissez le premier code d’accès modérateur.'}
            </p>
          </div>
        </div>

        {!isOnline && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-600 dark:text-amber-300">
            Connexion Internet requise pour vérifier le code modérateur sur le
            serveur.
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500 font-medium">
            {error}
          </div>
        )}

        {!statusLoading && (
          <form
            onSubmit={configured ? handleUnlockWithCode : handleSetupFirstCode}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {configured
                  ? 'Code d’accès modérateur'
                  : 'Choisir le code d’accès modérateur (6 caractères min.)'}
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  autoComplete="off"
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {!configured && (
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Confirmer le code
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={confirmCodeInput}
                    onChange={(e) => setConfirmCodeInput(e.target.value)}
                    autoComplete="off"
                    placeholder="••••••••"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy || !isOnline}
              className="w-full min-h-[44px] rounded-xl wb-accent-bg text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Unlock className="h-4 w-4" />
              <span>
                {authBusy
                  ? 'Vérification...'
                  : configured
                    ? 'Déverrouiller l’espace modérateur'
                    : 'Enregistrer et ouvrir l’espace'}
              </span>
            </button>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {viaEnv
                ? 'Le code actif est vérifié de manière sécurisée côté serveur via MODERATOR_ACCESS_CODE.'
                : 'Le code est haché côté serveur et la session modérateur reste uniquement en mémoire vive.'}
            </p>
          </form>
        )}
      </div>
    );
  }

  const filteredUsers = users.filter(
    (u) =>
      !userSearch.trim() ||
      u.pseudo.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.displayName.toLowerCase().includes(userSearch.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 wb-accent-text" />
            <span>Espace Modérateur &amp; Lia</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Session autorisée ({isStaffByRole ? 'Rôle officiel' : 'Code d’accès vérifié'}) · Toutes les décisions restent validées par un humain.
          </p>
        </div>

        {hasCodeToken && (
          <button
            type="button"
            onClick={() => {
              setMemoryModeratorToken(null);
              setInfoMessage('');
            }}
            className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-rose-500 inline-flex items-center gap-1.5"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>Verrouiller l’espace</span>
          </button>
        )}
      </div>

      {infoMessage && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-500 font-medium">
          {infoMessage}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500 font-medium">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500">Membres inscrits</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.users}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500">Publications</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.posts}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500">Photos</div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
            {stats.photos}
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs text-slate-500">Signalements en attente</div>
          <div className="text-2xl font-bold wb-accent-text mt-1 tabular-nums">
            {stats.pendingReports}
          </div>
        </div>
      </div>

      {/* File de signalements & Lia */}
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Bot className="h-4 w-4 wb-accent-text" />
          <span>File de modération &amp; analyses de Lia</span>
        </div>

        {reports.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aucun signalement enregistré pour le moment.
          </p>
        ) : (
          <div className="space-y-4">
            {reports.map((rep) => {
              const analyses = modResults.filter((m) => m.reportId === rep.id);
              return (
                <div
                  key={rep.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-white">
                        Signalement #{rep.id} · {rep.targetType} #{rep.targetId}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        Motif : {rep.reason} · Statut : {rep.status} ·{' '}
                        {formatFrenchDate(rep.createdAt)}
                      </div>
                      {rep.details && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                          {rep.details}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={analyzingId === rep.id}
                      onClick={() => handleAnalyzeWithLia(rep.id)}
                      className="min-h-[40px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Bot className="h-4 w-4" />
                      <span>
                        {analyzingId === rep.id
                          ? 'Analyse Lia en cours...'
                          : 'Analyser avec Lia'}
                      </span>
                    </button>
                  </div>

                  {analyses.map((an) => (
                    <div
                      key={an.id}
                      className="rounded-xl bg-slate-50 dark:bg-slate-900/80 p-4 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          Analyse Lia #{an.id} ·{' '}
                          {an.analysisStatus === 'unavailable'
                            ? 'Description indisponible'
                            : 'Disponible'}
                        </span>
                        <span className="text-slate-500">
                          {formatFrenchDate(an.analyzedAt)}
                        </span>
                      </div>

                      <p className="text-slate-700 dark:text-slate-200">
                        {an.visualDescription}
                      </p>

                      {an.visibleElements.length > 0 && (
                        <div>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Éléments visibles :
                          </span>{' '}
                          <span className="text-slate-600 dark:text-slate-300">
                            {an.visibleElements.join(' · ')}
                          </span>
                        </div>
                      )}

                      {an.elementsToVerify.length > 0 && (
                        <div className="flex items-start gap-1.5 text-amber-600 dark:text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>
                            À vérifier : {an.elementsToVerify.join(' · ')}
                          </span>
                        </div>
                      )}

                      <div className="text-slate-500 dark:text-slate-400">
                        Prudence : {an.confidenceNote} · Suggestion :{' '}
                        {an.recommendedAction}
                      </div>

                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          Décision humaine : {an.humanDecision}
                        </span>
                        {an.humanDecision === 'pending' && (
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleDecision(an.id, 'approved_keep')
                              }
                              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                              <span>Conserver</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDecision(an.id, 'removed')}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white inline-flex items-center gap-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Retirer le contenu</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modération directe des publications récentes */}
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Modération directe des publications récentes
        </h3>
        {recentPosts.length === 0 ? (
          <p className="text-xs text-slate-500">Aucune publication récente.</p>
        ) : (
          <div className="space-y-2.5">
            {recentPosts.slice(0, 10).map((post) => (
              <div
                key={post.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {post.displayName}{' '}
                    <span className="text-slate-500 font-normal">
                      @{post.pseudo} · #{post.id}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {post.content}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteRecentPost(post.id)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/10 border border-rose-500/30 text-rose-500 font-semibold hover:bg-rose-600 hover:text-white transition shrink-0 inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Retirer</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Membres */}
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Annuaire de modération des membres
          </h3>
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filtrer par pseudo..."
              className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Membre</th>
                <th className="py-2 pr-3">Rôle</th>
                <th className="py-2 pr-3">Statut</th>
                {currentUser.role === 'admin' && (
                  <th className="py-2">Actions admin</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {u.displayName}
                    </div>
                    <div className="text-slate-500">@{u.pseudo}</div>
                  </td>
                  <td className="py-2.5 pr-3">{u.role}</td>
                  <td className="py-2.5 pr-3">{u.status}</td>
                  {currentUser.role === 'admin' && u.id !== currentUser.id && (
                    <td className="py-2.5 flex flex-wrap gap-2">
                      <select
                        value={u.role}
                        onChange={(e) =>
                          handleUserUpdate(u.id, {role: e.target.value})
                        }
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1"
                      >
                        <option value="member">member</option>
                        <option value="moderator">moderator</option>
                        <option value="admin">admin</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handleUserUpdate(u.id, {
                            status:
                              u.status === 'active' ? 'suspended' : 'active',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700"
                      >
                        {u.status === 'active' ? 'Suspendre' : 'Réactiver'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Journaux */}
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Journaux de modération récents
        </h3>
        {logs.length === 0 ? (
          <p className="text-xs text-slate-500">Aucun événement journalisé.</p>
        ) : (
          <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {logs.slice(0, 15).map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800/60 last:border-0"
              >
                <span>
                  <strong className="text-slate-900 dark:text-white">
                    {l.action}
                  </strong>{' '}
                  · {l.details}
                </span>
                <span className="text-slate-500 tabular-nums">
                  {formatFrenchDate(l.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
