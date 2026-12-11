import React, {useMemo} from 'react';
import {
  BarChart3,
  Compass,
  Flame,
  FolderOpen,
  Hash,
  Images,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Radio,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react';
import {formatFrenchDate, formatLastSeen} from '../lib/imageCompression';
import type {AlbumItem, PhotoItem, PostItem, QuestionItem} from '../types';
import {Avatar} from './Avatar';

interface DiscoverMember {
  id: number;
  pseudo: string;
  displayName: string;
  avatarUrl?: string;
  isOnline?: boolean;
  lastSeenAt?: string;
}

interface DiscoverViewProps {
  posts: PostItem[];
  questions: QuestionItem[];
  albums: AlbumItem[];
  photos: PhotoItem[];
  recentMembers: DiscoverMember[];
  onViewProfile: (pseudo: string) => void;
  onStartChat: (profileId: number) => void;
  onNavigateTarget: (targetId: string) => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  posts,
  questions,
  albums,
  photos,
  recentMembers,
  onViewProfile,
  onStartChat,
  onNavigateTarget,
}) => {
  const trendingHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      const matches = post.content.match(/#[a-zA-ZÀ-ÿ0-9_-]{2,28}/g) || [];
      for (const raw of matches) {
        const tag = raw.toLowerCase();
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [posts]);

  const popularPosts = useMemo(
    () =>
      [...posts]
        .sort(
          (a, b) =>
            b.reactions.length +
            b.comments.length -
            (a.reactions.length + a.comments.length),
        )
        .slice(0, 4),
    [posts],
  );

  const activePolls = useMemo(
    () =>
      posts
        .filter((p) => Array.isArray(p.pollOptions) && p.pollOptions.length >= 2)
        .slice(0, 3),
    [posts],
  );

  const shortcuts = [
    {id: 'online', label: 'En ligne maintenant', Icon: Radio},
    {id: 'feed-polls', label: 'Sondages', Icon: BarChart3},
    {id: 'feed-photos', label: 'Photos du fil', Icon: Images},
    {id: 'studio', label: 'Studio Images IA', Icon: Wand2},
    {id: 'discussions', label: 'Discussions', Icon: MessageSquareText},
    {id: 'messages', label: 'Messagerie', Icon: MessageCircle},
    {id: 'maps', label: 'Carte & Lieux', Icon: MapPin},
    {id: 'workspace-drive', label: 'Google Workspace', Icon: FolderOpen},
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
            <Compass className="h-5 w-5 wb-accent-text" />
            <span>Découvrir la communauté</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Tendances, membres actifs en ligne, sondages, albums photos et
            raccourcis directs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTarget('online')}
          className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Radio className="h-3.5 w-3.5" />
          <span>Voir les membres en ligne</span>
        </button>
      </div>

      {/* Raccourcis rapides */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {shortcuts.map(({id, label, Icon}) => (
          <button
            key={id}
            type="button"
            onClick={() => onNavigateTarget(id)}
            className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 hover:border-cyan-500/50 p-3.5 text-left flex items-center gap-2.5 transition"
          >
            <div className="h-9 w-9 rounded-xl wb-accent-soft flex items-center justify-center shrink-0">
              <Icon className="h-4 w-4 wb-accent-text" />
            </div>
            <span className="text-xs font-semibold text-slate-900 dark:text-white leading-snug">
              {label}
            </span>
          </button>
        ))}
      </div>

      {/* Membres actifs & Dernières connexions */}
      <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
            <Users className="h-4 w-4 wb-accent-text" />
            <span>Membres en ligne &amp; activité récente</span>
          </h3>
          <button
            type="button"
            onClick={() => onNavigateTarget('online')}
            className="text-xs wb-accent-text hover:underline font-medium"
          >
            Tout afficher
          </button>
        </div>

        {recentMembers.length === 0 ? (
          <p className="text-xs text-slate-500">
            Aucun autre membre répertorié pour le moment.
          </p>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentMembers.slice(0, 6).map((m) => (
              <div
                key={m.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => onViewProfile(m.pseudo)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar
                    src={m.avatarUrl}
                    name={m.displayName}
                    size="sm"
                    isOnline={m.isOnline}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {m.displayName}
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        m.isOnline ? 'text-emerald-500 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {formatLastSeen(m.isOnline, m.lastSeenAt)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onStartChat(m.id)}
                  title="Envoyer un message"
                  className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-cyan-400 shrink-0"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hashtags tendances */}
      {trendingHashtags.length > 0 && (
        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
            <Hash className="h-4 w-4 wb-accent-text" />
            <span>Sujets &amp; #Hashtags tendances</span>
          </h3>
          <div className="flex flex-wrap gap-2">
            {trendingHashtags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => onNavigateTarget('feed')}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-cyan-500/60"
              >
                <span className="wb-accent-text font-semibold">{tag}</span>{' '}
                <span className="text-slate-400">({count})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Publications populaires */}
        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <Flame className="h-4 w-4 wb-accent-text" />
              <span>Moments populaires</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTarget('feed')}
              className="text-xs wb-accent-text hover:underline"
            >
              Ouvrir le fil
            </button>
          </div>
          {popularPosts.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucune publication disponible pour l’instant.
            </p>
          ) : (
            <div className="space-y-3">
              {popularPosts.map((post) => (
                <div
                  key={post.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onViewProfile(post.author?.pseudo || 'membre')
                      }
                      className="font-semibold text-slate-900 dark:text-white hover:underline truncate"
                    >
                      {post.author?.displayName || 'Membre'} (@
                      {post.author?.pseudo || 'membre'})
                    </button>
                    <span
                      className={
                        post.author?.isOnline
                          ? 'text-emerald-500 font-medium shrink-0'
                          : 'text-slate-400 shrink-0'
                      }
                    >
                      {formatLastSeen(
                        post.author?.isOnline,
                        post.author?.lastSeenAt,
                      )}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">
                    {post.content}
                  </p>
                  <div className="text-[11px] text-slate-400">
                    {post.reactions.length} réaction(s) · {post.comments.length}{' '}
                    commentaire(s)
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sondages & Discussions */}
        <div className="space-y-6">
          <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <BarChart3 className="h-4 w-4 wb-accent-text" />
                <span>Sondages ouverts ({activePolls.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTarget('feed-polls')}
                className="text-xs wb-accent-text hover:underline"
              >
                Voter
              </button>
            </div>
            {activePolls.length === 0 ? (
              <p className="text-xs text-slate-500">
                Aucun sondage actif pour le moment.
              </p>
            ) : (
              <div className="space-y-2">
                {activePolls.map((poll) => (
                  <button
                    key={poll.id}
                    type="button"
                    onClick={() => onNavigateTarget('feed-polls')}
                    className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 hover:border-cyan-500/50 transition"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-1">
                      {poll.content}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      {poll.pollOptions?.length || 0} choix ·{' '}
                      {Object.keys(poll.pollVotes || {}).length} vote(s)
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                <Sparkles className="h-4 w-4 wb-accent-text" />
                <span>Discussions &amp; Albums ({questions.length + albums.length})</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTarget('albums')}
                className="text-xs wb-accent-text hover:underline"
              >
                Voir photos ({photos.length})
              </button>
            </div>
            <div className="space-y-2">
              {questions.slice(0, 3).map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onNavigateTarget('discussions')}
                  className="w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 hover:border-cyan-500/50 transition"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="wb-accent-text font-semibold">{q.category}</span>
                    <span>
                      {formatLastSeen(q.author?.isOnline, q.author?.lastSeenAt)}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5 line-clamp-1">
                    {q.title}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {q.comments.length} réponse(s) · {formatFrenchDate(q.createdAt)}
                  </div>
                </button>
              ))}
              {questions.length === 0 && (
                <p className="text-xs text-slate-500">
                  Lancez la première discussion communautaire.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
