import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Ban,
  CheckCheck,
  Clock,
  CornerUpLeft,
  Download,
  Flag,
  ImagePlus,
  Images,
  Mic,
  Pin,
  Plus,
  Search,
  Send,
  Smile,
  Square,
  Trash2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {isAudioAttachmentUrl} from '../lib/clipboardFallback';
import {
  formatFrenchDate,
  formatLastSeen,
  validateAndCompressImage,
} from '../lib/imageCompression';
import {enqueueOfflineAction} from '../lib/offline';
import type {
  ConversationItem,
  ConversationMemberItem,
  MessageItem,
  Profile,
} from '../types';
import {Avatar} from './Avatar';
import {ReportModal} from './ReportModal';

interface FriendOption {
  friendshipId: number;
  profile: {
    id: number;
    pseudo: string;
    displayName: string;
    avatarUrl?: string;
    isOnline?: boolean;
  };
}

interface PinnedMessagePayload {
  id: number;
  senderId: number;
  content: string;
  imageUrl: string;
  pinnedBy: string;
  pinnedAt: string;
}

interface MessagesViewProps {
  currentUser: Profile;
  conversations: ConversationItem[];
  friends?: FriendOption[];
  activeConversationId: number | null;
  onSelectConversation: (id: number) => void;
  incomingWsEvent: {type: string; payload: unknown} | null;
  sendWsMessage?: (msg: Record<string, unknown>) => void;
  pendingImageToAttach?: {dataUrl: string; caption?: string} | null;
  onConsumePendingImage?: () => void;
  isOnline: boolean;
  serverReachable: boolean;
  openGroupModalNonce?: number;
  onRefreshConversations: () => Promise<void>;
}

const QUICK_EMOJIS = ['❤️', '👍', '😂', '🔥', '😍', '🙌', '✨', '😎'];

