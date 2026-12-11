import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Clock,
  MessageCircle,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  User,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {formatLastSeen} from '../lib/imageCompression';
import type {Profile} from '../types';
import {Avatar} from './Avatar';

interface MemberDirectoryItem {
  id: number;
  pseudo: string;
  displayName: string;
  bio?: string;
  moodText?: string;
  avatarUrl?: string;
  isOnline: boolean;
  lastSeenAt?: string;
}

interface OnlineMembersViewProps {
  currentUser: Profile;
  isOnline: boolean;
  onViewProfile: (pseudo: string) => void;
  onStartChat: (profileId: number) => void;
}

export const OnlineMembersView: React.FC<OnlineMembersViewProps> = ({
  currentUser,
  isOnline,
  onViewProfile,
  onStartChat,
}) => {
  const [members, setMembers] = useState<MemberDirectoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'online' | 'recent'>('all');
  const [query, setQuery] = useState('');

  const loadDirectory = useCallback(async () => {
    if (!isOnline) return;
    setLoading(true);
    const [profilesRes, presenceRes] = await Promise.all([
      safeApiFetch<{profiles: MemberDirectoryItem[]}>('/api/profiles'),
      safeApiFetch<{
        onlineMembers: MemberDirectoryItem[];
        recentMembers: MemberDirectoryItem[];
      }>('/api/presence'),
    ]);

    const merged = new Map<number, MemberDirectoryItem>();
    for (const m of profilesRes.data?.profiles || []) {
      merged.set(m.id, m);
    }
    for (const m of presenceRes.data?.recentMembers || []) {
      const existing = merged.get(m.id);
      merged.set(m.id, existing ? {...existing, ...m} : m);
    }
    setMembers(Array.from(merged.values()));
    setLoading(false);
  }, [isOnline]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const sortedAndFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members
      .filter((m) => {
        if (filter === 'online' && !m.isOnline) return false;
        if (filter === 'recent' && m.isOnline) return false;
        if (!q) return true;
        return (
          m.pseudo.toLowerCase().includes(q) ||
          m.displayName.toLowerCase().includes(q) ||
          (m.moodText || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        const tsA = a.lastSeenAt ? new Date(a.lastSeenAt).getTime() : 0;
        const tsB = b.lastSeenAt ? new Date(b.lastSeenAt).getTime() : 0;
        return tsB - tsA;
      });
  }, [members, filter, query]);

  const onlineCount = members.filter((m) => m.isOnline).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
            <Radio className="h-5 w-5 text-emerald-500 animate-pulse" />
            <span>Membres en ligne &amp; activité</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Consultez en direct qui est connecté maintenant ou en ligne il y a
            quelques instants.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDirectory()}
          disabled={!isOnline || loading}
          className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualiser</span>
        </button>
      </div>

      <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              {id: 'all' as const, label: `Tous (${members.length})`},
              {id: 'online' as const, label: `En ligne (${onlineCount})`},
              {
                id: 'recent' as const,
                label: `Vus récemment (${Math.max(0, members.length - onlineCount)})`,
              },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition ${
                  filter === item.id
                    ? 'wb-accent-bg text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrer par nom ou @pseudo..."
              className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {sortedAndFiltered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          Aucun compte trouvé dans cette sélection pour le moment.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {sortedAndFiltered.map((member) => {
            const isSelf = member.id === currentUser.id;
            return (
              <div
                key={member.id}
                className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => onViewProfile(member.pseudo)}
                    className="shrink-0"
                  >
                    <Avatar
                      src={member.avatarUrl}
                      name={member.displayName}
                      size="md"
                      isOnline={member.isOnline}
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onViewProfile(member.pseudo)}
                        className="text-sm font-bold text-slate-900 dark:text-white hover:underline truncate"
                      >
                        {member.displayName}
                      </button>
                      {isSelf && (
                        <span className="text-[10px] font-semibold wb-accent-text wb-accent-soft px-2 py-0.5 rounded-md">
                          Vous
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">@{member.pseudo}</div>
                    <div
                      className={`mt-1 text-xs inline-flex items-center gap-1 ${
                        member.isOnline
                          ? 'text-emerald-500 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>
                        {formatLastSeen(member.isOnline, member.lastSeenAt)}
                      </span>
                    </div>
                    {member.moodText && (
                      <div className="mt-1.5 text-xs wb-accent-text inline-flex items-center gap-1 truncate max-w-full">
                        <Sparkles className="h-3 w-3 shrink-0" />
                        <span className="truncate">{member.moodText}</span>
                      </div>
                    )}
                    {member.bio && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {member.bio}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <button
                    type="button"
                    onClick={() => onViewProfile(member.pseudo)}
                    className="flex-1 min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <User className="h-3.5 w-3.5" />
                    <span>Voir profil</span>
                  </button>
                  {!isSelf && currentUser.id > 0 && (
                    <button
                      type="button"
                      onClick={() => onStartChat(member.id)}
                      className="flex-1 min-h-[36px] px-3 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>Écrire</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
