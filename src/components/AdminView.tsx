import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Search,
  Shield,
  Trash2,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {formatFrenchDate, formatLastSeen} from '../lib/imageCompression';
import type {
  AdminLogItem,
  ModerationResultItem,
  Profile,
  ReportItem,
} from '../types';

interface AdminViewProps {
  currentUser: Profile;
  isOnline: boolean;
}

export const AdminView: React.FC<AdminViewProps> = ({currentUser, isOnline}) => {
  const [stats, setStats] = useState({
    users: 0,
    posts: 0,
    photos: 0,
    pendingReports: 0,
  });
  const [users, setUsers] = useState<Profile[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [modResults, setModResults] = useState<ModerationResultItem[]>([]);
  const [logs, setLogs] = useState<AdminLogItem[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const loadOverview = async () => {
    if (!isOnline) return;
    setError('');
    const res = await safeApiFetch<{
      stats: typeof stats;
      users: Profile[];
      reports: ReportItem[];
      moderationResults: ModerationResultItem[];
      logs: AdminLogItem[];
    }>('/api/admin/overview');
    if (!res.ok || !res.data) {
      setError(res.error || 'Accès refusé ou serveur indisponible.');
      return;
    }
    setStats(res.data.stats);
    setUsers(res.data.users || []);
    setReports(res.data.reports || []);
    setModResults(res.data.moderationResults || []);
    setLogs(res.data.logs || []);
  };

  useEffect(() => {
    loadOverview();
  }, [isOnline]);

  const handleAnalyzeWithLia = async (reportId: number) => {
    setAnalyzingId(reportId);
    setError('');
    const res = await safeApiFetch(`/api/lia/analyze/${reportId}`, {
      method: 'POST',
    });
    setAnalyzingId(null);
    if (!res.ok) {
      setError(res.error || 'Analyse impossible.');
      return;
    }
    await loadOverview();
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
      await loadOverview();
    } else {
      setError(res.error || 'Décision non enregistrée.');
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
      await loadOverview();
    } else {
      setError(res.error || 'Modification impossible.');
    }
  };

  if (currentUser.role !== 'admin' && currentUser.role !== 'moderator') {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center">
        <Shield className="h-8 w-8 text-rose-500 mx-auto mb-2" />
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Accès réservé aux administrateurs et modérateurs autorisés.
        </p>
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
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
          Administration &amp; Modération Lia
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Vérification stricte côté serveur · Toutes les décisions importantes
          sont validées par un modérateur humain.
        </p>
      </div>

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

      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Bot className="h-4 w-4 wb-accent-text" />
          <span>File de modération &amp; analyses historiques de Lia</span>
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

      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Gestion des membres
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
                  <th className="py-2">Actions</th>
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
                    <div className="text-slate-500">
                      @{u.pseudo} ·{' '}
                      <span className={u.isOnline ? 'text-emerald-500 font-medium' : ''}>
                        {formatLastSeen(u.isOnline, u.lastSeenAt)}
                      </span>
                    </div>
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

      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Journaux d’administration récents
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
