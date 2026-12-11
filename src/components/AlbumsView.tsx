import React, {useEffect, useMemo, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Flag,
  FolderPlus,
  ImagePlus,
  Lock,
  Pause,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {
  formatFrenchDate,
  formatLastSeen,
  validateAndCompressImage,
} from '../lib/imageCompression';
import type {AlbumItem, PhotoItem, Profile} from '../types';
import {ImageLightbox} from './ImageLightbox';
import {ReportModal} from './ReportModal';

interface AlbumsViewProps {
  currentUser: Profile;
  albums: AlbumItem[];
  photos: PhotoItem[];
  friends: Array<{
    friendshipId: number;
    profile: {id: number; pseudo: string; displayName: string};
  }>;
  isOnline: boolean;
  onRefresh: () => Promise<void>;
}

const VISIBILITY_LABELS: Record<string, string> = {
  public: 'Public',
  friends: 'Amis uniquement',
  custom: 'Membres autorisés',
  private: 'Privé',
};

export const AlbumsView: React.FC<AlbumsViewProps> = ({
  currentUser,
  albums,
  photos,
  friends,
  isOnline,
  onRefresh,
}) => {
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | 'all'>('all');
  const [gallerySearch, setGallerySearch] = useState('');
  const [slideshowIdx, setSlideshowIdx] = useState<number | null>(null);
  const [slideshowPlaying, setSlideshowPlaying] = useState(true);

  const [albumTitle, setAlbumTitle] = useState('');
  const [albumDesc, setAlbumDesc] = useState('');
  const [albumVisibility, setAlbumVisibility] = useState<
    'public' | 'friends' | 'custom' | 'private'
  >('public');
  const [allowedIds, setAllowedIds] = useState<number[]>([]);
  const [editingAlbum, setEditingAlbum] = useState<AlbumItem | null>(null);

  const [photoAlbumId, setPhotoAlbumId] = useState<number | ''>('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoVisibility, setPhotoVisibility] = useState<
    'public' | 'friends' | 'private'
  >('public');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [reportTarget, setReportTarget] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<{src: string; caption?: string} | null>(
    null,
  );

  const toggleAllowedViewer = (id: number) => {
    setAllowedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSaveAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || !albumTitle.trim()) return;
    setError('');
    const url = editingAlbum ? `/api/albums/${editingAlbum.id}` : '/api/albums';
    const method = editingAlbum ? 'PATCH' : 'POST';
    const res = await safeApiFetch(url, {
      method,
      body: JSON.stringify({
        title: albumTitle.trim(),
        description: albumDesc.trim(),
        visibility: albumVisibility,
        allowedViewerIds: albumVisibility === 'custom' ? allowedIds : [],
      }),
    });
    if (!res.ok) {
      setError(res.error || 'Erreur album.');
      return;
    }
    setAlbumTitle('');
    setAlbumDesc('');
    setAlbumVisibility('public');
    setAllowedIds([]);
    setEditingAlbum(null);
    await onRefresh();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !isOnline) return;
    setError('');
    setUploading(true);
    try {
      const dataUrl = await validateAndCompressImage(file);
      const upRes = await safeApiFetch<{
        url: string;
        mimeType: string;
        sizeBytes: number;
      }>('/api/upload', {
        method: 'POST',
        body: JSON.stringify({dataUrl}),
      });
      if (!upRes.ok || !upRes.data?.url) {
        setError(upRes.error || 'Échec upload.');
        return;
      }

      const res = await safeApiFetch('/api/photos', {
        method: 'POST',
        body: JSON.stringify({
          albumId: photoAlbumId === '' ? null : Number(photoAlbumId),
          url: upRes.data.url,
          caption: photoCaption.trim(),
          mimeType: upRes.data.mimeType,
          sizeBytes: upRes.data.sizeBytes,
          visibility: photoVisibility,
        }),
      });
      if (!res.ok) {
        setError(res.error || 'Enregistrement refusé.');
        return;
      }
      setPhotoCaption('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur photo.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePhoto = async (photoId: number) => {
    if (!isOnline) return;
    const res = await safeApiFetch(`/api/photos/${photoId}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      await onRefresh();
    }
  };

  const visiblePhotos = useMemo(() => {
    const q = gallerySearch.trim().toLowerCase();
    return photos.filter((p) => {
      if (selectedAlbumId !== 'all' && p.albumId !== selectedAlbumId) return false;
      if (!q) return true;
      return (
        p.caption.toLowerCase().includes(q) ||
        (p.owner?.pseudo || '').toLowerCase().includes(q)
      );
    });
  }, [photos, selectedAlbumId, gallerySearch]);

  // Diaporama automatique toutes les 3,5 secondes
  useEffect(() => {
    if (slideshowIdx === null || !slideshowPlaying || visiblePhotos.length <= 1) {
      return;
    }
    const timer = setInterval(() => {
      setSlideshowIdx((prev) =>
        prev === null ? null : (prev + 1) % visiblePhotos.length,
      );
    }, 3500);
    return () => clearInterval(timer);
  }, [slideshowIdx, slideshowPlaying, visiblePhotos.length]);

  const myAlbums = albums.filter((a) => a.ownerId === currentUser.id);
  const currentSlide =
    slideshowIdx !== null && visiblePhotos[slideshowIdx]
      ? visiblePhotos[slideshowIdx]
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
            Photos &amp; Albums
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gérez la visibilité de vos albums, lancez un diaporama automatique ou
            recherchez une photo par légende.
          </p>
        </div>

        {visiblePhotos.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setSlideshowIdx(0);
              setSlideshowPlaying(true);
            }}
            className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Diaporama ({visiblePhotos.length})</span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500 font-medium">
          {error}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleSaveAlbum}
          className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <FolderPlus className="h-4 w-4 wb-accent-text" />
              <span>
                {editingAlbum ? 'Modifier l’album' : 'Créer un album'}
              </span>
            </div>
            {editingAlbum && (
              <button
                type="button"
                onClick={() => {
                  setEditingAlbum(null);
                  setAlbumTitle('');
                  setAlbumDesc('');
                }}
                className="text-xs text-slate-500 hover:underline"
              >
                Annuler
              </button>
            )}
          </div>

          <input
            type="text"
            required
            value={albumTitle}
            onChange={(e) => setAlbumTitle(e.target.value)}
            placeholder="Nom de l’album (ex: Week-end à Lyon)"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
          />

          <input
            type="text"
            value={albumDesc}
            onChange={(e) => setAlbumDesc(e.target.value)}
            placeholder="Description courte (facultatif)"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
          />

          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-400" />
            <select
              value={albumVisibility}
              onChange={(e) =>
                setAlbumVisibility(
                  e.target.value as 'public' | 'friends' | 'custom' | 'private',
                )
              }
              className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="public">Public (tous les membres)</option>
              <option value="friends">Amis uniquement</option>
              <option value="custom">Autoriser certains amis précis</option>
              <option value="private">Privé (moi uniquement)</option>
            </select>
          </div>

          {albumVisibility === 'custom' && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3 space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Sélectionnez les amis autorisés à voir cet album :
              </p>
              {friends.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Ajoutez des amis pour gérer les accès personnalisés.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {friends.map((f) => (
                    <button
                      key={f.profile.id}
                      type="button"
                      onClick={() => toggleAllowedViewer(f.profile.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs border ${
                        allowedIds.includes(f.profile.id)
                          ? 'wb-accent-soft wb-accent-text wb-accent-border'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      @{f.profile.pseudo}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!isOnline || !albumTitle.trim()}
            className="w-full min-h-[42px] rounded-xl wb-accent-bg text-slate-950 text-sm font-semibold disabled:opacity-50"
          >
            {editingAlbum ? 'Enregistrer les modifications' : 'Créer l’album'}
          </button>
        </form>

        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <ImagePlus className="h-4 w-4 wb-accent-text" />
            <span>Ajouter une photo</span>
          </div>

          <input
            type="text"
            value={photoCaption}
            onChange={(e) => setPhotoCaption(e.target.value)}
            placeholder="Légende de la photo..."
            className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
          />

          <div className="grid sm:grid-cols-2 gap-2.5">
            <select
              value={photoAlbumId}
              onChange={(e) =>
                setPhotoAlbumId(e.target.value ? Number(e.target.value) : '')
              }
              className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="">Sans album</option>
              {myAlbums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>

            <select
              value={photoVisibility}
              onChange={(e) =>
                setPhotoVisibility(
                  e.target.value as 'public' | 'friends' | 'private',
                )
              }
              className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="public">Public</option>
              <option value="friends">Amis uniquement</option>
              <option value="private">Privé</option>
            </select>
          </div>

          <label className="w-full min-h-[44px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-cyan-500 flex items-center justify-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
            <ImagePlus className="h-4 w-4 wb-accent-text" />
            <span>
              {uploading
                ? 'Vérification et compression...'
                : 'Choisir une image (JPEG, PNG, WebP)'}
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={!isOnline || uploading}
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedAlbumId('all')}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap ${
              selectedAlbumId === 'all'
                ? 'wb-accent-bg text-slate-950 font-semibold'
                : 'bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            Toutes les photos ({photos.length})
          </button>
          {albums.map((a) => (
            <div key={a.id} className="inline-flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedAlbumId(a.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium whitespace-nowrap ${
                  selectedAlbumId === a.id
                    ? 'wb-accent-bg text-slate-950 font-semibold'
                    : 'bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {a.title} · {VISIBILITY_LABELS[a.visibility] || a.visibility}
              </button>
              {a.ownerId === currentUser.id && (
                <button
                  type="button"
                  title="Modifier cet album"
                  onClick={() => {
                    setEditingAlbum(a);
                    setAlbumTitle(a.title);
                    setAlbumDesc(a.description);
                    setAlbumVisibility(a.visibility);
                    setAllowedIds(a.allowedViewerIds || []);
                  }}
                  className="min-h-[38px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-cyan-400"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="relative min-w-[210px] flex-1 sm:flex-initial">
          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={gallerySearch}
            onChange={(e) => setGallerySearch(e.target.value)}
            placeholder="Filtrer par légende ou @pseudo..."
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1422] pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100"
          />
        </div>
      </div>

      {visiblePhotos.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
          Aucune photo accessible dans cet affichage.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visiblePhotos.map((ph) => (
            <div
              key={ph.id}
              className="wb-card rounded-2xl overflow-hidden bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 flex flex-col"
            >
              <button
                type="button"
                onClick={() =>
                  setLightbox({
                    src: ph.url,
                    caption: ph.caption || `@${ph.owner?.pseudo || 'membre'}`,
                  })
                }
                className="aspect-[4/3] bg-slate-900 overflow-hidden cursor-zoom-in block"
              >
                <img
                  src={ph.url}
                  alt={ph.caption || 'Photo partagée'}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover hover:scale-[1.02] transition duration-300"
                />
              </button>
              <div className="p-3.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {ph.caption || 'Sans légende'}
                  </p>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1">
                    <span>@{ph.owner?.pseudo || 'membre'}</span>
                    <span>·</span>
                    <span
                      className={
                        ph.owner?.isOnline ? 'text-emerald-500 font-medium' : ''
                      }
                    >
                      {formatLastSeen(ph.owner?.isOnline, ph.owner?.lastSeenAt)}
                    </span>
                    <span>·</span>
                    <span>{formatFrenchDate(ph.createdAt)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(ph.ownerId === currentUser.id ||
                    currentUser.role === 'admin' ||
                    currentUser.role === 'moderator') && (
                    <button
                      type="button"
                      onClick={() => handleDeletePhoto(ph.id)}
                      title="Supprimer la photo"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  {ph.ownerId !== currentUser.id && currentUser.id > 0 && (
                    <button
                      type="button"
                      onClick={() => setReportTarget(ph.id)}
                      title="Signaler la photo"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500"
                    >
                      <Flag className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Diaporama plein écran */}
      {currentSlide && slideshowIdx !== null && (
        <div
          onClick={() => setSlideshowIdx(null)}
          className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-4 gap-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl flex flex-col items-center gap-4"
          >
            <div className="w-full flex items-center justify-between text-xs text-slate-300">
              <span className="font-semibold">
                Diaporama · {slideshowIdx + 1} / {visiblePhotos.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSlideshowPlaying((p) => !p)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 inline-flex items-center gap-1.5"
                >
                  {slideshowPlaying ? (
                    <Pause className="h-3.5 w-3.5" />
                  ) : (
                    <Play className="h-3.5 w-3.5" />
                  )}
                  <span>{slideshowPlaying ? 'Pause' : 'Lecture'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSlideshowIdx(null)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-600 text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative w-full flex items-center justify-center">
              <button
                type="button"
                onClick={() =>
                  setSlideshowIdx(
                    (slideshowIdx - 1 + visiblePhotos.length) %
                      visiblePhotos.length,
                  )
                }
                className="absolute left-2 z-10 h-10 w-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <img
                src={currentSlide.url}
                alt={currentSlide.caption || 'Diaporama'}
                className="max-h-[72vh] w-auto rounded-2xl border border-slate-800 shadow-2xl object-contain"
              />

              <button
                type="button"
                onClick={() =>
                  setSlideshowIdx((slideshowIdx + 1) % visiblePhotos.length)
                }
                className="absolute right-2 z-10 h-10 w-10 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="text-center text-sm text-slate-200">
              {currentSlide.caption || 'Sans légende'} —{' '}
              <span className="text-slate-400">
                @{currentSlide.owner?.pseudo || 'membre'}
              </span>
            </div>
          </div>
        </div>
      )}

      {reportTarget !== null && (
        <ReportModal
          targetType="photo"
          targetId={reportTarget}
          label="Photo"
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
