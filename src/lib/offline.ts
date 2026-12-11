import type {AlbumItem, PhotoItem, PostItem, Profile, QuestionItem} from '../types';

const CACHE_PUBLIC_POSTS = 'wb2_cache_public_posts_v1';
const CACHE_PUBLIC_QUESTIONS = 'wb2_cache_public_questions_v1';
const CACHE_PUBLIC_ALBUMS = 'wb2_cache_public_albums_v1';
const CACHE_PUBLIC_PHOTOS = 'wb2_cache_public_photos_v1';
const OFFLINE_QUEUE_KEY = 'wb2_offline_sync_queue_v1';
const BOOKMARKS_KEY = 'wb2_bookmarks_v1';
const PROFILE_SUMMARY_KEY = 'wb2_cached_profile';

export interface QueuedAction {
  id: string;
  type: 'post' | 'message' | 'comment' | 'reaction' | 'poll_vote' | 'mood';
  createdAt: string;
  label: string;
  payload: {
    content?: string;
    visibility?: 'public' | 'friends';
    pollOptions?: string[];
    conversationId?: number;
    postId?: number;
    questionId?: number;
    targetType?: 'post' | 'comment' | 'question' | 'photo';
    targetId?: number;
    emoji?: 'like' | 'fire' | 'heart' | 'idea';
    optionIndex?: number;
    moodText?: string;
  };
}

export function savePublicFeedCache(posts: PostItem[]) {
  try {
    // Ne jamais mettre en cache local les publications privées/amis pour protéger la confidentialité
    const publicOnly = posts
      .filter((p) => p.visibility === 'public' && !p.pendingSync)
      .slice(0, 30);
    localStorage.setItem(CACHE_PUBLIC_POSTS, JSON.stringify(publicOnly));
  } catch {
    // Ignorer quota plein
  }
}

export function loadPublicFeedCache(): PostItem[] {
  try {
    const raw = localStorage.getItem(CACHE_PUBLIC_POSTS);
    return raw ? (JSON.parse(raw) as PostItem[]) : [];
  } catch {
    return [];
  }
}

export function saveQuestionsCache(questions: QuestionItem[]) {
  try {
    localStorage.setItem(
      CACHE_PUBLIC_QUESTIONS,
      JSON.stringify(questions.slice(0, 30)),
    );
  } catch {
    // Ignorer quota plein
  }
}

export function loadQuestionsCache(): QuestionItem[] {
  try {
    const raw = localStorage.getItem(CACHE_PUBLIC_QUESTIONS);
    return raw ? (JSON.parse(raw) as QuestionItem[]) : [];
  } catch {
    return [];
  }
}

export function savePublicAlbumsCache(albums: AlbumItem[], photos: PhotoItem[]) {
  try {
    const pubAlbums = albums.filter((a) => a.visibility === 'public').slice(0, 20);
    const pubPhotos = photos.filter((p) => p.visibility === 'public').slice(0, 30);
    localStorage.setItem(CACHE_PUBLIC_ALBUMS, JSON.stringify(pubAlbums));
    localStorage.setItem(CACHE_PUBLIC_PHOTOS, JSON.stringify(pubPhotos));
  } catch {
    // Ignorer quota plein
  }
}

export function loadPublicAlbumsCache(): {
  albums: AlbumItem[];
  photos: PhotoItem[];
} {
  try {
    const rawA = localStorage.getItem(CACHE_PUBLIC_ALBUMS);
    const rawP = localStorage.getItem(CACHE_PUBLIC_PHOTOS);
    return {
      albums: rawA ? (JSON.parse(rawA) as AlbumItem[]) : [],
      photos: rawP ? (JSON.parse(rawP) as PhotoItem[]) : [],
    };
  } catch {
    return {albums: [], photos: []};
  }
}

export function saveProfileSummaryCache(profile: Profile) {
  try {
    const safeSummary: Profile = {
      id: profile.id,
      uid: profile.uid,
      pseudo: profile.pseudo,
      displayName: profile.displayName,
      bio: profile.bio,
      moodText: profile.moodText || '',
      avatarUrl: profile.avatarUrl,
      coverUrl: profile.coverUrl,
      role: profile.role,
      isOnline: profile.isOnline,
      lastSeenAt: profile.lastSeenAt,
      privacyProfile: profile.privacyProfile,
      themeMode: profile.themeMode,
      accentColor: profile.accentColor,
      createdAt: profile.createdAt,
    };
    localStorage.setItem(PROFILE_SUMMARY_KEY, JSON.stringify(safeSummary));
  } catch {
    // Ignorer
  }
}

export function loadProfileSummaryCache(): Profile | null {
  try {
    const raw = localStorage.getItem(PROFILE_SUMMARY_KEY);
    return raw ? (JSON.parse(raw) as Profile) : null;
  } catch {
    return null;
  }
}

export function clearProfileSummaryCache() {
  try {
    localStorage.removeItem(PROFILE_SUMMARY_KEY);
  } catch {
    // Ignorer
  }
}

export function getBookmarkedPostIds(): number[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

export function toggleBookmarkPostId(postId: number): number[] {
  const current = getBookmarkedPostIds();
  const next = current.includes(postId)
    ? current.filter((id) => id !== postId)
    : [postId, ...current];
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
  } catch {
    // Ignorer
  }
  return next;
}

export function getOfflineQueue(): QueuedAction[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedAction[]) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineAction(
  action: Omit<QueuedAction, 'id' | 'createdAt'>,
): QueuedAction {
  const item: QueuedAction = {
    ...action,
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  const current = getOfflineQueue();
  current.push(item);
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(current));
  } catch {
    // Ignorer
  }
  return item;
}

export function removeQueuedAction(id: string) {
  const next = getOfflineQueue().filter((item) => item.id !== id);
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Ignorer
  }
}

export function buildGuestOfflineProfile(): Profile {
  return {
    id: -1,
    pseudo: 'visiteur_local',
    displayName: 'Mode hors connexion',
    bio: 'Consultation du cache public local. Connectez-vous dès le retour du serveur.',
    moodText: 'En consultation hors ligne',
    avatarUrl: '',
    coverUrl: '/src/assets/images/weshbien_cover_urban_1796836228614.jpg',
    role: 'member',
    isOnline: false,
    lastSeenAt: new Date().toISOString(),
    privacyProfile: 'public',
    themeMode: 'dark',
    accentColor: 'cyan',
    createdAt: new Date().toISOString(),
    offlineFallback: true,
  };
}
