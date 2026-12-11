import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  BarChart3,
  Bookmark,
  Check,
  Clock,
  Copy,
  Edit3,
  Flag,
  Flame,
  Hash,
  Heart,
  ImagePlus,
  Lightbulb,
  Link2,
  MessageSquare,
  Plus,
  Send,
  Share2,
  Smile,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import type {PostItem, Profile} from '../types';
import {safeApiFetch} from '../lib/apiClient';
import {copyWithFallback} from '../lib/clipboardFallback';
import {
  formatFrenchDate,
  formatLastSeen,
  validateAndCompressImage,
} from '../lib/imageCompression';
import {
  enqueueOfflineAction,
  getBookmarkedPostIds,
  toggleBookmarkPostId,
} from '../lib/offline';
import {Avatar} from './Avatar';
import {ImageLightbox} from './ImageLightbox';
import {ReportModal} from './ReportModal';

interface FeedViewProps {
  currentUser: Profile;
  posts: PostItem[];
  isOnline: boolean;
  serverReachable: boolean;
  initialFilter?: {
    filter: 'all' | 'photos' | 'polls' | 'friends' | 'saved';
    nonce: number;
  } | null;
  onRefresh: () => Promise<void>;
  onAddPendingPost: (post: PostItem) => void;
  onUpdatePosts: (updater: (prev: PostItem[]) => PostItem[]) => void;
  onUpdateProfileMood: (moodText: string) => void;
  onViewProfile: (pseudo: string) => void;
}

const REACTION_BUTTONS = [
  {key: 'like', label: 'J’aime', Icon: ThumbsUp},
  {key: 'heart', label: 'Cœur', Icon: Heart},
  {key: 'fire', label: 'Flamme', Icon: Flame},
  {key: 'idea', label: 'Idée', Icon: Lightbulb},
] as const;

const QUICK_FEED_EMOJIS = ['🔥', '❤️', '😂', '✨', '👏', '🎉', '💡', '📸'];

const POST_TEMPLATES = [
  {label: 'Idée du jour', text: '💡 Idée du jour : '},
  {label: 'Moment photo', text: '📸 Instant du moment : #photo '},
  {label: 'Question rapide', text: '💬 Question à la communauté : '},
];

const MAX_POST_CHARS = 1000;

