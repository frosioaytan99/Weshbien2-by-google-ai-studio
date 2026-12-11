import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  BarChart3,
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Clock,
  Compass,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GraduationCap,
  Home,
  Images,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  Moon,
  Palette,
  Presentation,
  Radio,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Sun,
  User,
  Users,
  Video,
  Wand2,
  WifiOff,
  X,
} from 'lucide-react';
import {onAuthStateChanged} from 'firebase/auth';
import {
  pingServerHealth,
  safeApiFetch,
  subscribeServerHealth,
} from './lib/apiClient';
import {
  auth,
  buildFallbackProfileFromFirebaseUser,
  checkGoogleRedirectResult,
  getActiveAuthToken,
  hasCookieSession,
  hasMemorySession,
  logOut,
  setCookieSessionActive,
  setMemorySessionToken,
  signInWithGoogle,
  subscribeMemorySession,
} from './lib/firebase';
import {formatLastSeen} from './lib/imageCompression';
import {saveUserCloudSettings} from './lib/firestoreSync';
import {
  buildGuestOfflineProfile,
  clearProfileSummaryCache,
  getOfflineQueue,
  loadProfileSummaryCache,
  loadPublicAlbumsCache,
  loadPublicFeedCache,
  loadQuestionsCache,
  removeQueuedAction,
  saveProfileSummaryCache,
  savePublicAlbumsCache,
  savePublicFeedCache,
  saveQuestionsCache,
  type QueuedAction,
} from './lib/offline';
import {initServiceWorker, useOnlineStatus} from './lib/pwa';
import type {
  AccentColor,
  AlbumItem,
  ConversationItem,
  NotificationItem,
  PhotoItem,
  PostItem,
  Profile,
  QuestionItem,
  ThemeMode,
} from './types';
import {AuthModal} from './components/AuthModal';
import {Avatar} from './components/Avatar';
import {FeedView} from './components/FeedView';
import {GlobalSearchModal} from './components/GlobalSearchModal';
import {LandingPage} from './components/LandingPage';
import {PWAInstallButton} from './components/PWAInstallButton';

// Chargement différé des vues secondaires pour un premier affichage ultra-rapide
const DiscussionsView = lazy(() =>
  import('./components/DiscussionsView').then((m) => ({
    default: m.DiscussionsView,
  })),
);
const MessagesView = lazy(() =>
  import('./components/MessagesView').then((m) => ({default: m.MessagesView})),
);
const AlbumsView = lazy(() =>
  import('./components/AlbumsView').then((m) => ({default: m.AlbumsView})),
);
const FriendsView = lazy(() =>
  import('./components/FriendsView').then((m) => ({default: m.FriendsView})),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({
    default: m.NotificationsView,
  })),
);
const ProfileView = lazy(() =>
  import('./components/ProfileView').then((m) => ({default: m.ProfileView})),
);
const InstallGuideView = lazy(() =>
  import('./components/InstallGuideView').then((m) => ({
    default: m.InstallGuideView,
  })),
);
const AdminView = lazy(() =>
  import('./components/AdminView').then((m) => ({default: m.AdminView})),
);
const ImageStudioView = lazy(() =>
  import('./components/ImageStudioView').then((m) => ({
    default: m.ImageStudioView,
  })),
);
const ModeratorSpaceView = lazy(() =>
  import('./components/ModeratorSpaceView').then((m) => ({
    default: m.ModeratorSpaceView,
  })),
);
const GoogleWorkspaceView = lazy(() =>
  import('./components/GoogleWorkspaceView').then((m) => ({
    default: m.GoogleWorkspaceView,
  })),
);
const MapsView = lazy(() =>
  import('./components/MapsView').then((m) => ({
    default: m.MapsView,
  })),
);
const DiscoverView = lazy(() =>
  import('./components/DiscoverView').then((m) => ({
    default: m.DiscoverView,
  })),
);
const OnlineMembersView = lazy(() =>
  import('./components/OnlineMembersView').then((m) => ({
    default: m.OnlineMembersView,
  })),
);

type AppTab =
  | 'feed'
  | 'discover'
  | 'online'
  | 'discussions'
  | 'messages'
  | 'albums'
  | 'studio'
  | 'workspace'
  | 'maps'
  | 'friends'
  | 'notifications'
  | 'profile'
  | 'install'
  | 'moderation'
  | 'admin';

const ViewFallback = () => (
  <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
    Chargement de la section...
  </div>
);

