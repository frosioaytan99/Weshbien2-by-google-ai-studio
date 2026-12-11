import React, {useEffect, useState} from 'react';
import {
  BookOpen,
  Flag,
  Flame,
  ImagePlus,
  MessageCircleQuestion,
  Send,
  ThumbsUp,
} from 'lucide-react';
import {ICEBREAKER_LIBRARY} from '../data/icebreakers';
import {safeApiFetch} from '../lib/apiClient';
import {
  formatFrenchDate,
  formatLastSeen,
  validateAndCompressImage,
} from '../lib/imageCompression';
import type {Profile, QuestionItem} from '../types';
import {Avatar} from './Avatar';
import {ImageLightbox} from './ImageLightbox';
import {ReportModal} from './ReportModal';

interface DiscussionsViewProps {
  currentUser: Profile;
  questions: QuestionItem[];
  isOnline: boolean;
  initialMode?: {showLibrary?: boolean; category?: string; nonce: number} | null;
  onRefresh: () => Promise<void>;
  onViewProfile: (pseudo: string) => void;
}

const CATEGORIES = [
  'Toutes',
  'Brise-glace',
  'Culture',
  'Créativité',
  'Voyages',
  'Quotidien',
  'Général',
];

export const DiscussionsView: React.FC<DiscussionsViewProps> = ({
  currentUser,
  questions,
  isOnline,
  initialMode,
  onRefresh,
  onViewProfile,
}) => {
  const [selectedCategory, setSelectedCategory] = useState(
    initialMode?.category || 'Toutes',
  );
  const [showLibrary, setShowLibrary] = useState(
    initialMode?.showLibrary ?? true,
  );

  useEffect(() => {
    if (!initialMode) return;
    if (typeof initialMode.showLibrary === 'boolean') {
      setShowLibrary(initialMode.showLibrary);
    }
    if (initialMode.category) {
      setSelectedCategory(initialMode.category);
    }
  }, [initialMode]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('Général');
  const [imageUrl, setImageUrl] = useState('');
  const [isIcebreaker, setIsIcebreaker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [replyText, setReplyText] = useState<Record<number, string>>({});
  const [reportTarget, setReportTarget] = useState<number | null>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleUseIcebreaker = (tpl: (typeof ICEBREAKER_LIBRARY)[number]) => {
    setTitle(tpl.title);
    setBody(tpl.prompt);
    setCategory(tpl.category);
    setIsIcebreaker(true);
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const dataUrl = await validateAndCompressImage(file);
      const res = await safeApiFetch<{url: string}>('/api/upload', {
        method: 'POST',
        body: JSON.stringify({dataUrl}),
      });
      if (!res.ok || !res.data?.url) {
        setError(res.error || 'Échec upload.');
        return;
      }
      setImageUrl(res.data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur image.');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || !title.trim()) return;
    setSubmitting(true);
    setError('');
    const res = await safeApiFetch('/api/questions', {
      method: 'POST',
      body: JSON.stringify({
        title: title.trim(),
        body: body.trim(),
        category,
        imageUrl,
        isIcebreaker,
      }),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Impossible de publier.');
      return;
    }
    setTitle('');
    setBody('');
    setImageUrl('');
    setIsIcebreaker(false);
    await onRefresh();
  };

  const handleReply = async (questionId: number) => {
    const text = (replyText[questionId] || '').trim();
    if (!text || !isOnline) return;
    const res = await safeApiFetch('/api/comments', {
      method: 'POST',
      body: JSON.stringify({questionId, content: text}),
    });
    if (res.ok) {
      setReplyText((prev) => ({...prev, [questionId]: ''}));
      await onRefresh();
    } else {
      setError(res.error || 'Réponse impossible pour le moment.');
    }
  };

  const handleReaction = async (questionId: number, emoji: 'like' | 'fire') => {
    if (!isOnline) return;
    const res = await safeApiFetch('/api/reactions/toggle', {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'question',
        targetId: questionId,
        emoji,
      }),
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const filtered = questions.filter(
    (q) => selectedCategory === 'Toutes' || q.category === selectedCategory,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
            Discussions &amp; Questions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Posez une question, échangez avec la communauté ou piochez un
            brise-glace.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowLibrary((v) => !v)}
          className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <BookOpen className="h-4 w-4 wb-accent-text" />
          <span>
            {showLibrary
              ? 'Masquer la bibliothèque'
              : 'Ouvrir la bibliothèque'}
          </span>
        </button>
      </div>

      {showLibrary && (
        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Bibliothèque pour faire connaissance
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Cliquez sur une question pour la lancer
            </span>
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            {ICEBREAKER_LIBRARY.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleUseIcebreaker(item)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-cyan-500/60 bg-slate-50 dark:bg-slate-900/60 p-3 transition"
              >
                <div className="text-xs wb-accent-text font-medium">
                  {item.category}
                </div>
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                  {item.title}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      <form
        onSubmit={handleCreate}
        className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <MessageCircleQuestion className="h-4 w-4 wb-accent-text" />
          <span>Lancer une discussion ou poser une question</span>
        </div>

        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Votre question ou sujet de discussion..."
          className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100"
        />

        <textarea
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Ajoutez du contexte ou votre point de vue (facultatif)..."
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-slate-100"
        />

        {imageUrl && (
          <img
            src={imageUrl}
            alt="Aperçu"
            className="max-h-48 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
          />
        )}

        {error && <p className="text-xs text-rose-500">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
            >
              {CATEGORIES.filter((c) => c !== 'Toutes').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <label className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800">
              <ImagePlus className="h-4 w-4 wb-accent-text" />
              <span>Photo</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={!isOnline}
                onChange={handleImagePick}
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={!isOnline || submitting || !title.trim()}
            className="min-h-[44px] px-5 rounded-xl wb-accent-bg wb-neon-shadow text-slate-950 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span>{submitting ? 'Envoi...' : 'Publier la question'}</span>
          </button>
        </div>
      </form>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSelectedCategory(cat)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition ${
              selectedCategory === cat
                ? 'wb-accent-bg text-slate-950 font-semibold'
                : 'bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {filtered.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
            Aucune discussion dans cette catégorie pour l’instant.
          </div>
        ) : (
          filtered.map((q) => (
            <article
              key={q.id}
              className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      onViewProfile(q.author?.pseudo || 'membre')
                    }
                    className="shrink-0"
                  >
                    <Avatar
                      src={q.author?.avatarUrl}
                      name={q.author?.displayName || 'Membre'}
                      size="sm"
                      isOnline={q.author?.isOnline}
                    />
                  </button>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {q.author?.displayName || 'Membre'}
                    </span>{' '}
                    {(q.author?.isOnline || q.author?.lastSeenAt) && (
                      <>
                        <span aria-hidden="true">·</span>{' '}
                        <span
                          className={
                            q.author?.isOnline
                              ? 'text-emerald-500 font-medium'
                              : ''
                          }
                        >
                          {formatLastSeen(
                            q.author?.isOnline,
                            q.author?.lastSeenAt,
                          )}
                        </span>{' '}
                      </>
                    )}
                    <span aria-hidden="true">·</span> <span>{q.category}</span>{' '}
                    <span aria-hidden="true">·</span>{' '}
                    <span>{formatFrenchDate(q.createdAt)}</span>
                  </div>
                </div>
                {q.authorId !== currentUser.id && currentUser.id > 0 && (
                  <button
                    type="button"
                    onClick={() => setReportTarget(q.id)}
                    title="Signaler"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-500"
                  >
                    <Flag className="h-4 w-4" />
                  </button>
                )}
              </div>

              <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                {q.title}
              </h3>
              {q.body && (
                <p className="text-sm text-slate-600 dark:text-slate-300 whitespace-pre-line">
                  {q.body}
                </p>
              )}
              {q.imageUrl && (
                <button
                  type="button"
                  onClick={() => setLightboxSrc(q.imageUrl)}
                  className="block cursor-zoom-in"
                >
                  <img
                    src={q.imageUrl}
                    alt={q.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="max-h-72 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                  />
                </button>
              )}

              <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => handleReaction(q.id, 'like')}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {q.reactions.filter((r) => r.emoji === 'like').length}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => handleReaction(q.id, 'fire')}
                  className="min-h-[36px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span className="tabular-nums">
                    {q.reactions.filter((r) => r.emoji === 'fire').length}
                  </span>
                </button>
                <span className="ml-auto text-xs text-slate-500">
                  {q.comments.length} réponse(s)
                </span>
              </div>

              {q.comments.length > 0 && (
                <div className="space-y-2 pt-1">
                  {q.comments.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl bg-slate-50 dark:bg-slate-900/70 px-3 py-2 text-sm"
                    >
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-200">
                        {c.author?.displayName || 'Membre'}
                      </span>{' '}
                      {(c.author?.isOnline || c.author?.lastSeenAt) && (
                        <span
                          className={`text-xs ${
                            c.author?.isOnline
                              ? 'text-emerald-500 font-medium'
                              : 'text-slate-500'
                          }`}
                        >
                          · {formatLastSeen(c.author?.isOnline, c.author?.lastSeenAt)}{' '}
                        </span>
                      )}
                      <span className="text-xs text-slate-500">
                        · {formatFrenchDate(c.createdAt)}
                      </span>
                      <p className="mt-0.5 text-slate-700 dark:text-slate-300">
                        {c.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  disabled={!isOnline}
                  value={replyText[q.id] || ''}
                  onChange={(e) =>
                    setReplyText((prev) => ({...prev, [q.id]: e.target.value}))
                  }
                  placeholder="Partager votre réponse..."
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={!isOnline || !(replyText[q.id] || '').trim()}
                  onClick={() => handleReply(q.id)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium disabled:opacity-40"
                >
                  Répondre
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {reportTarget !== null && (
        <ReportModal
          targetType="question"
          targetId={reportTarget}
          label="Discussion"
          onClose={() => setReportTarget(null)}
        />
      )}

      {lightboxSrc && (
        <ImageLightbox
          src={lightboxSrc}
          onClose={() => setLightboxSrc(null)}
        />
      )}
    </div>
  );
};