export const MessagesView: React.FC<MessagesViewProps> = ({
  currentUser,
  conversations,
  friends = [],
  activeConversationId,
  onSelectConversation,
  incomingWsEvent,
  sendWsMessage,
  pendingImageToAttach,
  onConsumePendingImage,
  isOnline,
  serverReachable,
  openGroupModalNonce,
  onRefreshConversations,
}) => {
  const canReachServer = isOnline && serverReachable;
  const [messagesList, setMessagesList] = useState<MessageItem[]>([]);
  const [members, setMembers] = useState<ConversationMemberItem[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<PinnedMessagePayload | null>(
    null,
  );
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reportMsgId, setReportMsgId] = useState<number | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showGallery, setShowGallery] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showEmojis, setShowEmojis] = useState(false);
  const [replyTo, setReplyTo] = useState<{
    senderPseudo: string;
    excerpt: string;
  } | null>(null);

  // Salon de discussion en groupe
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupSelectedIds, setGroupSelectedIds] = useState<number[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  useEffect(() => {
    if (openGroupModalNonce) {
      setShowGroupModal(true);
    }
  }, [openGroupModalNonce]);

  // Notes vocales (MediaRecorder)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [typingPeers, setTypingPeers] = useState<
    Record<number, {pseudo: string; displayName: string; expiresAt: number}>
  >({});

  const endRef = useRef<HTMLDivElement | null>(null);
  const lastTypingSentAtRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevConvIdRef = useRef<number | null>(null);

  const draftKeyForConv = useCallback(
    (convId: number | null) =>
      convId ? `wb2_chat_draft_${currentUser.id}_${convId}` : null,
    [currentUser.id],
  );

  const sendTypingSignal = useCallback(
    (convId: number | null, isTyping: boolean) => {
      if (!convId || !sendWsMessage || !canReachServer) return;
      sendWsMessage({
        type: isTyping ? 'typing:start' : 'typing:stop',
        conversationId: convId,
      });
    },
    [sendWsMessage, canReachServer],
  );

  const stopTypingNow = useCallback(
    (convId: number | null = activeConversationId) => {
      if (typingIdleTimerRef.current) {
        clearTimeout(typingIdleTimerRef.current);
        typingIdleTimerRef.current = null;
      }
      if (lastTypingSentAtRef.current > 0) {
        lastTypingSentAtRef.current = 0;
        sendTypingSignal(convId, false);
      }
    },
    [activeConversationId, sendTypingSignal],
  );

  const loadMessages = async (convId: number) => {
    if (!canReachServer) return;
    setLoading(true);
    setError('');
    const [res, pinRes] = await Promise.all([
      safeApiFetch<{
        messages?: MessageItem[];
        members?: ConversationMemberItem[];
      }>(`/api/conversations/${convId}/messages`),
      safeApiFetch<{pinnedMessage?: PinnedMessagePayload | null}>(
        `/api/conversations/${convId}/pin`,
      ),
    ]);
    setLoading(false);
    if (!res.ok) {
      setError(res.error || 'Conversation inaccessible.');
      return;
    }
    setMessagesList(res.data?.messages || []);
    setMembers(res.data?.members || []);
    setPinnedMessage(pinRes.ok ? pinRes.data?.pinnedMessage || null : null);
    await onRefreshConversations();
  };

  useEffect(() => {
    if (
      prevConvIdRef.current &&
      prevConvIdRef.current !== activeConversationId
    ) {
      stopTypingNow(prevConvIdRef.current);
    }
    prevConvIdRef.current = activeConversationId;
    setTypingPeers({});
    setShowGallery(false);
    setReplyTo(null);
    setPinnedMessage(null);

    // Restaurer le brouillon auto-sauvegardé pour cette conversation
    const k = draftKeyForConv(activeConversationId);
    if (k) {
      try {
        setText(localStorage.getItem(k) || '');
      } catch {
        setText('');
      }
    } else {
      setText('');
    }

    if (activeConversationId && canReachServer) {
      loadMessages(activeConversationId);
    }
  }, [activeConversationId, canReachServer]);

  useEffect(() => {
    return () => {
      stopTypingNow(prevConvIdRef.current);
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [stopTypingNow]);

  // Nettoyer les indicateurs "en train d'écrire" expirés
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingPeers((prev) => {
        const next: typeof prev = {};
        let changed = false;
        for (const [k, v] of Object.entries(prev)) {
          if (v.expiresAt > now) {
            next[Number(k)] = v;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!incomingWsEvent) return;
    if (incomingWsEvent.type === 'conversation:new') {
      void onRefreshConversations();
      return;
    }
    if (!activeConversationId) return;

    if (incomingWsEvent.type === 'message:new') {
      const msg = incomingWsEvent.payload as MessageItem;
      if (msg.conversationId === activeConversationId) {
        setMessagesList((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
        );
        setTypingPeers((prev) => {
          if (!prev[msg.senderId]) return prev;
          const next = {...prev};
          delete next[msg.senderId];
          return next;
        });
      }
    } else if (incomingWsEvent.type === 'message:deleted') {
      const deleted = incomingWsEvent.payload as {
        id: number;
        conversationId: number;
      };
      if (deleted.conversationId === activeConversationId) {
        setMessagesList((prev) =>
          prev.map((m) =>
            m.id === deleted.id
              ? {...m, isDeleted: true, content: '', imageUrl: ''}
              : m,
          ),
        );
      }
    } else if (incomingWsEvent.type === 'message:read') {
      const info = incomingWsEvent.payload as {
        conversationId: number;
        profileId: number;
        readAt: string;
      };
      if (info.conversationId === activeConversationId) {
        setMembers((prev) =>
          prev.map((mem) =>
            mem.profileId === info.profileId
              ? {...mem, lastReadAt: info.readAt}
              : mem,
          ),
        );
      }
    } else if (incomingWsEvent.type === 'typing:update') {
      const info = incomingWsEvent.payload as {
        conversationId: number;
        profileId: number;
        pseudo: string;
        displayName: string;
        isTyping: boolean;
      };
      if (
        info.conversationId === activeConversationId &&
        info.profileId !== currentUser.id
      ) {
        setTypingPeers((prev) => {
          const next = {...prev};
          if (info.isTyping) {
            next[info.profileId] = {
              pseudo: info.pseudo,
              displayName: info.displayName,
              expiresAt: Date.now() + 4500,
            };
          } else {
            delete next[info.profileId];
          }
          return next;
        });
      }
    } else if (incomingWsEvent.type === 'conversation:pinned') {
      const info = incomingWsEvent.payload as {
        conversationId: number;
        pinnedMessage: PinnedMessagePayload | null;
      };
      if (info.conversationId === activeConversationId) {
        setPinnedMessage(info.pinnedMessage);
      }
    }
  }, [incomingWsEvent, activeConversationId, currentUser.id, onRefreshConversations]);

  useEffect(() => {
    if (!showGallery && !searchQuery) {
      endRef.current?.scrollIntoView({behavior: 'smooth'});
    }
  }, [messagesList.length, Object.keys(typingPeers).length, showGallery, searchQuery]);

  const activeConv = conversations.find((c) => c.id === activeConversationId);
  const otherMember = activeConv?.members.find(
    (m) => m.profileId !== currentUser.id,
  )?.profile;

  const uploadDataUrlToChat = useCallback(
    async (dataUrl: string) => {
      if (!canReachServer) {
        setError('Connexion requise pour envoyer un média.');
        return;
      }
      setUploadingImage(true);
      setError('');
      try {
        const res = await safeApiFetch<{url: string}>('/api/upload', {
          method: 'POST',
          body: JSON.stringify({dataUrl}),
        });
        if (!res.ok || !res.data?.url) {
          setError(res.error || 'Échec de l’envoi du média.');
          return;
        }
        setImageUrl(res.data.url);
      } finally {
        setUploadingImage(false);
      }
    },
    [canReachServer],
  );

  // Attacher automatiquement une photo venant du Studio Images / Perchance.org
  useEffect(() => {
    if (!pendingImageToAttach || !activeConversationId) return;
    const {dataUrl, caption} = pendingImageToAttach;
    onConsumePendingImage?.();
    if (caption && !text.trim()) {
      setText(caption);
    }
    void uploadDataUrlToChat(dataUrl);
  }, [
    pendingImageToAttach,
    activeConversationId,
    onConsumePendingImage,
    uploadDataUrlToChat,
    text,
  ]);

  const processImageFile = async (file: File) => {
    if (!canReachServer) {
      setError('Mode hors ligne : impossible d’envoyer une photo.');
      return;
    }
    setError('');
    try {
      const dataUrl = await validateAndCompressImage(file);
      await uploadDataUrlToChat(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur image.');
    }
  };

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processImageFile(file);
    e.target.value = '';
  };

  const handleStartVoiceRecording = async () => {
    if (!canReachServer || isRecording) return;
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Enregistrement vocal non supporté sur ce navigateur.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/ogg')
          ? 'audio/ogg'
          : '';
      const recorder = mimeCandidate
        ? new MediaRecorder(stream, {mimeType: mimeCandidate})
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) {
          clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        setIsRecording(false);
        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        if (blob.size < 400) return;
        const reader = new FileReader();
        reader.onload = async () => {
          await uploadDataUrlToChat(String(reader.result));
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      setRecordingSec(0);
      setIsRecording(true);
      recorder.start();
      recTimerRef.current = setInterval(() => {
        setRecordingSec((s) => s + 1);
      }, 1000);
    } catch {
      setError('Accès au microphone refusé ou indisponible.');
    }
  };

  const handleStopVoiceRecording = () => {
    if (mediaRecorderRef.current?.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await processImageFile(file);
          return;
        }
      }
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer?.files?.[0];
    if (file && file.type.startsWith('image/')) {
      await processImageFile(file);
    }
  };

  const handleTextChange = (val: string) => {
    setText(val);
    const k = draftKeyForConv(activeConversationId);
    if (k) {
      try {
        if (val.trim()) localStorage.setItem(k, val);
        else localStorage.removeItem(k);
      } catch {
        // ignorer
      }
    }
    if (!activeConversationId || !canReachServer) return;
    if (!val.trim()) {
      stopTypingNow(activeConversationId);
      return;
    }
    const now = Date.now();
    if (now - lastTypingSentAtRef.current > 2000) {
      lastTypingSentAtRef.current = now;
      sendTypingSignal(activeConversationId, true);
    }
    if (typingIdleTimerRef.current) {
      clearTimeout(typingIdleTimerRef.current);
    }
    typingIdleTimerRef.current = setTimeout(() => {
      stopTypingNow(activeConversationId);
    }, 2800);
  };

  const queueLocalMessage = (trimmed: string) => {
    if (!activeConversationId || !trimmed) return;
    const queued = enqueueOfflineAction({
      type: 'message',
      label: `Message privé : « ${trimmed.slice(0, 36)} »`,
      payload: {conversationId: activeConversationId, content: trimmed},
    });
    setMessagesList((prev) => [
      ...prev,
      {
        id: -Date.now(),
        conversationId: activeConversationId,
        senderId: currentUser.id,
        content: trimmed,
        imageUrl: '',
        isDeleted: false,
        createdAt: queued.createdAt,
        pendingSync: true,
      },
    ]);
    setText('');
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConversationId) return;
    const rawTrimmed = text.trim();
    if (!rawTrimmed && !imageUrl) return;
    setError('');
    stopTypingNow(activeConversationId);

    const finalContent = replyTo
      ? `↩ @${replyTo.senderPseudo} : « ${replyTo.excerpt} »\n${rawTrimmed}`.trim()
      : rawTrimmed;

    const k = draftKeyForConv(activeConversationId);
    if (k) {
      try {
        localStorage.removeItem(k);
      } catch {
        // ignorer
      }
    }

    if (!canReachServer) {
      queueLocalMessage(finalContent);
      setReplyTo(null);
      return;
    }

    const res = await safeApiFetch<{message: MessageItem}>(
      `/api/conversations/${activeConversationId}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({content: finalContent, imageUrl}),
      },
    );

    if (res.serverDown) {
      queueLocalMessage(finalContent);
      setReplyTo(null);
      return;
    }

    if (!res.ok || !res.data?.message) {
      setError(res.error || 'Envoi impossible.');
      return;
    }

    const sentMsg = res.data.message;
    setMessagesList((prev) =>
      prev.some((m) => m.id === sentMsg.id) ? prev : [...prev, sentMsg],
    );
    setText('');
    setImageUrl('');
    setReplyTo(null);
    setShowEmojis(false);
    await onRefreshConversations();
  };

  const handleDeleteMsg = async (msgId: number) => {
    if (!canReachServer) return;
    await safeApiFetch(`/api/messages/${msgId}`, {method: 'DELETE'});
  };

  const handlePinMsg = async (messageId: number | null) => {
    if (!activeConversationId || !canReachServer) return;
    const res = await safeApiFetch<{pinnedMessage: PinnedMessagePayload | null}>(
      `/api/conversations/${activeConversationId}/pin`,
      {
        method: 'POST',
        body: JSON.stringify({messageId}),
      },
    );
    if (res.ok && res.data) {
      setPinnedMessage(res.data.pinnedMessage);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReachServer || !groupTitle.trim() || groupSelectedIds.length === 0) {
      return;
    }
    setCreatingGroup(true);
    setError('');
    const res = await safeApiFetch<{conversation?: ConversationItem}>(
      '/api/conversations/group',
      {
        method: 'POST',
        body: JSON.stringify({
          title: groupTitle.trim(),
          memberIds: groupSelectedIds,
        }),
      },
    );
    setCreatingGroup(false);
    if (!res.ok || !res.data?.conversation) {
      setError(res.error || 'Création du groupe impossible.');
      return;
    }
    setGroupTitle('');
    setGroupSelectedIds([]);
    setShowGroupModal(false);
    await onRefreshConversations();
    onSelectConversation(res.data.conversation.id);
  };

  const handleBlockOther = async () => {
    if (!otherMember || !canReachServer || activeConv?.isGroup) return;
    const res = await safeApiFetch('/api/blocks', {
      method: 'POST',
      body: JSON.stringify({targetId: otherMember.id}),
    });
    if (res.ok) {
      await onRefreshConversations();
    }
  };

  const otherReadAt = members.find(
    (m) => m.profileId !== currentUser.id,
  )?.lastReadAt;

  const activeTypers = Object.values(typingPeers);
  const sharedPhotos = useMemo(
    () =>
      messagesList.filter(
        (m) =>
          !m.isDeleted &&
          Boolean(m.imageUrl) &&
          !isAudioAttachmentUrl(m.imageUrl),
      ),
    [messagesList],
  );
  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messagesList;
    return messagesList.filter(
      (m) => !m.isDeleted && m.content.toLowerCase().includes(q),
    );
  }, [messagesList, searchQuery]);

  const getSenderPseudo = (senderId: number): string => {
    if (senderId === currentUser.id) return currentUser.pseudo;
    return (
      members.find((m) => m.profileId === senderId)?.profile?.pseudo ||
      otherMember?.pseudo ||
      'membre'
    );
  };

  return (
    <div className="grid lg:grid-cols-12 gap-4 min-h-[560px]">
      {/* Liste des conversations + Création de groupe */}
      <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white font-display">
            Messages privés
          </h2>
          <div className="flex items-center gap-1.5">
            {canReachServer && friends.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGroupModal((v) => !v)}
                className="min-h-[32px] px-2.5 rounded-lg wb-accent-soft wb-accent-text text-xs font-semibold inline-flex items-center gap-1"
                title="Créer un salon de groupe avec vos amis"
              >
                <Users className="h-3.5 w-3.5" />
                <span>+ Groupe</span>
              </button>
            )}
            {!canReachServer && (
              <span className="inline-flex items-center gap-1 text-xs text-amber-500">
                <WifiOff className="h-3.5 w-3.5" />
                Hors ligne
              </span>
            )}
          </div>
        </div>

        {showGroupModal && (
          <form
            onSubmit={handleCreateGroup}
            className="rounded-xl border border-cyan-500/40 bg-cyan-500/5 p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-900 dark:text-white">
              <span>Nouveau salon de groupe</span>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="text-slate-400 hover:text-rose-500"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder="Nom du groupe (ex: Sortie Samedi)"
              className="w-full min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {friends.map((f) => {
                const picked = groupSelectedIds.includes(f.profile.id);
                return (
                  <button
                    key={f.profile.id}
                    type="button"
                    onClick={() =>
                      setGroupSelectedIds((prev) =>
                        picked
                          ? prev.filter((id) => id !== f.profile.id)
                          : [...prev, f.profile.id],
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[11px] border transition ${
                      picked
                        ? 'wb-accent-soft wb-accent-text wb-accent-border font-semibold'
                        : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    @{f.profile.pseudo}
                  </button>
                );
              })}
            </div>
            <button
              type="submit"
              disabled={
                creatingGroup || !groupTitle.trim() || groupSelectedIds.length === 0
              }
              className="w-full min-h-[34px] rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>
                {creatingGroup
                  ? 'Création...'
                  : `Créer (${groupSelectedIds.length} ami(s))`}
              </span>
            </button>
          </form>
        )}

        {conversations.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
            Aucune conversation. Rendez-vous dans « Amis » pour écrire à un
            membre.
          </p>
        ) : (
          <div className="space-y-1.5">
            {conversations.map((conv) => {
              const otherPeers = conv.members
                .filter((m) => m.profileId !== currentUser.id)
                .map((m) => m.profile)
                .filter((p): p is NonNullable<typeof p> => Boolean(p));
              const peer = otherPeers[0];
              const selected = conv.id === activeConversationId;
              const convLabel = conv.isGroup
                ? conv.title || 'Groupe'
                : peer?.displayName || 'Conversation';

              const groupOnlineCount = otherPeers.filter((p) => p.isOnline).length;
              const latestGroupLastSeen = otherPeers.reduce<string | null>(
                (latest, p) => {
                  if (!p.lastSeenAt) return latest;
                  if (!latest) return p.lastSeenAt;
                  return new Date(p.lastSeenAt).getTime() >
                    new Date(latest).getTime()
                    ? p.lastSeenAt
                    : latest;
                },
                null,
              );
              const convPresenceLabel = conv.isGroup
                ? groupOnlineCount > 0
                  ? `${groupOnlineCount} en ligne maintenant`
                  : formatLastSeen(false, latestGroupLastSeen)
                : formatLastSeen(peer?.isOnline, peer?.lastSeenAt);
              const convIsOnline = conv.isGroup
                ? groupOnlineCount > 0
                : Boolean(peer?.isOnline);

              const lastPreview = conv.lastMessage
                ? conv.lastMessage.isDeleted
                  ? 'Message supprimé'
                  : conv.lastMessage.content ||
                    (isAudioAttachmentUrl(conv.lastMessage.imageUrl)
                      ? '🎤 Note vocale'
                      : '📷 Photo envoyée')
                : 'Nouvelle conversation';

              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full p-3 rounded-xl flex items-center gap-3 text-left transition ${
                    selected
                      ? 'wb-accent-soft border wb-accent-border'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {conv.isGroup ? (
                    <div className="relative h-10 w-10 rounded-full wb-accent-soft border wb-accent-border flex items-center justify-center shrink-0">
                      <Users className="h-4 w-4 wb-accent-text" />
                      {convIsOnline && (
                        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#0E1422]" />
                      )}
                    </div>
                  ) : (
                    <Avatar
                      src={peer?.avatarUrl}
                      name={peer?.displayName || 'Membre'}
                      size="md"
                      isOnline={peer?.isOnline}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {convLabel}
                      </span>
                      {conv.unreadCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full wb-accent-bg text-slate-950 text-[11px] font-bold tabular-nums">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <div
                      className={`text-[11px] truncate ${
                        convIsOnline
                          ? 'text-emerald-500 font-medium'
                          : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {convPresenceLabel}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {lastPreview}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Fil de discussion */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (activeConv && canReachServer) setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={handleDrop}
        className="relative lg:col-span-8 rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
      >
        {isDraggingFile && (
          <div className="absolute inset-0 z-20 bg-slate-950/80 backdrop-blur-sm border-2 border-dashed border-cyan-400 flex flex-col items-center justify-center gap-2 text-cyan-300 text-sm font-semibold pointer-events-none">
            <ImagePlus className="h-8 w-8" />
            <span>Déposez la photo pour l’ajouter à la conversation</span>
          </div>
        )}

        {!activeConv ? (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500 text-center">
            Sélectionnez une conversation pour afficher les messages privés.
          </div>
        ) : (
          <>
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {activeConv.isGroup ? (
                  <div className="h-9 w-9 rounded-full wb-accent-soft border wb-accent-border flex items-center justify-center shrink-0">
                    <Users className="h-4 w-4 wb-accent-text" />
                  </div>
                ) : (
                  <Avatar
                    src={otherMember?.avatarUrl}
                    name={otherMember?.displayName || 'Membre'}
                    size="sm"
                    isOnline={otherMember?.isOnline}
                  />
                )}
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    {activeConv.isGroup
                      ? activeConv.title || 'Groupe'
                      : otherMember?.displayName || 'Membre'}
                  </div>
                  <div className="text-xs text-slate-500">
                    {activeTypers.length > 0 ? (
                      <span className="wb-accent-text font-semibold animate-pulse">
                        @{activeTypers[0].pseudo} est en train d’écrire...
                      </span>
                    ) : activeConv.isGroup ? (
                      (() => {
                        const groupPeers = activeConv.members
                          .filter((m) => m.profileId !== currentUser.id)
                          .map((m) => m.profile)
                          .filter((p): p is NonNullable<typeof p> => Boolean(p));
                        const onlineCount = groupPeers.filter(
                          (p) => p.isOnline,
                        ).length;
                        const latestSeen = groupPeers.reduce<string | null>(
                          (latest, p) => {
                            if (!p.lastSeenAt) return latest;
                            if (!latest) return p.lastSeenAt;
                            return new Date(p.lastSeenAt).getTime() >
                              new Date(latest).getTime()
                              ? p.lastSeenAt
                              : latest;
                          },
                          null,
                        );
                        return (
                          <span>
                            {activeConv.members.length} participant(s) ·{' '}
                            <span
                              className={
                                onlineCount > 0
                                  ? 'text-emerald-500 font-semibold'
                                  : ''
                              }
                            >
                              {onlineCount > 0
                                ? `${onlineCount} en ligne maintenant`
                                : formatLastSeen(false, latestSeen)}
                            </span>
                          </span>
                        );
                      })()
                    ) : (
                      <>
                        @{otherMember?.pseudo || 'membre'} ·{' '}
                        <span
                          className={
                            otherMember?.isOnline
                              ? 'text-emerald-500 font-semibold'
                              : ''
                          }
                        >
                          {formatLastSeen(
                            otherMember?.isOnline,
                            otherMember?.lastSeenAt,
                          )}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowSearch((s) => !s)}
                  title="Rechercher dans la conversation"
                  className={`min-h-[36px] px-2.5 rounded-xl border text-xs inline-flex items-center gap-1 ${
                    showSearch
                      ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowGallery((g) => !g)}
                  title="Photos partagées dans cette conversation"
                  className={`min-h-[36px] px-2.5 rounded-xl border text-xs inline-flex items-center gap-1.5 ${
                    showGallery
                      ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Images className="h-3.5 w-3.5" />
                  <span>Photos ({sharedPhotos.length})</span>
                </button>
                {otherMember && !activeConv.isGroup && (
                  <button
                    type="button"
                    onClick={handleBlockOther}
                    className="min-h-[36px] px-3 rounded-xl text-xs text-rose-500 hover:bg-rose-500/10 inline-flex items-center gap-1.5"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Bloquer</span>
                  </button>
                )}
              </div>
            </div>

            {pinnedMessage && (
              <div className="px-4 py-2 border-b border-cyan-500/30 bg-cyan-500/10 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="h-3.5 w-3.5 wb-accent-text shrink-0" />
                  <span className="truncate text-slate-800 dark:text-slate-100">
                    <strong>Épinglé</strong> (@{pinnedMessage.pinnedBy}) :{' '}
                    {pinnedMessage.content ||
                      (isAudioAttachmentUrl(pinnedMessage.imageUrl)
                        ? 'Note vocale'
                        : 'Photo')}
                  </span>
                </div>
                {canReachServer && (
                  <button
                    type="button"
                    onClick={() => void handlePinMsg(null)}
                    title="Désépingler"
                    className="text-slate-500 hover:text-rose-500 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {showSearch && (
              <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center gap-2">
                <Search className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrer les messages..."
                  className="flex-1 bg-transparent text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="text-xs text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {!canReachServer && (
              <div className="px-4 py-2 bg-amber-500/10 text-amber-600 dark:text-amber-300 text-xs">
                Mode hors ligne : vos messages rédigés ici seront mis en file
                d’attente et envoyés automatiquement au retour du serveur.
              </div>
            )}

            {showGallery ? (
              <div className="flex-1 p-4 overflow-y-auto max-h-[430px] space-y-3">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span>Photos partagées ({sharedPhotos.length})</span>
                  <button
                    type="button"
                    onClick={() => setShowGallery(false)}
                    className="wb-accent-text hover:underline"
                  >
                    Revenir aux messages
                  </button>
                </div>
                {sharedPhotos.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-8">
                    Aucune photo partagée dans cette conversation pour le moment.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {sharedPhotos.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setLightboxUrl(m.imageUrl)}
                        className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition"
                      >
                        <img
                          src={m.imageUrl}
                          alt="Photo partagée"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white">
                          @{getSenderPseudo(m.senderId)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[420px]">
                {loading ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Chargement des messages...
                  </p>
                ) : filteredMessages.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    {searchQuery
                      ? 'Aucun message ne correspond à votre recherche.'
                      : 'Aucun message pour le moment. Dites bonjour, envoyez une photo ou une note vocale !'}
                  </p>
                ) : (
                  filteredMessages.map((msg) => {
                    const isMine = msg.senderId === currentUser.id;
                    const isReadByPeer =
                      isMine &&
                      !msg.pendingSync &&
                      otherReadAt &&
                      new Date(otherReadAt) >= new Date(msg.createdAt);
                    const isVoice = isAudioAttachmentUrl(msg.imageUrl);

                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] rounded-2xl px-4 py-2.5 space-y-1.5 ${
                            isMine
                              ? 'wb-accent-soft border wb-accent-border text-slate-900 dark:text-slate-100'
                              : 'bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {activeConv.isGroup && !isMine && (
                            <div className="text-[10px] font-bold wb-accent-text">
                              @{getSenderPseudo(msg.senderId)}
                            </div>
                          )}
                          {msg.isDeleted ? (
                            <p className="text-xs italic text-slate-500">
                              Ce message a été supprimé.
                            </p>
                          ) : (
                            <>
                              {msg.imageUrl &&
                                (isVoice ? (
                                  <audio
                                    controls
                                    src={msg.imageUrl}
                                    className="max-w-full h-9"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxUrl(msg.imageUrl)}
                                    className="block rounded-xl overflow-hidden focus:outline-none hover:opacity-95 transition"
                                    title="Agrandir la photo"
                                  >
                                    <img
                                      src={msg.imageUrl}
                                      alt="Photo envoyée dans la conversation"
                                      loading="lazy"
                                      className="rounded-xl max-h-64 object-cover"
                                    />
                                  </button>
                                ))}
                              {msg.content && (
                                <p className="text-sm whitespace-pre-line">
                                  {msg.content}
                                </p>
                              )}
                            </>
                          )}

                          <div className="flex items-center justify-end gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            {msg.pendingSync ? (
                              <span className="inline-flex items-center gap-1 text-amber-500 font-medium">
                                <Clock className="h-3 w-3" />
                                En attente (non envoyé)
                              </span>
                            ) : (
                              <>
                                <span>{formatFrenchDate(msg.createdAt)}</span>
                                {!msg.isDeleted && canReachServer && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handlePinMsg(
                                        pinnedMessage?.id === msg.id ? null : msg.id,
                                      )
                                    }
                                    title={
                                      pinnedMessage?.id === msg.id
                                        ? 'Désépingler'
                                        : 'Épingler ce message'
                                    }
                                    className={`hover:text-cyan-400 ${
                                      pinnedMessage?.id === msg.id
                                        ? 'wb-accent-text'
                                        : ''
                                    }`}
                                  >
                                    <Pin className="h-3 w-3" />
                                  </button>
                                )}
                                {!msg.isDeleted && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReplyTo({
                                        senderPseudo: getSenderPseudo(
                                          msg.senderId,
                                        ),
                                        excerpt: (
                                          msg.content ||
                                          (isVoice ? '🎤 Note vocale' : '📷 Photo')
                                        ).slice(0, 60),
                                      })
                                    }
                                    title="Répondre en citant"
                                    className="hover:text-cyan-400"
                                  >
                                    <CornerUpLeft className="h-3 w-3" />
                                  </button>
                                )}
                                {isMine && (
                                  <CheckCheck
                                    className={`h-3.5 w-3.5 ${
                                      isReadByPeer
                                        ? 'wb-accent-text'
                                        : 'text-slate-400'
                                    }`}
                                  />
                                )}
                                {!msg.isDeleted && isMine && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMsg(msg.id)}
                                    title="Supprimer"
                                    className="hover:text-rose-500"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                                {!msg.isDeleted && !isMine && (
                                  <button
                                    type="button"
                                    onClick={() => setReportMsgId(msg.id)}
                                    title="Signaler ce message"
                                    className="hover:text-rose-500"
                                  >
                                    <Flag className="h-3 w-3" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {activeTypers.length > 0 && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl px-3.5 py-2 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-2">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-bounce" />
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-bounce"
                          style={{animationDelay: '150ms'}}
                        />
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-bounce"
                          style={{animationDelay: '300ms'}}
                        />
                      </span>
                      <span className="font-medium">
                        {activeTypers.map((t) => `@${t.pseudo}`).join(', ')} est en
                        train d’écrire...
                      </span>
                    </div>
                  </div>
                )}

                <div ref={endRef} />
              </div>
            )}

            <form
              onSubmit={handleSend}
              onPaste={handlePaste}
              className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2"
            >
              {replyTo && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 dark:bg-slate-900 px-3 py-1.5 text-xs">
                  <span className="truncate text-slate-600 dark:text-slate-300">
                    Réponse à <strong>@{replyTo.senderPseudo}</strong> : «{' '}
                    {replyTo.excerpt} »
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-slate-400 hover:text-rose-500"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {imageUrl && (
                <div className="flex items-center gap-2.5 text-xs text-slate-500">
                  {isAudioAttachmentUrl(imageUrl) ? (
                    <audio controls src={imageUrl} className="h-9 max-w-[240px]" />
                  ) : (
                    <img
                      src={imageUrl}
                      alt="Aperçu"
                      className="h-14 w-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                    />
                  )}
                  <div className="flex flex-col gap-0.5">
                    <span className="text-slate-700 dark:text-slate-200 font-medium">
                      {isAudioAttachmentUrl(imageUrl)
                        ? 'Note vocale prête à être envoyée'
                        : 'Photo prête à être envoyée'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="text-rose-500 hover:underline text-left"
                    >
                      Retirer
                    </button>
                  </div>
                </div>
              )}

              {isRecording && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-500 font-semibold">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-rose-500 animate-ping" />
                    Enregistrement vocal ({recordingSec}s)...
                  </span>
                  <button
                    type="button"
                    onClick={handleStopVoiceRecording}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white inline-flex items-center gap-1"
                  >
                    <Square className="h-3 w-3" />
                    <span>Terminer</span>
                  </button>
                </div>
              )}

              {uploadingImage && (
                <p className="text-xs wb-accent-text">
                  Préparation et envoi du fichier...
                </p>
              )}
              {error && <p className="text-xs text-rose-500">{error}</p>}

              {showEmojis && (
                <div className="flex flex-wrap gap-1.5 pb-1">
                  {QUICK_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleTextChange(`${text}${emoji}`)}
                      className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-base flex items-center justify-center"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2">
                <label
                  title="Envoyer une photo (ou collez/déposez une image)"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <ImagePlus className="h-4 w-4 wb-accent-text" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    disabled={!canReachServer || uploadingImage}
                    onChange={handlePickImage}
                  />
                </label>

                <button
                  type="button"
                  disabled={!canReachServer || uploadingImage}
                  onClick={
                    isRecording
                      ? handleStopVoiceRecording
                      : handleStartVoiceRecording
                  }
                  title={
                    isRecording
                      ? 'Arrêter la note vocale'
                      : 'Enregistrer une note vocale'
                  }
                  className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border transition disabled:opacity-40 ${
                    isRecording
                      ? 'bg-rose-600 border-rose-500 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isRecording ? (
                    <Square className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4 wb-accent-text" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowEmojis((v) => !v)}
                  title="Emojis rapides"
                  className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Smile className="h-4 w-4 wb-accent-text" />
                </button>

                <input
                  type="text"
                  value={text}
                  onChange={(e) => handleTextChange(e.target.value)}
                  onBlur={() => stopTypingNow(activeConversationId)}
                  placeholder="Écrire un message ou coller une photo (Ctrl+V)..."
                  className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={uploadingImage || (!text.trim() && !imageUrl)}
                  className="min-h-[42px] px-4 rounded-xl wb-accent-bg text-slate-950 text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Envoyer</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {/* Visionneuse plein écran des photos partagées */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl max-h-[90vh] flex flex-col items-center gap-3"
          >
            <img
              src={lightboxUrl}
              alt="Aperçu photo"
              className="max-h-[78vh] w-auto rounded-2xl border border-slate-800 shadow-2xl object-contain"
            />
            <div className="flex items-center gap-3">
              <a
                href={lightboxUrl}
                download={`weshbien2-photo-${Date.now()}.png`}
                className="min-h-[38px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="h-4 w-4" />
                <span>Télécharger</span>
              </a>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-700 bg-slate-900 text-white text-xs font-semibold"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {reportMsgId !== null && (
        <ReportModal
          targetType="message"
          targetId={reportMsgId}
          label="Message privé"
          onClose={() => setReportMsgId(null)}
        />
      )}
    </div>
  );
};
