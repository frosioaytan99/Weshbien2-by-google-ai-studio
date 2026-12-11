import React, {useEffect, useMemo, useState} from 'react';
import {Images, MessageSquareText, Search, User, X} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import type {AlbumItem, PostItem, Profile, QuestionItem} from '../types';
import {Avatar} from './Avatar';

interface GlobalSearchModalProps {
  posts: PostItem[];
  questions: QuestionItem[];
  albums: AlbumItem[];
  isOnline: boolean;
  serverReachable: boolean;
  onClose: () => void;
  onNavigateTab: (tab: 'feed' | 'discussions' | 'albums' | 'profile') => void;
  onViewProfile: (pseudo: string) => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  posts,
  questions,
  albums,
  isOnline,
  serverReachable,
  onClose,
  onNavigateTab,
  onViewProfile,
}) => {
  const [query, setQuery] = useState('');
  const [memberResults, setMemberResults] = useState<Profile[]>([]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || !isOnline || !serverReachable) {
      setMemberResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      const res = await safeApiFetch<{profiles?: Profile[]}>(
        `/api/profiles?q=${encodeURIComponent(q)}`,
        {requireToken: false, timeoutMs: 4000},
      );
      if (res.ok && res.data?.profiles) {
        setMemberResults(res.data.profiles.slice(0, 5));
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, isOnline, serverReachable]);

  const qLower = query.trim().toLowerCase();

  const matchedPosts = useMemo(() => {
    if (!qLower) return [];
    return posts
      .filter(
        (p) =>
          p.content.toLowerCase().includes(qLower) ||
          (p.author?.displayName || '').toLowerCase().includes(qLower) ||
          (p.author?.pseudo || '').toLowerCase().includes(qLower),
      )
      .slice(0, 4);
  }, [posts, qLower]);

  const matchedQuestions = useMemo(() => {
    if (!qLower) return [];
    return questions
      .filter(
        (q) =>
          q.title.toLowerCase().includes(qLower) ||
          q.body.toLowerCase().includes(qLower) ||
          q.category.toLowerCase().includes(qLower),
      )
      .slice(0, 4);
  }, [questions, qLower]);

  const matchedAlbums = useMemo(() => {
    if (!qLower) return [];
    return albums
      .filter(
        (a) =>
          a.title.toLowerCase().includes(qLower) ||
          a.description.toLowerCase().includes(qLower),
      )
      .slice(0, 4);
  }, [albums, qLower]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-start justify-center pt-16 px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="h-4 w-4 wb-accent-text shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher membres, publications, discussions, albums..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 focus:outline-none min-h-[36px]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la recherche"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4 space-y-4">
          {!qLower ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
              Tapez un mot-clé ou un @pseudo pour filtrer instantanément vos
              données locales et les profils en ligne.
            </p>
          ) : memberResults.length === 0 &&
            matchedPosts.length === 0 &&
            matchedQuestions.length === 0 &&
            matchedAlbums.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
              Aucun résultat trouvé pour « {query.trim()} ».
            </p>
          ) : (
            <>
              {memberResults.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Membres
                  </div>
                  {memberResults.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onViewProfile(m.pseudo);
                        onClose();
                      }}
                      className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 text-left transition"
                    >
                      <Avatar
                        src={m.avatarUrl}
                        name={m.displayName}
                        size="sm"
                        isOnline={m.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {m.displayName}
                        </div>
                        <div className="text-xs text-slate-500">
                          @{m.pseudo}
                        </div>
                      </div>
                      <User className="h-3.5 w-3.5 text-slate-400 ml-auto" />
                    </button>
                  ))}
                </div>
              )}

              {matchedPosts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Publications
                  </div>
                  {matchedPosts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onNavigateTab('feed');
                        onClose();
                      }}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {p.author?.displayName || 'Membre'} (@
                        {p.author?.pseudo || 'membre'})
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mt-0.5">
                        {p.content}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {matchedQuestions.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Discussions
                  </div>
                  {matchedQuestions.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        onNavigateTab('discussions');
                        onClose();
                      }}
                      className="w-full flex items-center gap-2.5 text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition"
                    >
                      <MessageSquareText className="h-4 w-4 wb-accent-text shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {q.title}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {q.category}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {matchedAlbums.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Albums
                  </div>
                  {matchedAlbums.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onNavigateTab('albums');
                        onClose();
                      }}
                      className="w-full flex items-center gap-2.5 text-left p-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/70 transition"
                    >
                      <Images className="h-4 w-4 wb-accent-text shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {a.title}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
