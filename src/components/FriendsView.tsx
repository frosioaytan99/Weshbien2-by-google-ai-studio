import React, {useCallback, useEffect, useState} from 'react';
import {
  Ban,
  Check,
  Clock,
  MessageCircle,
  Radio,
  RefreshCw,
  Search,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {formatLastSeen} from '../lib/imageCompression';
import type {Profile} from '../types';
import {Avatar} from './Avatar';

interface PresenceMember {
  id: number;
  pseudo: string;
  displayName: string;
  avatarUrl: string;
  isOnline: boolean;
  lastSeenAt: string;
  moodText?: string;
}

interface FriendSummary {
  friendshipId: number;
  profile: {
    id: number;
    pseudo: string;
    displayName: string;
    avatarUrl: string;
    isOnline?: boolean;
    lastSeenAt?: string;
  };
}

interface FriendsViewProps {
  currentUser: Profile;
  friendsData: {
    friends: FriendSummary[];
    incomingRequests: FriendSummary[];
    outgoingRequests: FriendSummary[];
    blocked: Array<{
      id: number;
      pseudo: string;
      displayName: string;
      avatarUrl: string;
    }>;
  };
  isOnline: boolean;
  onRefresh: () => Promise<void>;
  onViewProfile: (pseudo: string) => void;
  onStartChat: (profileId: number) => void;
}

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentUser,
  friendsData,
  isOnline,
  onRefresh,
  onViewProfile,
  onStartChat,
}) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [notice, setNotice] = useState('');
  const [presenceMembers, setPresenceMembers] = useState<PresenceMember[]>([]);
  const [loadingPresence, setLoadingPresence] = useState(false);

  const loadPresence = useCallback(async () => {
    if (!isOnline) return;
    setLoadingPresence(true);
    const res = await safeApiFetch<{
      onlineMembers: PresenceMember[];
      recentMembers: PresenceMember[];
    }>('/api/presence', {requireToken: false});
    setLoadingPresence(false);
    if (res.ok && res.data?.recentMembers) {
      setPresenceMembers(
        res.data.recentMembers.filter((m) => m.id !== currentUser.id),
      );
    }
  }, [isOnline, currentUser.id]);

  useEffect(() => {
    loadPresence();
  }, [loadPresence]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;
    setSearching(true);
    setNotice('');
    const res = await safeApiFetch<{profiles?: Profile[]}>(
      `/api/profiles?q=${encodeURIComponent(query.trim())}`,
    );
    setSearching(false);
    if (!res.ok) {
      setNotice(res.error || 'Recherche indisponible.');
      return;
    }
    setResults(
      (res.data?.profiles || []).filter((p) => p.id !== currentUser.id),
    );
  };

  const handleAddFriend = async (targetId: number) => {
    setNotice('');
    const res = await safeApiFetch('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({targetId}),
    });
    if (!res.ok) {
      setNotice(res.error || 'Action impossible.');
    } else {
      setNotice('Demande d’amitié envoyée.');
      await onRefresh();
    }
  };

  const handleRespond = async (
    friendshipId: number,
    action: 'accept' | 'reject',
  ) => {
    const res = await safeApiFetch(`/api/friends/${friendshipId}/respond`, {
      method: 'POST',
      body: JSON.stringify({action}),
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const handleRemoveFriend = async (friendshipId: number) => {
    const res = await safeApiFetch(`/api/friends/${friendshipId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const handleBlock = async (targetId: number) => {
    const res = await safeApiFetch('/api/blocks', {
      method: 'POST',
      body: JSON.stringify({targetId}),
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const handleUnblock = async (targetId: number) => {
    const res = await safeApiFetch(`/api/blocks/${targetId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const friendIds = new Set(friendsData.friends.map((f) => f.profile.id));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
          Membres &amp; Amis
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Recherchez par pseudo unique, gérez vos demandes et contrôlez les
          membres bloqués.
        </p>
      </div>

      <form
        onSubmit={handleSearch}
        className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un membre par @pseudo ou nom..."
            className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-10 pr-3 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          disabled={!isOnline || searching}
          className="min-h-[44px] px-5 rounded-xl wb-accent-bg text-slate-950 text-sm font-semibold shrink-0 disabled:opacity-50"
        >
          {searching ? 'Recherche...' : 'Rechercher'}
        </button>
      </form>

      {notice && (
        <p className="text-xs font-medium wb-accent-text">{notice}</p>
      )}

      {results.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Résultats ({results.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {results.map((member) => (
              <div
                key={member.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(member.pseudo)}
                  className="flex items-center gap-3 text-left"
                >
                  <Avatar
                    src={member.avatarUrl}
                    name={member.displayName}
                    size="md"
                    isOnline={member.isOnline}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {member.displayName}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span>@{member.pseudo}</span>
                      <span>·</span>
                      <span
                        className={
                          member.isOnline ? 'text-emerald-500 font-medium' : ''
                        }
                      >
                        {formatLastSeen(member.isOnline, member.lastSeenAt)}
                      </span>
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartChat(member.id)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Message</span>
                  </button>
                  {!friendIds.has(member.id) && (
                    <button
                      type="button"
                      onClick={() => handleAddFriend(member.id)}
                      className="min-h-[38px] px-3 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>Ajouter</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleBlock(member.id)}
                    title="Bloquer"
                    className="min-h-[38px] px-2.5 rounded-xl text-rose-500 hover:bg-rose-500/10 text-xs"
                  >
                    <Ban className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {friendsData.incomingRequests.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Demandes d’amitié reçues ({friendsData.incomingRequests.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {friendsData.incomingRequests.map((req) => (
              <div
                key={req.friendshipId}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <Avatar
                    src={req.profile.avatarUrl}
                    name={req.profile.displayName}
                    size="md"
                    isOnline={req.profile.isOnline}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {req.profile.displayName}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span>@{req.profile.pseudo}</span>
                      <span>·</span>
                      <span
                        className={
                          req.profile.isOnline
                            ? 'text-emerald-500 font-medium'
                            : ''
                        }
                      >
                        {formatLastSeen(
                          req.profile.isOnline,
                          req.profile.lastSeenAt,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRespond(req.friendshipId, 'accept')}
                    className="min-h-[38px] px-3 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Accepter</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(req.friendshipId, 'reject')}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Refuser</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
            <Radio className="h-4 w-4 text-emerald-500" />
            <span>
              En ligne maintenant (
              {presenceMembers.filter((m) => m.isOnline).length}) &amp;
              dernières connexions
            </span>
          </h3>
          <button
            type="button"
            onClick={loadPresence}
            disabled={!isOnline || loadingPresence}
            className="text-xs wb-accent-text hover:underline inline-flex items-center gap-1 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingPresence ? 'animate-spin' : ''}`}
            />
            <span>Actualiser</span>
          </button>
        </div>

        {presenceMembers.length === 0 ? (
          <p className="text-xs text-slate-500">
            Aucun autre membre actif répertorié pour le moment.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {presenceMembers.slice(0, 15).map((m) => (
              <div
                key={m.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(m.pseudo)}
                  className="flex items-center gap-3 text-left min-w-0"
                >
                  <Avatar
                    src={m.avatarUrl}
                    name={m.displayName}
                    size="sm"
                    isOnline={m.isOnline}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {m.displayName}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        @{m.pseudo}
                      </span>
                    </div>
                    <div className="text-xs flex items-center gap-1 text-slate-500 dark:text-slate-400">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span
                        className={
                          m.isOnline ? 'text-emerald-500 font-semibold' : ''
                        }
                      >
                        {formatLastSeen(m.isOnline, m.lastSeenAt)}
                      </span>
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onStartChat(m.id)}
                  className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Écrire</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Mes amis ({friendsData.friends.length})
        </h3>
        {friendsData.friends.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aucun ami pour le moment. Utilisez la recherche ci-dessus pour
            retrouver vos connaissances.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {friendsData.friends.map((f) => (
              <div
                key={f.friendshipId}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(f.profile.pseudo)}
                  className="flex items-center gap-3 text-left"
                >
                  <Avatar
                    src={f.profile.avatarUrl}
                    name={f.profile.displayName}
                    size="md"
                    isOnline={f.profile.isOnline}
                  />
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {f.profile.displayName}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5">
                      <span>@{f.profile.pseudo}</span>
                      <span>·</span>
                      <span
                        className={
                          f.profile.isOnline ? 'text-emerald-500 font-medium' : ''
                        }
                      >
                        {formatLastSeen(f.profile.isOnline, f.profile.lastSeenAt)}
                      </span>
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartChat(f.profile.id)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Écrire</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveFriend(f.friendshipId)}
                    title="Retirer de la liste d’amis"
                    className="min-h-[38px] px-3 rounded-xl text-xs text-slate-500 hover:text-rose-500 inline-flex items-center gap-1"
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                    <span>Retirer</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {friendsData.blocked.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Membres bloqués ({friendsData.blocked.length})
          </h3>
          <div className="space-y-2">
            {friendsData.blocked.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between text-sm py-1.5"
              >
                <span className="text-slate-700 dark:text-slate-300">
                  {b.displayName} (@{b.pseudo})
                </span>
                <button
                  type="button"
                  onClick={() => handleUnblock(b.id)}
                  className="text-xs wb-accent-text hover:underline font-medium"
                >
                  Débloquer
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