export const FeedView: React.FC<FeedViewProps> = ({
  currentUser,
  posts,
  isOnline,
  serverReachable,
  initialFilter,
  onRefresh,
  onAddPendingPost,
  onUpdatePosts,
  onUpdateProfileMood,
  onViewProfile,
}) => {
  const canReachServer = isOnline && serverReachable;
  const isGuestOffline = currentUser.id <= 0;
  const draftKey = `wb2_feed_draft_${currentUser.id}`;

  const [feedFilter, setFeedFilter] = useState<
    'all' | 'photos' | 'polls' | 'friends' | 'saved'
  >(initialFilter?.filter || 'all');

  useEffect(() => {
    if (initialFilter) {
      setFeedFilter(initialFilter.filter);
    }
  }, [initialFilter]);
  const [sortBy, setSortBy] = useState<'recent' | 'popular'>('recent');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [bookmarkedIds, setBookmarkedIds] = useState<number[]>(() =>
    getBookmarkedPostIds(),
  );

  // Humeur du jour
  const [editingMood, setEditingMood] = useState(false);
  const [moodDraft, setMoodDraft] = useState(currentUser.moodText || '');

  // Compositeur & sondage avec brouillon auto-sauvegardé
  const [content, setContent] = useState(() => {
    try {
      return localStorage.getItem(draftKey) || '';
    } catch {
      return '';
    }
  });
  const [visibility, setVisibility] = useState<'public' | 'friends'>('public');
  const [imageUrl, setImageUrl] = useState('');
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [showComposerEmojis, setShowComposerEmojis] = useState(false);

  // Édition inline d'une publication
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editPostContent, setEditPostContent] = useState('');
  const [editPostVisibility, setEditPostVisibility] = useState<'public' | 'friends'>(
    'public',
  );
  const [savingEdit, setSavingEdit] = useState(false);

  // Partage par barre de lien sélectionnable (anti-blocage presse-papiers)
  const [sharePostId, setSharePostId] = useState<number | null>(null);
  const [shareCopyHint, setShareCopyHint] = useState('');
  const shareInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [commentInputs, setCommentInputs] = useState<Record<number, string>>({});
  const [reportTarget, setReportTarget] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{src: string; caption?: string} | null>(
    null,
  );

  // Sauvegarde automatique du brouillon du fil
  useEffect(() => {
    try {
      if (content.trim()) {
        localStorage.setItem(draftKey, content);
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      // ignorer si quota localStorage saturé
    }
  }, [content, draftKey]);

  const handleSaveMood = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = moodDraft.trim().slice(0, 140);
    onUpdateProfileMood(cleaned);
    setEditingMood(false);

    if (!canReachServer || isGuestOffline) {
      if (!isGuestOffline) {
        enqueueOfflineAction({
          type: 'mood',
          label: cleaned ? `Humeur : « ${cleaned} »` : 'Effacer l’humeur',
          payload: {moodText: cleaned},
        });
      }
      return;
    }

    const res = await safeApiFetch('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({moodText: cleaned}),
    });
    if (res.serverDown) {
      enqueueOfflineAction({
        type: 'mood',
        label: cleaned ? `Humeur : « ${cleaned} »` : 'Effacer l’humeur',
        payload: {moodText: cleaned},
      });
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!canReachServer) {
      setError('Ajout de photo impossible lorsque le serveur est hors ligne.');
      return;
    }
    setError('');
    setUploading(true);
    try {
      const dataUrl = await validateAndCompressImage(file);
      const res = await safeApiFetch<{url: string}>('/api/upload', {
        method: 'POST',
        body: JSON.stringify({dataUrl}),
      });
      if (!res.ok || !res.data?.url) {
        setError(res.error || 'Échec de l’envoi de la photo.');
      } else {
        setImageUrl(res.data.url);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image invalide.');
    } finally {
      setUploading(false);
    }
  };

  const queueLocalPost = (trimmed: string, cleanPoll: string[]) => {
    const queued = enqueueOfflineAction({
      type: 'post',
      label: `Publication : « ${trimmed.slice(0, 42)} »`,
      payload: {
        content: trimmed,
        visibility,
        ...(cleanPoll.length >= 2 ? {pollOptions: cleanPoll} : {}),
      },
    });
    onAddPendingPost({
      id: -Date.now(),
      authorId: currentUser.id,
      content: trimmed,
      imageUrl: '',
      visibility,
      pollOptions: cleanPoll,
      pollVotes: {},
      createdAt: queued.createdAt,
      author: {
        id: currentUser.id,
        pseudo: currentUser.pseudo,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl,
        isOnline: false,
      },
      comments: [],
      reactions: [],
      pendingSync: true,
    });
    setContent('');
    setShowPoll(false);
    setPollOptions(['', '']);
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    setError('');

    const cleanPoll = showPoll
      ? pollOptions.map((o) => o.trim()).filter(Boolean).slice(0, 4)
      : [];

    if (showPoll && cleanPoll.length < 2) {
      setError('Ajoutez au moins 2 choix pour créer un sondage.');
      return;
    }

    if (!canReachServer || isGuestOffline) {
      queueLocalPost(trimmed, cleanPoll);
      return;
    }

    setSubmitting(true);
    const res = await safeApiFetch<{post: PostItem}>('/api/posts', {
      method: 'POST',
      body: JSON.stringify({
        content: trimmed,
        imageUrl,
        visibility,
        ...(cleanPoll.length >= 2 ? {pollOptions: cleanPoll} : {}),
      }),
    });
    setSubmitting(false);

    if (res.serverDown) {
      queueLocalPost(trimmed, cleanPoll);
      return;
    }

    if (!res.ok) {
      setError(res.error || 'Publication refusée.');
      return;
    }

    if (res.data?.post) {
      onUpdatePosts((prev) => [res.data!.post, ...prev]);
    } else {
      await onRefresh();
    }
    setContent('');
    setImageUrl('');
    setShowPoll(false);
    setPollOptions(['', '']);
    setShowComposerEmojis(false);
  };

  const handleSaveEditedPost = async (postId: number) => {
    const trimmed = editPostContent.trim();
    if (!trimmed || !canReachServer) return;
    setSavingEdit(true);
    const res = await safeApiFetch<{post?: PostItem}>(`/api/posts/${postId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        content: trimmed,
        visibility: editPostVisibility,
      }),
    });
    setSavingEdit(false);
    if (!res.ok) {
      setError(res.error || 'Modification refusée.');
      return;
    }
    onUpdatePosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {...p, content: trimmed, visibility: editPostVisibility}
          : p,
      ),
    );
    setEditingPostId(null);
  };

  const handleToggleReaction = async (
    postId: number,
    emoji: 'like' | 'fire' | 'heart' | 'idea',
  ) => {
    onUpdatePosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const exists = p.reactions.some(
          (r) => r.emoji === emoji && r.profileId === currentUser.id,
        );
        const nextReactions = exists
          ? p.reactions.filter(
              (r) => !(r.emoji === emoji && r.profileId === currentUser.id),
            )
          : [
              ...p.reactions,
              {
                id: -Date.now(),
                targetType: 'post' as const,
                targetId: postId,
                profileId: currentUser.id,
                emoji,
              },
            ];
        return {...p, reactions: nextReactions};
      }),
    );

    if (!canReachServer || isGuestOffline) {
      if (!isGuestOffline) {
        enqueueOfflineAction({
          type: 'reaction',
          label: `Réaction (${emoji}) sur publication #${postId}`,
          payload: {targetType: 'post', targetId: postId, emoji},
        });
      }
      return;
    }

    const res = await safeApiFetch('/api/reactions/toggle', {
      method: 'POST',
      body: JSON.stringify({targetType: 'post', targetId: postId, emoji}),
    });
    if (res.serverDown) {
      enqueueOfflineAction({
        type: 'reaction',
        label: `Réaction (${emoji}) sur publication #${postId}`,
        payload: {targetType: 'post', targetId: postId, emoji},
      });
    }
  };

  const handleVotePoll = async (postId: number, optionIndex: number) => {
    onUpdatePosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        return {
          ...p,
          pollVotes: {
            ...(p.pollVotes || {}),
            [String(currentUser.id)]: optionIndex,
          },
        };
      }),
    );

    if (!canReachServer || isGuestOffline) {
      if (!isGuestOffline) {
        enqueueOfflineAction({
          type: 'poll_vote',
          label: `Vote sondage #${postId}`,
          payload: {postId, optionIndex},
        });
      }
      return;
    }

    const res = await safeApiFetch(`/api/posts/${postId}/vote`, {
      method: 'POST',
      body: JSON.stringify({optionIndex}),
    });
    if (res.serverDown) {
      enqueueOfflineAction({
        type: 'poll_vote',
        label: `Vote sondage #${postId}`,
        payload: {postId, optionIndex},
      });
    }
  };

  const handleComment = async (postId: number) => {
    const text = (commentInputs[postId] || '').trim();
    if (!text) return;

    const optimisticComment = {
      id: -Date.now(),
      postId,
      questionId: null,
      authorId: currentUser.id,
      content: text,
      createdAt: new Date().toISOString(),
      author: {
        id: currentUser.id,
        pseudo: currentUser.pseudo,
        displayName: currentUser.displayName,
        avatarUrl: currentUser.avatarUrl,
      },
      pendingSync: !canReachServer,
    };

    onUpdatePosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {...p, comments: [...p.comments, optimisticComment]}
          : p,
      ),
    );
    setCommentInputs((prev) => ({...prev, [postId]: ''}));

    if (!canReachServer || isGuestOffline) {
      if (!isGuestOffline) {
        enqueueOfflineAction({
          type: 'comment',
          label: `Commentaire : « ${text.slice(0, 36)} »`,
          payload: {postId, content: text},
        });
      }
      return;
    }

    const res = await safeApiFetch('/api/comments', {
      method: 'POST',
      body: JSON.stringify({postId, content: text}),
    });
    if (res.serverDown) {
      enqueueOfflineAction({
        type: 'comment',
        label: `Commentaire : « ${text.slice(0, 36)} »`,
        payload: {postId, content: text},
      });
    } else if (res.ok) {
      await onRefresh();
    }
  };

  const handleDeletePost = async (postId: number) => {
    if (!canReachServer) return;
    const res = await safeApiFetch(`/api/posts/${postId}`, {method: 'DELETE'});
    if (res.ok) {
      onUpdatePosts((prev) => prev.filter((p) => p.id !== postId));
    }
  };

  const handleToggleBookmark = (postId: number) => {
    setBookmarkedIds(toggleBookmarkPostId(postId));
  };

  const handleCopyShareLink = async (url: string) => {
    const result = await copyWithFallback(url, shareInputRef.current);
    setShareCopyHint(
      result === 'copied'
        ? 'Lien copié !'
        : 'Sélectionné dans la barre — appuyez sur Ctrl+C (ou maintenez pour copier)',
    );
    setTimeout(() => setShareCopyHint(''), 3200);
  };

  const trendingTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      const matches = post.content.match(/#[a-zA-Z0-9À-ÿ_]{2,28}/g) || [];
      const seenInPost = new Set<string>();
      for (const m of matches) {
        const normalized = m.toLowerCase();
        if (!seenInPost.has(normalized)) {
          seenInPost.add(normalized);
          counts.set(normalized, (counts.get(normalized) || 0) + 1);
        }
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    let list = posts;
    if (feedFilter === 'friends') {
      list = list.filter((p) => p.visibility === 'friends');
    } else if (feedFilter === 'saved') {
      list = list.filter((p) => bookmarkedIds.includes(p.id));
    } else if (feedFilter === 'photos') {
      list = list.filter((p) => Boolean(p.imageUrl));
    } else if (feedFilter === 'polls') {
      list = list.filter(
        (p) => Array.isArray(p.pollOptions) && p.pollOptions.length >= 2,
      );
    }

    if (selectedTag) {
      list = list.filter((p) =>
        p.content.toLowerCase().includes(selectedTag.toLowerCase()),
      );
    }

    if (sortBy === 'popular') {
      return [...list].sort((a, b) => {
        const scoreA = a.reactions.length * 2 + a.comments.length;
        const scoreB = b.reactions.length * 2 + b.comments.length;
        return scoreB - scoreA;
      });
    }
    return list;
  }, [posts, feedFilter, bookmarkedIds, selectedTag, sortBy]);

  return (
    <div className="space-y-5">
      {/* Bandeau Humeur du jour */}
      <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <Sparkles className="h-4 w-4 wb-accent-text shrink-0" />
          {!editingMood ? (
            <div className="min-w-0">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Humeur du jour :{' '}
              </span>
              <span className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                {currentUser.moodText
                  ? currentUser.moodText
                  : 'Aucune humeur définie pour le moment'}
              </span>
            </div>
          ) : (
            <form
              onSubmit={handleSaveMood}
              className="flex items-center gap-2 flex-1"
            >
              <input
                type="text"
                maxLength={140}
                value={moodDraft}
                onChange={(e) => setMoodDraft(e.target.value)}
                placeholder="Ex: En plein projet créatif sur Lyon..."
                className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="min-h-[36px] px-3 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold whitespace-nowrap"
              >
                Valider
              </button>
              <button
                type="button"
                onClick={() => setEditingMood(false)}
                className="min-h-[36px] px-2 text-xs text-slate-500"
              >
                Annuler
              </button>
            </form>
          )}
        </div>
        {!editingMood && !isGuestOffline && (
          <button
            type="button"
            onClick={() => {
              setMoodDraft(currentUser.moodText || '');
              setEditingMood(true);
            }}
            className="text-xs wb-accent-text hover:underline font-medium whitespace-nowrap"
          >
            Modifier mon statut
          </button>
        )}
      </div>

      {/* Compositeur enrichi (Modèles, Emojis, Compteur, Brouillon auto) */}
      <form
        onSubmit={handleCreatePost}
        className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-5 space-y-3.5"
      >
        <div className="flex items-start gap-3">
          <Avatar
            src={currentUser.avatarUrl}
            name={currentUser.displayName}
            size="md"
            isOnline={canReachServer}
          />
          <div className="flex-1 space-y-1.5">
            <textarea
              rows={3}
              maxLength={MAX_POST_CHARS}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={`Quoi de neuf, ${currentUser.displayName} ? Utilisez #motcle pour taguer votre publication...`}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-500 transition"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
              <div className="flex flex-wrap items-center gap-1.5">
                {POST_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() =>
                      setContent((prev) =>
                        prev.trim() ? `${prev} ${tpl.text}` : tpl.text,
                      )
                    }
                    className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-400/60"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>
              <span className="tabular-nums">
                {content.length}/{MAX_POST_CHARS}
                {content.trim() ? ' · Brouillon sauvé' : ''}
              </span>
            </div>
          </div>
        </div>

        {showComposerEmojis && (
          <div className="flex flex-wrap items-center gap-1.5 pl-12">
            {QUICK_FEED_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => setContent((prev) => `${prev}${emoji}`)}
                className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-base flex items-center justify-center"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        {/* Sondage optionnel */}
        {showPoll && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 wb-accent-text" />
                Options du sondage (2 à 4 choix)
              </span>
              <button
                type="button"
                onClick={() => setShowPoll(false)}
                className="text-slate-400 hover:text-rose-500"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {pollOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={80}
                  value={opt}
                  onChange={(e) => {
                    const next = [...pollOptions];
                    next[idx] = e.target.value;
                    setPollOptions(next);
                  }}
                  placeholder={`Choix ${idx + 1}`}
                  className="flex-1 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
                {pollOptions.length > 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="p-1.5 text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
            {pollOptions.length < 4 && (
              <button
                type="button"
                onClick={() => setPollOptions((prev) => [...prev, ''])}
                className="text-xs wb-accent-text hover:underline inline-flex items-center gap-1 font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ajouter un choix</span>
              </button>
            )}
          </div>
        )}

        {imageUrl && (
          <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-64">
            <img
              src={imageUrl}
              alt="Aperçu joint"
              className="w-full max-h-64 object-cover"
            />
            <button
              type="button"
              onClick={() => setImageUrl('')}
              className="absolute top-2 right-2 px-3 py-1 rounded-lg bg-black/70 text-white text-xs font-medium"
            >
              Retirer
            </button>
          </div>
        )}

        {error && <p className="text-xs text-rose-500 font-medium">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer whitespace-nowrap">
              <ImagePlus className="h-4 w-4 wb-accent-text" />
              <span>{uploading ? 'Optimisation...' : 'Photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={!canReachServer || uploading}
                onChange={handleImagePick}
              />
            </label>

            <button
              type="button"
              onClick={() => setShowPoll((v) => !v)}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                showPoll
                  ? 'wb-accent-soft wb-accent-text wb-accent-border'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="h-4 w-4 wb-accent-text" />
              <span>Sondage</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComposerEmojis((v) => !v)}
              className={`min-h-[40px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                showComposerEmojis
                  ? 'wb-accent-soft wb-accent-text wb-accent-border'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Smile className="h-4 w-4 wb-accent-text" />
              <span className="hidden sm:inline">Emojis</span>
            </button>

            <select
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as 'public' | 'friends')
              }
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="public">Visible par tous</option>
              <option value="friends">Amis uniquement</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting || uploading || !content.trim()}
            className="min-h-[44px] px-5 rounded-xl wb-accent-bg wb-neon-shadow text-slate-950 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="h-4 w-4" />
            <span>
              {!canReachServer
                ? 'Mettre en file locale'
                : submitting
                  ? 'Publication...'
                  : 'Publier'}
            </span>
          </button>
        </div>
      </form>

      {/* Filtres avancés, Tri & Tendances #Hashtags */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {[
              {id: 'all' as const, label: `Tout (${posts.length})`},
              {id: 'photos' as const, label: 'Photos'},
              {id: 'polls' as const, label: 'Sondages'},
              {id: 'friends' as const, label: 'Amis'},
              {
                id: 'saved' as const,
                label: `Enregistrés (${bookmarkedIds.length})`,
              },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedFilter(tab.id)}
                className={`min-h-[36px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition ${
                  feedFilter === tab.id
                    ? 'wb-accent-bg text-slate-950 font-semibold'
                    : 'bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'popular')}
            aria-label="Trier le fil"
            className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1422] text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <option value="recent">Plus récents</option>
            <option value="popular">Plus populaires</option>
          </select>
        </div>

        {trendingTags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
              <Hash className="h-3.5 w-3.5 wb-accent-text" />
              Tendances :
            </span>
            {trendingTags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() =>
                  setSelectedTag((prev) => (prev === tag ? null : tag))
                }
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition ${
                  selectedTag === tag
                    ? 'wb-accent-soft wb-accent-text wb-accent-border'
                    : 'bg-white dark:bg-[#0E1422] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-cyan-400/50'
                }`}
              >
                {tag} ({count})
              </button>
            ))}
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag(null)}
                className="text-[11px] text-rose-500 hover:underline ml-1"
              >
                Réinitialiser
              </button>
            )}
          </div>
        )}
      </div>

      {/* Fil d'actualité */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {feedFilter === 'saved'
              ? 'Aucune publication enregistrée. Cliquez sur l’icône signet pour retrouver vos messages favoris hors ligne.'
              : selectedTag
                ? `Aucune publication trouvée pour ${selectedTag}.`
                : 'Aucune publication dans cet affichage pour le moment.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const authorName = post.author?.displayName || 'Membre';
            const authorPseudo = post.author?.pseudo || 'membre';
            const isSaved = bookmarkedIds.includes(post.id);
            const isMine =
              !post.pendingSync && canReachServer && post.authorId === currentUser.id;
            const canDelete =
              !post.pendingSync &&
              canReachServer &&
              (post.authorId === currentUser.id ||
                currentUser.role === 'admin' ||
                currentUser.role === 'moderator');

            const pollList = Array.isArray(post.pollOptions)
              ? post.pollOptions
              : [];
            const votesObj = post.pollVotes || {};
            const totalVotes = Object.keys(votesObj).length;
            const myVote = votesObj[String(currentUser.id)];
            const shareUrl = `${window.location.origin}/#post-${post.id}`;

            return (
              <article
                key={post.id}
                id={`post-${post.id}`}
                className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onViewProfile(authorPseudo)}
                      className="shrink-0"
                    >
                      <Avatar
                        src={post.author?.avatarUrl}
                        name={authorName}
                        size="md"
                        isOnline={post.author?.isOnline}
                      />
                    </button>
                    <div>
                      <button
                        type="button"
                        onClick={() => onViewProfile(authorPseudo)}
                        className="text-sm font-semibold text-slate-900 dark:text-white hover:underline text-left"
                      >
                        {authorName}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span>@{authorPseudo}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            post.author?.isOnline
                              ? 'text-emerald-500 font-medium'
                              : ''
                          }
                        >
                          {formatLastSeen(
                            post.author?.isOnline,
                            post.author?.lastSeenAt,
                          )}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatFrenchDate(post.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {post.visibility === 'friends' ? 'Amis' : 'Public'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {post.pendingSync && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-500 mr-1">
                        <Clock className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">
                          En attente de synchronisation
                        </span>
                      </span>
                    )}
                    {!post.pendingSync && (
                      <button
                        type="button"
                        onClick={() => {
                          setShareCopyHint('');
                          setSharePostId((prev) =>
                            prev === post.id ? null : post.id,
                          );
                        }}
                        title="Partager avec la barre de lien"
                        className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition ${
                          sharePostId === post.id
                            ? 'wb-accent-text wb-accent-soft'
                            : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Share2 className="h-4 w-4" />
                      </button>
                    )}
                    {!post.pendingSync && (
                      <button
                        type="button"
                        onClick={() => handleToggleBookmark(post.id)}
                        title={
                          isSaved ? 'Retirer des favoris' : 'Enregistrer'
                        }
                        className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition ${
                          isSaved
                            ? 'wb-accent-text wb-accent-soft'
                            : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Bookmark className="h-4 w-4" />
                      </button>
                    )}
                    {isMine && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostId(post.id);
                          setEditPostContent(post.content);
                          setEditPostVisibility(post.visibility);
                        }}
                        title="Modifier cette publication"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-cyan-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleDeletePost(post.id)}
                        title="Supprimer la publication"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                    {!post.pendingSync &&
                      post.authorId !== currentUser.id &&
                      !isGuestOffline && (
                        <button
                          type="button"
                          onClick={() => setReportTarget(post.id)}
                          title="Signaler cette publication"
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Flag className="h-4 w-4" />
                        </button>
                      )}
                  </div>
                </div>

                {/* Barre de lien sélectionnable (anti-blocage presse-papiers) */}
                {sharePostId === post.id && (
                  <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      <span className="inline-flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 wb-accent-text" />
                        <span>Barre de lien de la publication</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSharePostId(null)}
                        className="text-slate-400 hover:text-rose-500"
                      >
                        Fermer
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={shareInputRef}
                        type="text"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyShareLink(shareUrl)}
                        className="min-h-[36px] px-3 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        {shareCopyHint === 'Lien copié !' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>Copier</span>
                      </button>
                    </div>
                    {shareCopyHint && (
                      <p className="text-[11px] wb-accent-text font-medium">
                        {shareCopyHint}
                      </p>
                    )}
                  </div>
                )}

                {editingPostId === post.id ? (
                  <div className="rounded-xl border border-cyan-500/40 bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2.5">
                    <textarea
                      rows={3}
                      maxLength={MAX_POST_CHARS}
                      value={editPostContent}
                      onChange={(e) => setEditPostContent(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-sm text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <select
                        value={editPostVisibility}
                        onChange={(e) =>
                          setEditPostVisibility(
                            e.target.value as 'public' | 'friends',
                          )
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <option value="public">Visible par tous</option>
                        <option value="friends">Amis uniquement</option>
                      </select>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingPostId(null)}
                          className="min-h-[36px] px-3 text-xs text-slate-500"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit || !editPostContent.trim()}
                          onClick={() => void handleSaveEditedPost(post.id)}
                          className="min-h-[36px] px-3.5 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold disabled:opacity-50"
                        >
                          {savingEdit ? 'Sauvegarde...' : 'Enregistrer'}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm sm:text-base text-slate-800 dark:text-slate-100 whitespace-pre-line">
                    {post.content}
                  </p>
                )}

                {/* Sondage interactif */}
                {pollList.length >= 2 && (
                  <div className="space-y-2 pt-1">
                    {pollList.map((optionLabel, idx) => {
                      const count = Object.values(votesObj).filter(
                        (v) => v === idx,
                      ).length;
                      const pct =
                        totalVotes > 0
                          ? Math.round((count / totalVotes) * 100)
                          : 0;
                      const selected = myVote === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={post.pendingSync}
                          onClick={() => handleVotePoll(post.id, idx)}
                          className={`relative w-full min-h-[42px] rounded-xl border overflow-hidden text-left px-3.5 py-2 flex items-center justify-between gap-3 transition ${
                            selected
                              ? 'wb-accent-border bg-slate-50 dark:bg-slate-900'
                              : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div
                            className="absolute inset-y-0 left-0 wb-accent-soft transition-all duration-300"
                            style={{width: `${pct}%`}}
                          />
                          <span className="relative z-10 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                            {optionLabel}
                          </span>
                          <span className="relative z-10 text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                            {pct}%
                          </span>
                        </button>
                      );
                    })}
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {totalVotes} vote(s)
                    </div>
                  </div>
                )}

                {post.imageUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox({
                        src: post.imageUrl,
                        caption: `${authorName} — ${post.content.slice(0, 120)}`,
                      })
                    }
                    className="w-full rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 block cursor-zoom-in"
                  >
                    <img
                      src={post.imageUrl}
                      alt="Image publiée"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[460px] object-cover hover:scale-[1.01] transition duration-300"
                    />
                  </button>
                )}

                {!post.pendingSync && (
                  <>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                      {REACTION_BUTTONS.map(({key, label, Icon}) => {
                        const count = post.reactions.filter(
                          (r) => r.emoji === key,
                        ).length;
                        const active = post.reactions.some(
                          (r) =>
                            r.emoji === key && r.profileId === currentUser.id,
                        );
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => handleToggleReaction(post.id, key)}
                            className={`min-h-[38px] px-3 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition ${
                              active
                                ? 'wb-accent-soft wb-accent-text border wb-accent-border'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{label}</span>
                            {count > 0 && (
                              <span className="tabular-nums font-semibold">
                                {count}
                              </span>
                            )}
                          </button>
                        );
                      })}
                      <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span className="tabular-nums">
                          {post.comments.length}
                        </span>
                      </span>
                    </div>

                    {/* Commentaires */}
                    {post.comments.length > 0 && (
                      <div className="space-y-2.5 pt-2">
                        {post.comments.map((comment) => (
                          <div
                            key={comment.id}
                            className="rounded-xl bg-slate-50 dark:bg-slate-900/70 px-3.5 py-2.5 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-semibold text-slate-900 dark:text-slate-200">
                                {comment.author?.displayName || 'Membre'}
                              </span>
                              {(comment.author?.isOnline ||
                                comment.author?.lastSeenAt) && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={
                                      comment.author?.isOnline
                                        ? 'text-emerald-500 font-medium'
                                        : ''
                                    }
                                  >
                                    {formatLastSeen(
                                      comment.author?.isOnline,
                                      comment.author?.lastSeenAt,
                                    )}
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{formatFrenchDate(comment.createdAt)}</span>
                              {comment.pendingSync && (
                                <span className="text-amber-500 font-medium">
                                  · En attente
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-slate-700 dark:text-slate-300">
                              {comment.content}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={commentInputs[post.id] || ''}
                        onChange={(e) =>
                          setCommentInputs((prev) => ({
                            ...prev,
                            [post.id]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleComment(post.id);
                          }
                        }}
                        placeholder={
                          canReachServer
                            ? 'Écrire un commentaire...'
                            : 'Commenter (synchronisé au retour du serveur)...'
                        }
                        className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={!(commentInputs[post.id] || '').trim()}
                        onClick={() => handleComment(post.id)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 text-xs font-medium disabled:opacity-40 whitespace-nowrap"
                      >
                        Répondre
                      </button>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {reportTarget !== null && (
        <ReportModal
          targetType="post"
          targetId={reportTarget}
          label="Publication"
          onClose={() => setReportTarget(null)}
        />
      )}

      {lightbox && (
        <ImageLightbox
          src={lightbox.src}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
};