export default function App() {
  const isOnline = useOnlineStatus();
  const [serverReachable, setServerReachable] = useState(true);

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('wb2_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [accentColor, setAccentColor] = useState<AccentColor>(() => {
    const saved = localStorage.getItem('wb2_accent') as AccentColor | null;
    return saved || 'cyan';
  });

  const [authReady, setAuthReady] = useState(false);
  const [authModal, setAuthModal] = useState<'login' | 'register' | null>(null);
  const [showPublicInstall, setShowPublicInstall] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showSyncDrawer, setShowSyncDrawer] = useState(false);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [pendingGooglePair, setPendingGooglePair] = useState<{
    pairCode: string;
    handoffId: string;
    status: 'idle' | 'busy' | 'done' | 'error';
    message?: string;
  } | null>(null);
  const [pendingQueue, setPendingQueue] = useState<QueuedAction[]>(() =>
    getOfflineQueue(),
  );

  const [profile, setProfile] = useState<Profile | null>(() =>
    loadProfileSummaryCache(),
  );

  const [activeTab, setActiveTab] = useState<AppTab>('feed');
  const [viewedPseudo, setViewedPseudo] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [explorerQuery, setExplorerQuery] = useState('');
  const explorerRef = useRef<HTMLDivElement | null>(null);

  const [feedSeed, setFeedSeed] = useState<{
    filter: 'all' | 'photos' | 'polls' | 'friends' | 'saved';
    nonce: number;
  } | null>(null);
  const [discussionSeed, setDiscussionSeed] = useState<{
    showLibrary?: boolean;
    category?: string;
    nonce: number;
  } | null>(null);
  const [messagesGroupNonce, setMessagesGroupNonce] = useState(0);
  const [workspaceSeed, setWorkspaceSeed] = useState<{
    tab:
      | 'drive'
      | 'gmail'
      | 'sheets'
      | 'calendar'
      | 'docs'
      | 'slides'
      | 'forms'
      | 'tasks'
      | 'chat'
      | 'meet'
      | 'contacts'
      | 'classroom'
      | 'keep'
      | 'bookmarks';
    nonce: number;
  } | null>(null);
  const [profileSectionSeed, setProfileSectionSeed] = useState<{
    section: 'top' | 'theme' | 'vault';
    nonce: number;
  } | null>(null);

  const [posts, setPosts] = useState<PostItem[]>(() => loadPublicFeedCache());
  const [questions, setQuestions] = useState<QuestionItem[]>(() =>
    loadQuestionsCache(),
  );
  const [albums, setAlbums] = useState<AlbumItem[]>(
    () => loadPublicAlbumsCache().albums,
  );
  const [photos, setPhotos] = useState<PhotoItem[]>(
    () => loadPublicAlbumsCache().photos,
  );
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [onlineMembers, setOnlineMembers] = useState<
    Array<{
      id: number;
      pseudo: string;
      displayName: string;
      avatarUrl: string;
      isOnline: boolean;
      lastSeenAt: string;
    }>
  >([]);
  const [recentMembers, setRecentMembers] = useState<
    Array<{
      id: number;
      pseudo: string;
      displayName: string;
      avatarUrl: string;
      isOnline: boolean;
      lastSeenAt: string;
    }>
  >([]);
  const [friendsData, setFriendsData] = useState<{
    friends: Array<{
      friendshipId: number;
      profile: {
        id: number;
        pseudo: string;
        displayName: string;
        avatarUrl: string;
        isOnline?: boolean;
      };
    }>;
    incomingRequests: Array<{
      friendshipId: number;
      profile: {
        id: number;
        pseudo: string;
        displayName: string;
        avatarUrl: string;
      };
    }>;
    outgoingRequests: Array<{
      friendshipId: number;
      profile: {
        id: number;
        pseudo: string;
        displayName: string;
        avatarUrl: string;
      };
    }>;
    blocked: Array<{
      id: number;
      pseudo: string;
      displayName: string;
      avatarUrl: string;
    }>;
  }>({
    friends: [],
    incomingRequests: [],
    outgoingRequests: [],
    blocked: [],
  });

  const [wsEvent, setWsEvent] = useState<{type: string; payload: unknown} | null>(
    null,
  );
  const [pendingChatImage, setPendingChatImage] = useState<{
    dataUrl: string;
    caption?: string;
  } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const sendWsMessage = useCallback((msg: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    initServiceWorker();
    void checkGoogleRedirectResult();
    const params = new URLSearchParams(window.location.search);
    const pairCode = params.get('google_pair');
    const hid = params.get('hid');
    if (pairCode && hid) {
      setPendingGooglePair({pairCode, handoffId: hid, status: 'idle'});
      params.delete('google_pair');
      params.delete('hid');
      const nextSearch = params.toString();
      window.history.replaceState(
        null,
        '',
        window.location.pathname +
          (nextSearch ? `?${nextSearch}` : '') +
          window.location.hash,
      );
    }
    return subscribeServerHealth((reachable) => {
      setServerReachable(reachable);
    });
  }, []);

  useEffect(() => {
    if (!explorerOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        explorerRef.current &&
        !explorerRef.current.contains(e.target as Node)
      ) {
        setExplorerOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExplorerOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey);
    };
  }, [explorerOpen]);

  // Consommation automatique d'un lien de transfert rapide (#transfer=...)
  useEffect(() => {
    const hash = window.location.hash || '';
    const match = hash.match(/^#transfer=([^&]+)/i);
    if (!match?.[1]) return;
    const handoffToken = decodeURIComponent(match[1]);
    window.history.replaceState(
      null,
      '',
      window.location.pathname + window.location.search,
    );
    if (!handoffToken) return;

    (async () => {
      const res = await safeApiFetch<{token: string; profile: Profile}>(
        '/api/account/transfer-vault/redeem',
        {
          method: 'POST',
          requireToken: false,
          body: JSON.stringify({handoffToken, rememberMe: true}),
        },
      );
      if (res.ok && res.data?.token && res.data.profile) {
        setMemorySessionToken(res.data.token);
        setCookieSessionActive(true);
        setProfile(res.data.profile);
        saveProfileSummaryCache(res.data.profile);
        setAuthReady(true);
      }
    })();
  }, []);

  // Raccourci clavier Ctrl+K / Cmd+K pour la recherche globale
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k' && profile) {
        e.preventDefault();
        setShowSearch((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile]);

  useEffect(() => {
    const root = document.documentElement;
    if (themeMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.setAttribute('data-accent', accentColor);
    localStorage.setItem('wb2_theme', themeMode);
    localStorage.setItem('wb2_accent', accentColor);
  }, [themeMode, accentColor]);

  // Surveillance automatique du retour serveur quand il est en panne
  useEffect(() => {
    if (!isOnline || serverReachable) return;
    const interval = setInterval(async () => {
      const ok = await pingServerHealth();
      if (ok) {
        setServerReachable(true);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [isOnline, serverReachable]);

  const loadAllData = useCallback(async () => {
    setPendingQueue(getOfflineQueue());
    if (!isOnline) return;
    const token = await getActiveAuthToken();
    const canAuth = Boolean(token) || hasCookieSession();
    if (!canAuth) {
      // Charger au moins le flux public en lecture seule si le serveur répond
      const [pubPosts, pubQuestions, pubAlbums] = await Promise.all([
        safeApiFetch<{posts?: PostItem[]}>('/api/posts', {requireToken: false}),
        safeApiFetch<{questions?: QuestionItem[]}>('/api/questions', {
          requireToken: false,
        }),
        safeApiFetch<{albums?: AlbumItem[]; photos?: PhotoItem[]}>(
          '/api/albums',
          {requireToken: false},
        ),
      ]);
      if (pubPosts.ok && pubPosts.data?.posts) {
        setPosts(pubPosts.data.posts);
        savePublicFeedCache(pubPosts.data.posts);
      }
      if (pubQuestions.ok && pubQuestions.data?.questions) {
        setQuestions(pubQuestions.data.questions);
        saveQuestionsCache(pubQuestions.data.questions);
      }
      if (pubAlbums.ok && pubAlbums.data) {
        setAlbums(pubAlbums.data.albums || []);
        setPhotos(pubAlbums.data.photos || []);
        savePublicAlbumsCache(
          pubAlbums.data.albums || [],
          pubAlbums.data.photos || [],
        );
      }
      return;
    }

    const [
      meRes,
      postsRes,
      qRes,
      albRes,
      convRes,
      notifRes,
      friendsRes,
      presenceRes,
    ] = await Promise.all([
      safeApiFetch<{profile?: Profile}>('/api/me'),
      safeApiFetch<{posts?: PostItem[]}>('/api/posts'),
      safeApiFetch<{questions?: QuestionItem[]}>('/api/questions'),
      safeApiFetch<{albums?: AlbumItem[]; photos?: PhotoItem[]}>('/api/albums'),
      safeApiFetch<{conversations?: ConversationItem[]}>('/api/conversations'),
      safeApiFetch<{notifications?: NotificationItem[]}>('/api/notifications'),
      safeApiFetch<typeof friendsData>('/api/friends'),
      safeApiFetch<{
        onlineMembers?: typeof onlineMembers;
        recentMembers?: typeof recentMembers;
      }>('/api/presence', {
        requireToken: false,
      }),
    ]);

    if (meRes.ok && meRes.data?.profile) {
      setProfile(meRes.data.profile);
      setThemeMode(meRes.data.profile.themeMode || 'dark');
      setAccentColor(meRes.data.profile.accentColor || 'cyan');
      saveProfileSummaryCache(meRes.data.profile);
    } else if (meRes.serverDown && auth.currentUser) {
      // Serveur en panne : maintenir l'utilisateur connecté avec le cache local
      setProfile((prev) =>
        buildFallbackProfileFromFirebaseUser(
          auth.currentUser!,
          prev || loadProfileSummaryCache(),
        ),
      );
    }

    if (postsRes.ok && postsRes.data?.posts) {
      setPosts(postsRes.data.posts);
      savePublicFeedCache(postsRes.data.posts);
    }
    if (qRes.ok && qRes.data?.questions) {
      setQuestions(qRes.data.questions);
      saveQuestionsCache(qRes.data.questions);
    }
    if (albRes.ok && albRes.data) {
      setAlbums(albRes.data.albums || []);
      setPhotos(albRes.data.photos || []);
      savePublicAlbumsCache(
        albRes.data.albums || [],
        albRes.data.photos || [],
      );
    }
    if (convRes.ok && convRes.data?.conversations) {
      const convs = convRes.data.conversations;
      setConversations(convs);
      if (!activeConvId && convs.length > 0) {
        setActiveConvId(convs[0].id);
      }
    }
    if (notifRes.ok && notifRes.data?.notifications) {
      setNotifications(notifRes.data.notifications);
    }
    if (friendsRes.ok && friendsRes.data) {
      setFriendsData(friendsRes.data);
    }
    if (presenceRes.ok && presenceRes.data) {
      setOnlineMembers(presenceRes.data.onlineMembers || []);
      setRecentMembers(presenceRes.data.recentMembers || []);
    }
  }, [isOnline, activeConvId]);

  useEffect(() => {
    const syncAuth = async () => {
      if (auth.currentUser) {
        setProfile((prev) =>
          prev ||
          buildFallbackProfileFromFirebaseUser(
            auth.currentUser!,
            loadProfileSummaryCache(),
          ),
        );
        await loadAllData();
      } else if (hasMemorySession() || hasCookieSession()) {
        await loadAllData();
      } else {
        setProfile((prev) => (prev?.id === -1 ? prev : null));
      }
    };

    const unsubFirebase = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setAuthReady(true);
        setProfile((prev) =>
          prev ||
          buildFallbackProfileFromFirebaseUser(user, loadProfileSummaryCache()),
        );
        await loadAllData();
      } else if (hasMemorySession() || hasCookieSession()) {
        setAuthReady(true);
        await loadAllData();
      } else {
        // Vérifier s'il existe un cookie HttpOnly de session serveur wb2_session
        const cookieCheck = await safeApiFetch<{profile?: Profile}>('/api/me', {
          requireToken: false,
          timeoutMs: 4000,
        });
        if (cookieCheck.ok && cookieCheck.data?.profile) {
          setCookieSessionActive(true);
          setProfile(cookieCheck.data.profile);
          saveProfileSummaryCache(cookieCheck.data.profile);
          setAuthReady(true);
          await loadAllData();
        } else {
          setAuthReady(true);
          setProfile((prev) => (prev?.id === -1 ? prev : null));
          clearProfileSummaryCache();
        }
      }
    });

    const unsubMem = subscribeMemorySession(() => {
      syncAuth();
    });

    return () => {
      unsubFirebase();
      unsubMem();
    };
  }, [loadAllData]);

  // Synchronisation de la file d'attente (automatique ou manuelle)
  const flushOfflineQueue = useCallback(async () => {
    if (!isOnline || !serverReachable || !profile || profile.id <= 0) return;
    const queue = getOfflineQueue();
    if (queue.length === 0) {
      setPendingQueue([]);
      return;
    }

    setSyncingQueue(true);
    for (const item of queue) {
      let res: {ok: boolean; serverDown: boolean} = {
        ok: false,
        serverDown: false,
      };
      if (item.type === 'post') {
        res = await safeApiFetch('/api/posts', {
          method: 'POST',
          body: JSON.stringify({
            content: item.payload.content || '',
            visibility: item.payload.visibility || 'public',
            ...(item.payload.pollOptions && item.payload.pollOptions.length >= 2
              ? {pollOptions: item.payload.pollOptions}
              : {}),
          }),
        });
      } else if (item.type === 'message' && item.payload.conversationId) {
        res = await safeApiFetch(
          `/api/conversations/${item.payload.conversationId}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({content: item.payload.content || ''}),
          },
        );
      } else if (item.type === 'comment' && item.payload.postId) {
        res = await safeApiFetch('/api/comments', {
          method: 'POST',
          body: JSON.stringify({
            postId: item.payload.postId,
            content: item.payload.content || '',
          }),
        });
      } else if (item.type === 'reaction' && item.payload.targetId) {
        res = await safeApiFetch('/api/reactions/toggle', {
          method: 'POST',
          body: JSON.stringify({
            targetType: item.payload.targetType || 'post',
            targetId: item.payload.targetId,
            emoji: item.payload.emoji || 'like',
          }),
        });
      } else if (
        item.type === 'poll_vote' &&
        item.payload.postId !== undefined &&
        item.payload.optionIndex !== undefined
      ) {
        res = await safeApiFetch(`/api/posts/${item.payload.postId}/vote`, {
          method: 'POST',
          body: JSON.stringify({optionIndex: item.payload.optionIndex}),
        });
      } else if (item.type === 'mood') {
        res = await safeApiFetch('/api/me', {
          method: 'PATCH',
          body: JSON.stringify({moodText: item.payload.moodText || ''}),
        });
      }

      if (res.ok) {
        removeQueuedAction(item.id);
      } else if (res.serverDown) {
        break;
      } else {
        // Erreur définitive (ex: contenu supprimé), retirer pour ne pas bloquer la file
        removeQueuedAction(item.id);
      }
    }
    setPendingQueue(getOfflineQueue());
    setSyncingQueue(false);
    await loadAllData();
  }, [isOnline, serverReachable, profile, loadAllData]);

  useEffect(() => {
    flushOfflineQueue();
  }, [flushOfflineQueue]);

  // Heartbeat présence en ligne toutes les 45s
  useEffect(() => {
    if (!isOnline || !serverReachable || !profile || profile.id <= 0) return;
    const pingPresence = async () => {
      await safeApiFetch('/api/presence/ping', {method: 'POST'});
      const pres = await safeApiFetch<{onlineMembers?: typeof onlineMembers}>(
        '/api/presence',
        {requireToken: false},
      );
      if (pres.ok && pres.data?.onlineMembers) {
        setOnlineMembers(pres.data.onlineMembers);
      }
    };
    const timer = setInterval(pingPresence, 45_000);
    return () => clearInterval(timer);
  }, [isOnline, serverReachable, profile?.id]);

  // Connexion WebSocket temps réel (compatible Firebase, jeton mémoire & cookie HttpOnly)
  useEffect(() => {
    if (!isOnline || !serverReachable || !profile || profile.id <= 0) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const token = await getActiveAuthToken();
        if (cancelled || (!token && !hasCookieSession())) return;
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = token
          ? `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
          : `${proto}//${window.location.host}/ws`;
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onmessage = (evt) => {
          try {
            const parsed = JSON.parse(evt.data) as {
              type: string;
              payload: unknown;
            };
            setWsEvent(parsed);
            if (parsed.type === 'notification:new') {
              setNotifications((prev) => [
                parsed.payload as NotificationItem,
                ...prev,
              ]);
            }
          } catch {
            // ignore
          }
        };
      } catch {
        // ignore ws failure
      }
    })();

    return () => {
      cancelled = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [isOnline, serverReachable, profile?.id]);

  const handleThemeChange = async (mode: ThemeMode, accent: AccentColor) => {
    setThemeMode(mode);
    setAccentColor(accent);
    saveUserCloudSettings(mode, accent).catch(() => {});
    if (profile && profile.id > 0 && isOnline && serverReachable) {
      const res = await safeApiFetch<{profile: Profile}>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({themeMode: mode, accentColor: accent}),
      });
      if (res.ok && res.data?.profile) {
        setProfile(res.data.profile);
        saveProfileSummaryCache(res.data.profile);
      }
    }
  };

  const handleStartChat = async (targetProfileId: number) => {
    if (!isOnline || !serverReachable) return;
    const res = await safeApiFetch<{conversation: ConversationItem}>(
      '/api/conversations',
      {
        method: 'POST',
        body: JSON.stringify({targetProfileId}),
      },
    );
    if (res.ok && res.data?.conversation) {
      setActiveConvId(res.data.conversation.id);
      setActiveTab('messages');
      await loadAllData();
    }
  };

  const enterOfflineGuestMode = () => {
    setAuthModal(null);
    setProfile(buildGuestOfflineProfile());
    loadAllData();
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#060913] text-slate-200 text-sm">
        Chargement de Weshbien2...
      </div>
    );
  }

  // Visiteur non connecté
  if (!profile) {
    if (showPublicInstall) {
      return (
        <div className="min-h-screen wb-surface-bg p-4 sm:p-8">
          <Suspense fallback={<ViewFallback />}>
            <InstallGuideView onBack={() => setShowPublicInstall(false)} />
          </Suspense>
        </div>
      );
    }

    return (
      <>
        <LandingPage
          themeMode={themeMode}
          isOnline={isOnline}
          serverReachable={serverReachable}
          onToggleTheme={() =>
            setThemeMode((m) => (m === 'dark' ? 'light' : 'dark'))
          }
          onOpenAuth={(mode) => setAuthModal(mode)}
          onOpenInstallGuide={() => setShowPublicInstall(true)}
          onOpenOfflineGuest={enterOfflineGuestMode}
        />
        {authModal && (
          <AuthModal
            initialMode={authModal}
            serverReachable={serverReachable}
            onClose={() => setAuthModal(null)}
            onOfflineGuestMode={enterOfflineGuestMode}
            onSuccess={(serverProfile) => {
              setAuthModal(null);
              if (serverProfile) {
                setProfile(serverProfile);
                saveProfileSummaryCache(serverProfile);
              }
              loadAllData();
            }}
          />
        )}
      </>
    );
  }

  const isGuestOffline = profile.id <= 0;
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;
  const unreadMsgs = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
  const isStaff = profile.role === 'admin' || profile.role === 'moderator';

  const navItems: Array<{
    id: AppTab;
    label: string;
    Icon: React.FC<{className?: string}>;
    badge?: number;
  }> = [
    {id: 'feed', label: 'Fil', Icon: Home},
    {id: 'discover', label: 'Découvrir', Icon: Compass},
    {
      id: 'online',
      label: 'En ligne',
      Icon: Radio,
      badge: onlineMembers.filter((m) => m.id !== profile.id).length,
    },
    {id: 'studio', label: 'Studio Images', Icon: Wand2},
    {id: 'discussions', label: 'Discussions', Icon: MessageSquareText},
    {id: 'messages', label: 'Messages', Icon: MessageCircle, badge: unreadMsgs},
    {id: 'albums', label: 'Photos', Icon: Images},
    {id: 'workspace', label: 'Google Workspace', Icon: FolderOpen},
    {id: 'maps', label: 'Carte & Lieux', Icon: MapPin},
    {
      id: 'friends',
      label: 'Amis',
      Icon: Users,
      badge: friendsData.incomingRequests.length,
    },
    {
      id: 'notifications',
      label: 'Alertes',
      Icon: Bell,
      badge: unreadNotifs,
    },
    {id: 'profile', label: 'Profil', Icon: User},
    {id: 'moderation', label: 'Modération', Icon: ShieldCheck},
    {id: 'install', label: 'Installer', Icon: Download},
    ...(isStaff ? [{id: 'admin' as AppTab, label: 'Admin', Icon: Shield}] : []),
  ];

  const handleExplorerNavigate = (targetId: string) => {
    const nonce = Date.now();
    setExplorerOpen(false);
    setExplorerQuery('');

    switch (targetId) {
      case 'discover':
      case 'online':
      case 'albums':
      case 'studio':
      case 'maps':
      case 'friends':
      case 'notifications':
      case 'moderation':
      case 'install':
      case 'admin':
        setActiveTab(targetId);
        break;
      case 'feed':
        setFeedSeed({filter: 'all', nonce});
        setActiveTab('feed');
        break;
      case 'feed-polls':
        setFeedSeed({filter: 'polls', nonce});
        setActiveTab('feed');
        break;
      case 'feed-photos':
        setFeedSeed({filter: 'photos', nonce});
        setActiveTab('feed');
        break;
      case 'feed-friends':
        setFeedSeed({filter: 'friends', nonce});
        setActiveTab('feed');
        break;
      case 'feed-saved':
        setFeedSeed({filter: 'saved', nonce});
        setActiveTab('feed');
        break;
      case 'discussions':
        setDiscussionSeed({showLibrary: false, category: 'Toutes', nonce});
        setActiveTab('discussions');
        break;
      case 'discussions-icebreakers':
        setDiscussionSeed({showLibrary: true, category: 'Brise-glace', nonce});
        setActiveTab('discussions');
        break;
      case 'messages':
        setActiveTab('messages');
        break;
      case 'messages-groups':
        setActiveTab('messages');
        setMessagesGroupNonce(nonce);
        break;
      case 'workspace-drive':
        setWorkspaceSeed({tab: 'drive', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-gmail':
        setWorkspaceSeed({tab: 'gmail', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-sheets':
        setWorkspaceSeed({tab: 'sheets', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-calendar':
        setWorkspaceSeed({tab: 'calendar', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-docs':
        setWorkspaceSeed({tab: 'docs', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-slides':
        setWorkspaceSeed({tab: 'slides', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-forms':
        setWorkspaceSeed({tab: 'forms', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-tasks':
        setWorkspaceSeed({tab: 'tasks', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-meet':
        setWorkspaceSeed({tab: 'meet', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-chat':
        setWorkspaceSeed({tab: 'chat', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-classroom':
        setWorkspaceSeed({tab: 'classroom', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-keep':
        setWorkspaceSeed({tab: 'keep', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-contacts':
        setWorkspaceSeed({tab: 'contacts', nonce});
        setActiveTab('workspace');
        break;
      case 'workspace-bookmarks':
        setWorkspaceSeed({tab: 'bookmarks', nonce});
        setActiveTab('workspace');
        break;
      case 'profile':
        setViewedPseudo(null);
        setProfileSectionSeed({section: 'top', nonce});
        setActiveTab('profile');
        break;
      case 'profile-vault':
        setViewedPseudo(null);
        setProfileSectionSeed({section: 'vault', nonce});
        setActiveTab('profile');
        break;
      case 'profile-theme':
        setViewedPseudo(null);
        setProfileSectionSeed({section: 'theme', nonce});
        setActiveTab('profile');
        break;
      case 'search':
        setShowSearch(true);
        break;
      default:
        setActiveTab('feed');
    }
  };

  const explorerCategories: Array<{
    group: string;
    items: Array<{
      id: string;
      label: string;
      desc: string;
      Icon: React.FC<{className?: string}>;
    }>;
  }> = [
    {
      group: 'Découverte & Présence',
      items: [
        {id: 'discover', label: 'Découvrir', desc: 'Tendances, sondages & moments', Icon: Compass},
        {id: 'online', label: 'En ligne', desc: 'Membres connectés & vus récemment', Icon: Radio},
        {id: 'feed', label: 'Fil d’actualité', desc: 'Toutes les publications', Icon: Home},
        {id: 'feed-polls', label: 'Sondages', desc: 'Votes de la communauté', Icon: BarChart3},
        {id: 'feed-photos', label: 'Photos du fil', desc: 'Publications avec images', Icon: Images},
        {id: 'feed-friends', label: 'Fil des amis', desc: 'Actualités de vos proches', Icon: Users},
        {id: 'feed-saved', label: 'Favoris enregistrés', desc: 'Publications sauvegardées', Icon: Bookmark},
      ],
    },
    {
      group: 'Discussions & Création',
      items: [
        {id: 'discussions', label: 'Discussions & Sujets', desc: 'Débats et questions', Icon: MessageSquareText},
        {id: 'discussions-icebreakers', label: 'Questions brise-glace', desc: 'Bibliothèque pour échanger', Icon: Sparkles},
        {id: 'messages', label: 'Messages privés', desc: 'Conversations en direct', Icon: MessageCircle},
        {id: 'messages-groups', label: 'Salons de groupe', desc: 'Créer ou rejoindre un groupe', Icon: Users},
        {id: 'albums', label: 'Albums & Diaporama', desc: 'Galeries photos', Icon: Images},
        {id: 'studio', label: 'Studio Images IA', desc: 'Créer avec Perchance & IA', Icon: Wand2},
        {id: 'maps', label: 'Carte & Lieux', desc: 'Explorer avec Google Maps', Icon: MapPin},
      ],
    },
    {
      group: 'Google Workspace Complet',
      items: [
        {id: 'workspace-drive', label: 'Google Drive', desc: 'Fichiers et documents Drive', Icon: FolderOpen},
        {id: 'workspace-gmail', label: 'Gmail', desc: 'Boîte de réception et envoi', Icon: Mail},
        {id: 'workspace-sheets', label: 'Google Sheets', desc: 'Tableurs et feuilles', Icon: FileSpreadsheet},
        {id: 'workspace-calendar', label: 'Google Agenda', desc: 'Événements et rendez-vous', Icon: Calendar},
        {id: 'workspace-docs', label: 'Google Docs', desc: 'Documents texte en ligne', Icon: FileText},
        {id: 'workspace-slides', label: 'Google Slides', desc: 'Présentations', Icon: Presentation},
        {id: 'workspace-forms', label: 'Google Forms', desc: 'Formulaires et réponses', Icon: ClipboardList},
        {id: 'workspace-tasks', label: 'Google Tasks', desc: 'Listes de tâches', Icon: CheckCircle2},
        {id: 'workspace-meet', label: 'Google Meet', desc: 'Salles de visioconférence', Icon: Video},
        {id: 'workspace-chat', label: 'Google Chat', desc: 'Espaces et messages Chat', Icon: MessageSquare},
        {id: 'workspace-classroom', label: 'Google Classroom', desc: 'Cours et devoirs', Icon: GraduationCap},
        {id: 'workspace-keep', label: 'Google Keep', desc: 'Notes rapides', Icon: StickyNote},
        {id: 'workspace-contacts', label: 'Google Contacts', desc: 'Carnet d’adresses', Icon: Users},
        {id: 'workspace-bookmarks', label: 'Favoris Workspace', desc: 'Liens épinglés sur Firebase', Icon: Bookmark},
      ],
    },
    {
      group: 'Compte, Réseau & Outils',
      items: [
        {id: 'friends', label: 'Amis & Demandes', desc: 'Gérer votre cercle', Icon: Users},
        {id: 'notifications', label: 'Alertes & Notifications', desc: 'Toute votre activité', Icon: Bell},
        {id: 'profile', label: 'Mon Profil', desc: 'Infos, bio et publications', Icon: User},
        {id: 'profile-vault', label: 'Coffre de transfert secret', desc: 'Codes secrets & lien 1-clic', Icon: KeyRound},
        {id: 'profile-theme', label: 'Thèmes & Apparence', desc: 'Mode sombre, clair et néon', Icon: Palette},
        {id: 'search', label: 'Recherche globale', desc: 'Chercher partout (Ctrl+K)', Icon: Search},
        {id: 'moderation', label: 'Espace Modération', desc: 'Signalements et sécurité', Icon: ShieldCheck},
        {id: 'install', label: 'Installer Weshbien2', desc: 'Application PWA & Android', Icon: Download},
        ...(isStaff
          ? [{id: 'admin', label: 'Administration', desc: 'Gestion & modération Lia', Icon: Shield}]
          : []),
      ],
    },
  ];

  const totalExplorerItems = explorerCategories.reduce(
    (sum, g) => sum + g.items.length,
    0,
  );
  const filteredExplorerCategories = explorerCategories
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        const q = explorerQuery.trim().toLowerCase();
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.desc.toLowerCase().includes(q) ||
          group.group.toLowerCase().includes(q)
        );
      }),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="min-h-screen wb-surface-bg text-slate-900 dark:text-slate-100 pb-20 lg:pb-8">
      {/* Barre supérieure compacte avec méga menu déroulant */}
      <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#060913]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 h-full flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveTab('feed');
                setViewedPseudo(null);
              }}
              className="text-lg font-bold font-display text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              Weshbien2
            </button>

            <div ref={explorerRef} className="relative">
              <button
                type="button"
                onClick={() => setExplorerOpen((o) => !o)}
                aria-expanded={explorerOpen}
                aria-label="Menu déroulant Explorer toutes les pages"
                className={`min-h-[38px] px-2.5 sm:px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition ${
                  explorerOpen
                    ? 'wb-accent-bg text-slate-950 border-transparent'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Menu className="h-3.5 w-3.5" />
                <span>Explorer</span>
                <span className="hidden sm:inline opacity-75">
                  ({totalExplorerItems})
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    explorerOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {explorerOpen && (
                <div className="absolute left-0 top-full mt-2 w-[calc(100vw-2rem)] sm:w-[460px] max-h-[75vh] overflow-hidden rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 shadow-2xl z-50 flex flex-col">
                  <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white">
                      <span>Toutes les pages ({totalExplorerItems} menus)</span>
                      <button
                        type="button"
                        onClick={() => setExplorerOpen(false)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
                        aria-label="Fermer le menu"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="relative">
                      <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={explorerQuery}
                        onChange={(e) => setExplorerQuery(e.target.value)}
                        placeholder="Filtrer un menu (En ligne, Découvrir, Gmail, Sondages...)"
                        className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="overflow-y-auto p-3 space-y-4">
                    {filteredExplorerCategories.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-4">
                        Aucun menu ne correspond à « {explorerQuery} ».
                      </p>
                    ) : (
                      filteredExplorerCategories.map((cat) => (
                        <div key={cat.group} className="space-y-1.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1">
                            {cat.group}
                          </div>
                          <div className="grid sm:grid-cols-2 gap-1.5">
                            {cat.items.map(({id, label, desc, Icon}) => (
                              <button
                                key={id}
                                type="button"
                                onClick={() => handleExplorerNavigate(id)}
                                className="w-full p-2.5 rounded-xl border border-transparent hover:border-cyan-500/40 hover:bg-slate-100 dark:hover:bg-slate-800/70 flex items-start gap-2.5 text-left transition"
                              >
                                <div className="h-7 w-7 rounded-lg wb-accent-soft flex items-center justify-center shrink-0 mt-0.5">
                                  <Icon className="h-3.5 w-3.5 wb-accent-text" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                                    {label}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {desc}
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('studio')}
              title="Studio Images Illimité"
              className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'studio'
                  ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Wand2 className="h-3.5 w-3.5 wb-accent-text" />
              <span className="hidden sm:inline">Studio</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('workspace')}
              title="Google Workspace"
              className={`lg:hidden min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'workspace'
                  ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5 wb-accent-text" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('maps')}
              title="Carte & Lieux"
              className={`lg:hidden min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'maps'
                  ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <MapPin className="h-3.5 w-3.5 wb-accent-text" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('moderation')}
              title="Espace Modérateur"
              className={`lg:hidden min-h-[38px] px-2.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                activeTab === 'moderation'
                  ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 wb-accent-text" />
            </button>

            <button
              type="button"
              onClick={() => setShowSearch(true)}
              title="Recherche globale (Ctrl+K)"
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 wb-accent-text" />
              <span className="hidden sm:inline">Rechercher</span>
            </button>

            {pendingQueue.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSyncDrawer((s) => !s)}
                className="min-h-[38px] px-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Clock className="h-3.5 w-3.5" />
                <span className="tabular-nums">{pendingQueue.length}</span>
              </button>
            )}

            <PWAInstallButton
              compact
              onOpenGuide={() => setActiveTab('install')}
            />
            <button
              type="button"
              onClick={() =>
                handleThemeChange(
                  themeMode === 'dark' ? 'light' : 'dark',
                  accentColor,
                )
              }
              aria-label="Basculer le thème"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {themeMode === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            {isGuestOffline ? (
              <button
                type="button"
                onClick={() => setAuthModal('login')}
                className="min-h-[38px] px-3 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Se connecter</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  clearProfileSummaryCache();
                  setProfile(null);
                  logOut();
                }}
                title="Se déconnecter"
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-500 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Déconnexion</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Bandeau résilience hors connexion ou serveur indisponible */}
      {(!isOnline || !serverReachable) && (
        <div className="bg-amber-500/12 border-b border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs px-4 py-2 text-center flex flex-wrap items-center justify-center gap-2">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>
            {!isOnline
              ? 'Mode hors connexion actif — consultation du cache public local. Vos actions seront synchronisées dès le retour d’Internet.'
              : 'Serveur temporairement indisponible — mode résilient actif sans interruption. Vos actions seront synchronisées automatiquement.'}
          </span>
          {isOnline && !serverReachable && (
            <button
              type="button"
              onClick={async () => {
                const ok = await pingServerHealth();
                if (ok) {
                  setServerReachable(true);
                  await flushOfflineQueue();
                }
              }}
              className="font-semibold underline inline-flex items-center gap-1"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Réessayer</span>
            </button>
          )}
        </div>
      )}

      {/* Tiroir file de synchronisation */}
      {showSyncDrawer && pendingQueue.length > 0 && (
        <div className="max-w-7xl mx-auto px-4 pt-4">
          <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-amber-500/30 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                Actions en attente de synchronisation ({pendingQueue.length})
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline || !serverReachable || syncingQueue}
                  onClick={flushOfflineQueue}
                  className="px-3 py-1 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${syncingQueue ? 'animate-spin' : ''}`}
                  />
                  <span>Synchroniser maintenant</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowSyncDrawer(false)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
              {pendingQueue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{item.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      removeQueuedAction(item.id);
                      setPendingQueue(getOfflineQueue());
                    }}
                    className="text-rose-500 hover:underline shrink-0"
                  >
                    Annuler
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Corps principal */}
      <div className="max-w-7xl mx-auto px-4 pt-6 grid lg:grid-cols-12 gap-6">
        <aside className="hidden lg:block lg:col-span-3 space-y-4">
          <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-4 flex items-center gap-3">
            <Avatar
              src={profile.avatarUrl}
              name={profile.displayName}
              size="md"
              isOnline={isOnline && serverReachable}
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {profile.displayName}
              </div>
              <div className="text-xs text-slate-500 truncate">
                @{profile.pseudo}
              </div>
            </div>
          </div>

          <nav className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-2 space-y-1">
            {navItems.map(({id, label, Icon, badge}) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  if (id === 'profile') setViewedPseudo(null);
                }}
                className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium transition ${
                  activeTab === id
                    ? 'wb-accent-soft wb-accent-text font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </span>
                {badge !== undefined && badge > 0 && (
                  <span className="px-2 py-0.5 rounded-full wb-accent-bg text-slate-950 text-[11px] font-bold tabular-nums">
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </nav>

          <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                En ligne ({onlineMembers.filter((m) => m.id !== profile.id).length})
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('online')}
                className="wb-accent-text hover:underline font-medium"
              >
                Tout voir
              </button>
            </div>
            {recentMembers.filter((m) => m.id !== profile.id).length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Consultez l’onglet En ligne pour suivre l’activité des membres.
              </p>
            ) : (
              <div className="space-y-2">
                {recentMembers
                  .filter((m) => m.id !== profile.id)
                  .slice(0, 6)
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setViewedPseudo(m.pseudo);
                        setActiveTab('profile');
                      }}
                      className="w-full flex items-center gap-2.5 text-left hover:opacity-85 transition"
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
                          className={`text-[10px] truncate ${
                            m.isOnline
                              ? 'text-emerald-500 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {formatLastSeen(m.isOnline, m.lastSeenAt)}
                        </div>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </aside>

        <main className="lg:col-span-9 min-w-0">
          <Suspense fallback={<ViewFallback />}>
            {activeTab === 'feed' && (
              <FeedView
                currentUser={profile}
                posts={posts}
                isOnline={isOnline}
                serverReachable={serverReachable}
                initialFilter={feedSeed}
                onRefresh={loadAllData}
                onAddPendingPost={(pending) => {
                  setPosts((prev) => [pending, ...prev]);
                  setPendingQueue(getOfflineQueue());
                }}
                onUpdatePosts={(updater) => {
                  setPosts(updater);
                  setPendingQueue(getOfflineQueue());
                }}
                onUpdateProfileMood={(moodText) => {
                  setProfile((prev) =>
                    prev ? {...prev, moodText} : prev,
                  );
                  setPendingQueue(getOfflineQueue());
                }}
                onViewProfile={(pseudo) => {
                  setViewedPseudo(pseudo);
                  setActiveTab('profile');
                }}
              />
            )}

            {activeTab === 'discover' && (
              <DiscoverView
                posts={posts}
                questions={questions}
                albums={albums}
                photos={photos}
                recentMembers={recentMembers.filter((m) => m.id !== profile.id)}
                onViewProfile={(pseudo) => {
                  setViewedPseudo(pseudo);
                  setActiveTab('profile');
                }}
                onStartChat={handleStartChat}
                onNavigateTarget={handleExplorerNavigate}
              />
            )}

            {activeTab === 'online' && (
              <OnlineMembersView
                currentUser={profile}
                isOnline={isOnline && serverReachable}
                onViewProfile={(pseudo) => {
                  setViewedPseudo(pseudo);
                  setActiveTab('profile');
                }}
                onStartChat={handleStartChat}
              />
            )}

            {activeTab === 'discussions' && (
              <DiscussionsView
                currentUser={profile}
                questions={questions}
                isOnline={isOnline && serverReachable}
                initialMode={discussionSeed}
                onRefresh={loadAllData}
                onViewProfile={(pseudo) => {
                  setViewedPseudo(pseudo);
                  setActiveTab('profile');
                }}
              />
            )}

            {activeTab === 'messages' && (
              <MessagesView
                currentUser={profile}
                conversations={conversations}
                friends={friendsData.friends}
                activeConversationId={activeConvId}
                onSelectConversation={(id) => setActiveConvId(id)}
                incomingWsEvent={wsEvent}
                sendWsMessage={sendWsMessage}
                pendingImageToAttach={pendingChatImage}
                onConsumePendingImage={() => setPendingChatImage(null)}
                isOnline={isOnline}
                serverReachable={serverReachable}
                openGroupModalNonce={messagesGroupNonce}
                onRefreshConversations={loadAllData}
              />
            )}

            {activeTab === 'albums' && (
              <AlbumsView
                currentUser={profile}
                albums={albums}
                photos={photos}
                friends={friendsData.friends}
                isOnline={isOnline && serverReachable}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'friends' && (
              <FriendsView
                currentUser={profile}
                friendsData={friendsData}
                isOnline={isOnline && serverReachable}
                onRefresh={loadAllData}
                onViewProfile={(pseudo) => {
                  setViewedPseudo(pseudo);
                  setActiveTab('profile');
                }}
                onStartChat={handleStartChat}
              />
            )}

            {activeTab === 'notifications' && (
              <NotificationsView
                notifications={notifications}
                isOnline={isOnline && serverReachable}
                onRefresh={loadAllData}
                onNavigate={(tab) => setActiveTab(tab as AppTab)}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                currentUser={profile}
                viewedPseudo={viewedPseudo}
                isOnline={isOnline && serverReachable}
                initialSection={profileSectionSeed}
                onBackToSelf={() => setViewedPseudo(null)}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  saveProfileSummaryCache(updated);
                }}
                onThemeChange={handleThemeChange}
                onStartChat={handleStartChat}
              />
            )}

            {activeTab === 'studio' && (
              <ImageStudioView
                currentUser={profile}
                albums={albums}
                conversations={conversations}
                isOnline={isOnline}
                serverReachable={serverReachable}
                onPostPublished={(createdPost) => {
                  if (createdPost) {
                    setPosts((prev) => [createdPost, ...prev]);
                  }
                  setActiveTab('feed');
                }}
                onProfileUpdated={(updated) => {
                  setProfile(updated);
                  saveProfileSummaryCache(updated);
                }}
                onSendToConversation={(convId, dataUrl, caption) => {
                  setActiveConvId(convId);
                  setPendingChatImage({dataUrl, caption});
                  setActiveTab('messages');
                }}
                onRefresh={loadAllData}
              />
            )}

            {activeTab === 'workspace' && (
              <GoogleWorkspaceView
                currentUser={profile}
                initialTab={workspaceSeed}
              />
            )}

            {activeTab === 'maps' && (
              <MapsView
                onSharePlaceToFeed={
                  !isGuestOffline && isOnline && serverReachable
                    ? async (text) => {
                        const res = await safeApiFetch<{post: PostItem}>(
                          '/api/posts',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              content: text,
                              visibility: 'public',
                            }),
                          },
                        );
                        if (res.ok && res.data?.post) {
                          setPosts((prev) => [res.data!.post, ...prev]);
                        }
                      }
                    : undefined
                }
              />
            )}

            {activeTab === 'moderation' && (
              <ModeratorSpaceView
                currentUser={profile}
                isOnline={isOnline && serverReachable}
                onPostRemoved={loadAllData}
              />
            )}

            {activeTab === 'install' && (
              <InstallGuideView onBack={() => setActiveTab('feed')} />
            )}

            {activeTab === 'admin' && (
              <AdminView
                currentUser={profile}
                isOnline={isOnline && serverReachable}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Navigation mobile en zone pouce (< 15%) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-[#060913]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 items-center">
        {[
          {id: 'feed' as AppTab, label: 'Fil', Icon: Home},
          {id: 'discussions' as AppTab, label: 'Sujets', Icon: MessageSquareText},
          {
            id: 'messages' as AppTab,
            label: 'Messages',
            Icon: MessageCircle,
            badge: unreadMsgs,
          },
          {id: 'albums' as AppTab, label: 'Photos', Icon: Images},
          {
            id: isStaff ? ('admin' as AppTab) : ('profile' as AppTab),
            label: isStaff ? 'Admin' : 'Profil',
            Icon: isStaff ? Shield : User,
          },
        ].map(({id, label, Icon, badge}) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setActiveTab(id);
              if (id === 'profile') setViewedPseudo(null);
            }}
            className={`relative h-full flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              activeTab === id
                ? 'wb-accent-text font-semibold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="h-5 w-5" />
            <span>{label}</span>
            {badge !== undefined && badge > 0 && (
              <span className="absolute top-2 right-4 h-2 w-2 rounded-full wb-accent-bg" />
            )}
          </button>
        ))}
      </nav>

      {showSearch && (
        <GlobalSearchModal
          posts={posts}
          questions={questions}
          albums={albums}
          isOnline={isOnline}
          serverReachable={serverReachable}
          onClose={() => setShowSearch(false)}
          onNavigateTab={(tab) => setActiveTab(tab)}
          onViewProfile={(pseudo) => {
            setViewedPseudo(pseudo);
            setActiveTab('profile');
          }}
        />
      )}

      {authModal && (
        <AuthModal
          initialMode={authModal}
          serverReachable={serverReachable}
          onClose={() => setAuthModal(null)}
          onOfflineGuestMode={enterOfflineGuestMode}
          onSuccess={(serverProfile) => {
            setAuthModal(null);
            if (serverProfile) {
              setProfile(serverProfile);
              saveProfileSummaryCache(serverProfile);
            }
            loadAllData();
          }}
        />
      )}

      {pendingGooglePair && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 wb-accent-text shrink-0" />
                  <span>Valider la connexion Google</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Code d’appairage :{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {pendingGooglePair.pairCode}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingGooglePair(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {pendingGooglePair.status === 'done' ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-500">
                {pendingGooglePair.message ||
                  'Connexion transmise à votre autre navigateur ! Vous pouvez y retourner.'}
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {profile && profile.id > 0
                    ? `Vous êtes connecté en tant que ${profile.displayName}. Cliquez ci-dessous pour connecter votre autre navigateur.`
                    : 'Connectez-vous avec Google ici pour autoriser automatiquement votre autre navigateur.'}
                </p>
                {pendingGooglePair.message && (
                  <p className="text-xs text-rose-500 font-medium">
                    {pendingGooglePair.message}
                  </p>
                )}
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    disabled={pendingGooglePair.status === 'busy'}
                    onClick={async () => {
                      setPendingGooglePair((prev) =>
                        prev ? {...prev, status: 'busy', message: undefined} : null,
                      );
                      try {
                        if (!profile || profile.id <= 0) {
                          const res = await signInWithGoogle(true);
                          if (res.type === 'redirect') return;
                          if (res.type === 'use_inpage_gsi') {
                            throw new Error(res.reason);
                          }
                        }
                        const completeRes = await safeApiFetch<{
                          ok: boolean;
                          displayName?: string;
                        }>('/api/auth/google-handoff/complete', {
                          method: 'POST',
                          body: JSON.stringify({
                            handoffId: pendingGooglePair.handoffId,
                            pairCode: pendingGooglePair.pairCode,
                          }),
                        });
                        if (!completeRes.ok) {
                          throw new Error(
                            completeRes.error ||
                              'Validation de l’appairage expirée ou refusée.',
                          );
                        }
                        setPendingGooglePair((prev) =>
                          prev
                            ? {
                                ...prev,
                                status: 'done',
                                message: `Compte ${
                                  completeRes.data?.displayName || ''
                                } connecté sur votre autre navigateur !`,
                              }
                            : null,
                        );
                        void loadAllData();
                      } catch (err) {
                        setPendingGooglePair((prev) =>
                          prev
                            ? {
                                ...prev,
                                status: 'error',
                                message:
                                  err instanceof Error
                                    ? err.message
                                    : 'Impossible de valider la connexion.',
                              }
                            : null,
                        );
                      }
                    }}
                    className="w-full min-h-[44px] rounded-xl wb-accent-bg text-slate-950 font-semibold text-xs"
                  >
                    {pendingGooglePair.status === 'busy'
                      ? 'Validation en cours...'
                      : profile && profile.id > 0
                        ? `Autoriser l’autre navigateur (${profile.displayName})`
                        : 'Continuer avec Google et autoriser'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
