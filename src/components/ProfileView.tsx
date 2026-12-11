import React, {useEffect, useRef, useState} from 'react';
import {
  Award,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  MailCheck,
  Palette,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {copyWithFallback} from '../lib/clipboardFallback';
import {
  auth,
  changeUserPassword,
  deleteAuthUser,
  logOut,
  resendVerification,
} from '../lib/firebase';
import {
  formatFrenchDate,
  formatLastSeen,
  validateAndCompressImage,
} from '../lib/imageCompression';
import type {
  AccentColor,
  AlbumItem,
  PostItem,
  Profile,
  ThemeMode,
} from '../types';
import {Avatar} from './Avatar';

interface ProfileViewProps {
  currentUser: Profile;
  viewedPseudo: string | null;
  isOnline: boolean;
  initialSection?: {section: 'top' | 'theme' | 'vault'; nonce: number} | null;
  onBackToSelf: () => void;
  onProfileUpdated: (updated: Profile) => void;
  onThemeChange: (mode: ThemeMode, accent: AccentColor) => void;
  onStartChat: (profileId: number) => void;
}

const ACCENTS: Array<{id: AccentColor; label: string; hex: string}> = [
  {id: 'cyan', label: 'Cyan Néon', hex: '#06b6d4'},
  {id: 'emerald', label: 'Émeraude', hex: '#10b981'},
  {id: 'rose', label: 'Corail', hex: '#f43f5e'},
  {id: 'amber', label: 'Ambre', hex: '#f59e0b'},
  {id: 'blue', label: 'Cobalt', hex: '#3b82f6'},
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  currentUser,
  viewedPseudo,
  isOnline,
  initialSection,
  onBackToSelf,
  onProfileUpdated,
  onThemeChange,
  onStartChat,
}) => {
  const isSelf = !viewedPseudo || viewedPseudo === currentUser.pseudo;
  const [viewedProfile, setViewedProfile] = useState<Profile>(currentUser);
  const [userPosts, setUserPosts] = useState<PostItem[]>([]);
  const [userAlbums, setUserAlbums] = useState<AlbumItem[]>([]);
  const [friendsCount, setFriendsCount] = useState(0);
  const [restricted, setRestricted] = useState(false);

  const [pseudo, setPseudo] = useState(currentUser.pseudo);
  const [displayName, setDisplayName] = useState(currentUser.displayName);
  const [bio, setBio] = useState(currentUser.bio);
  const [moodText, setMoodText] = useState(currentUser.moodText || '');
  const [privacyProfile, setPrivacyProfile] = useState(
    currentUser.privacyProfile,
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Coffre secret de transfert accessible par le site
  const [vaultSummary, setVaultSummary] = useState<{
    codeCountRemaining: number;
    totalCodes: number;
    codesGeneratedAt: string | null;
    maskedHints: Array<{hint: string; used: boolean; usedAt: string | null}>;
    canSiteRevealCodes?: boolean;
    hasSiteManagedCodes?: boolean;
    siteManagedCodesUpdatedAt?: string | null;
    hasSecretNote: boolean;
    secretNoteUpdatedAt: string | null;
  } | null>(null);
  const [freshCodes, setFreshCodes] = useState<string[]>([]);
  const [revealedCodes, setRevealedCodes] = useState<
    Array<{code: string; hint: string; used: boolean; usedAt: string | null}>
  >([]);
  const [siteCodesDraft, setSiteCodesDraft] = useState('');
  const [revealedSiteCodes, setRevealedSiteCodes] = useState<string | null>(null);
  const [handoffData, setHandoffData] = useState<{
    transferToken: string;
    codeHint: string | null;
    expiresAt: string;
  } | null>(null);
  const [handoffCopied, setHandoffCopied] = useState<'link' | 'token' | null>(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const [vaultCopyHint, setVaultCopyHint] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultNoteDraft, setVaultNoteDraft] = useState('');
  const [vaultPassphrase, setVaultPassphrase] = useState('');
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [unlockedNote, setUnlockedNote] = useState<string | null>(null);
  const [showVaultPass, setShowVaultPass] = useState(false);

  const handoffLinkInputRef = useRef<HTMLInputElement | null>(null);
  const handoffTokenInputRef = useRef<HTMLInputElement | null>(null);
  const vaultCodesInputRef = useRef<HTMLInputElement | null>(null);
  const siteCodesAreaRef = useRef<HTMLTextAreaElement | null>(null);

  const loadTransferVault = async () => {
    if (!isOnline || currentUser.id <= 0 || !isSelf) return;
    const res = await safeApiFetch<NonNullable<typeof vaultSummary>>(
      '/api/account/transfer-vault',
    );
    if (res.ok && res.data) {
      setVaultSummary(res.data);
    }
  };

  useEffect(() => {
    const targetPseudo = viewedPseudo || currentUser.pseudo;
    if (!isOnline || currentUser.id <= 0) {
      setViewedProfile(currentUser);
      return;
    }
    (async () => {
      const res = await safeApiFetch<{
        profile?: Profile;
        posts?: PostItem[];
        albums?: AlbumItem[];
        friendsCount?: number;
        restricted?: boolean;
      }>(`/api/profiles/${targetPseudo}`);
      if (res.ok && res.data?.profile) {
        setViewedProfile(res.data.profile);
        setUserPosts(res.data.posts || []);
        setUserAlbums(res.data.albums || []);
        setFriendsCount(res.data.friendsCount || 0);
        setRestricted(Boolean(res.data.restricted));
      }
      if (isSelf) {
        await loadTransferVault();
      }
    })();
  }, [viewedPseudo, currentUser, isOnline, isSelf]);

  useEffect(() => {
    if (!initialSection) return;
    if (initialSection.section === 'top') {
      window.scrollTo({top: 0, behavior: 'smooth'});
      return;
    }
    const targetId =
      initialSection.section === 'vault' ? 'wb2-profile-vault' : 'wb2-profile-theme';
    const timer = setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [initialSection]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;
    setSaving(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<{profile: Profile}>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({
        pseudo: pseudo.trim().toLowerCase(),
        displayName: displayName.trim(),
        bio: bio.trim(),
        moodText: moodText.trim(),
        privacyProfile,
      }),
    });
    setSaving(false);
    if (!res.ok || !res.data?.profile) {
      setError(res.error || 'Mise à jour impossible.');
      return;
    }
    onProfileUpdated(res.data.profile);
    setMessage('Profil mis à jour.');
  };

  const handleUploadImage = async (
    field: 'avatarUrl' | 'coverUrl',
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file || !isOnline) return;
    setError('');
    try {
      const dataUrl = await validateAndCompressImage(
        file,
        field === 'avatarUrl' ? 512 : 1400,
      );
      const upRes = await safeApiFetch<{url: string}>('/api/upload', {
        method: 'POST',
        body: JSON.stringify({dataUrl}),
      });
      if (!upRes.ok || !upRes.data?.url) {
        setError(upRes.error || 'Échec upload.');
        return;
      }

      const res = await safeApiFetch<{profile: Profile}>('/api/me', {
        method: 'PATCH',
        body: JSON.stringify({[field]: upRes.data.url}),
      });
      if (!res.ok || !res.data?.profile) {
        setError(res.error || 'Erreur profil.');
        return;
      }
      onProfileUpdated(res.data.profile);
      setMessage('Image mise à jour.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur image.');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setError('Minimum 8 caractères pour le nouveau mot de passe.');
      return;
    }
    setError('');
    try {
      await changeUserPassword(newPassword);
      setNewPassword('');
      setMessage('Mot de passe modifié avec succès.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Reconnectez-vous récemment pour modifier votre mot de passe.',
      );
    }
  };

  const handleDeleteAccount = async () => {
    const res = await safeApiFetch('/api/me', {method: 'DELETE'});
    if (!res.ok) {
      setError(res.error || 'Suppression impossible.');
      return;
    }
    try {
      await deleteAuthUser();
    } catch {
      await logOut();
    }
  };

  const handleAddFriend = async () => {
    if (!isOnline) return;
    const res = await safeApiFetch('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({targetId: viewedProfile.id}),
    });
    setMessage(res.ok ? 'Demande d’amitié envoyée.' : res.error);
  };

  const handleGenerateTransferCodes = async () => {
    if (!isOnline || currentUser.id <= 0) return;
    setVaultBusy(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<
      NonNullable<typeof vaultSummary> & {codes: string[]}
    >('/api/account/transfer-vault/generate-codes', {method: 'POST'});
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Impossible de générer les codes de transfert.');
      return;
    }
    const generated = res.data.codes || [];
    setFreshCodes(generated);
    setRevealedCodes(
      generated.map((code) => ({
        code,
        hint: `WB2-••••-${code.slice(-4)}`,
        used: false,
        usedAt: null,
      })),
    );
    setVaultSummary(res.data);
    setMessage(
      '6 codes de transfert générés et enregistrés de façon chiffrée sur le site : vous pouvez les réafficher ou transférer votre compte à tout moment.',
    );
  };

  const handleRevealVaultCodes = async () => {
    if (!isOnline || currentUser.id <= 0) return;
    setVaultBusy(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<{
      codes: Array<{
        code: string;
        hint: string;
        used: boolean;
        usedAt: string | null;
      }>;
      siteManagedCodesText: string | null;
      legacyOnly?: boolean;
    }>('/api/account/transfer-vault/reveal', {method: 'POST'});
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Impossible de récupérer vos codes enregistrés.');
      return;
    }
    setRevealedCodes(res.data.codes || []);
    setRevealedSiteCodes(res.data.siteManagedCodesText ?? '');
    if (res.data.siteManagedCodesText) {
      setSiteCodesDraft(res.data.siteManagedCodesText);
    }
    if (res.data.legacyOnly) {
      setMessage(
        'Ces anciens codes ont été créés avant le stockage réaffichable : cliquez sur « Générer 6 codes » pour que le site puisse les réafficher.',
      );
    } else if (
      (res.data.codes || []).length === 0 &&
      !res.data.siteManagedCodesText
    ) {
      setMessage('Aucun code enregistré pour le moment. Générez ou enregistrez vos codes ci-dessous.');
    }
  };

  const handleSaveSiteSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteCodesDraft.trim() || !isOnline) return;
    setVaultBusy(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<
      NonNullable<typeof vaultSummary> & {siteManagedCodesText: string}
    >('/api/account/transfer-vault/save-site-secret', {
      method: 'POST',
      body: JSON.stringify({text: siteCodesDraft.trim()}),
    });
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Enregistrement impossible.');
      return;
    }
    setVaultSummary(res.data);
    setRevealedSiteCodes(res.data.siteManagedCodesText);
    setMessage('Codes personnels enregistrés : le site y a accès pour vos transferts.');
  };

  const handleDeleteSiteSecret = async () => {
    setVaultBusy(true);
    setError('');
    const res = await safeApiFetch<NonNullable<typeof vaultSummary>>(
      '/api/account/transfer-vault/site-secret',
      {method: 'DELETE'},
    );
    setVaultBusy(false);
    if (res.ok && res.data) {
      setVaultSummary(res.data);
      setRevealedSiteCodes(null);
      setSiteCodesDraft('');
      setMessage('Codes personnels retirés du coffre site.');
    }
  };

  const handleCreateTransferHandoff = async () => {
    if (!isOnline || currentUser.id <= 0) return;
    setVaultBusy(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<
      NonNullable<typeof vaultSummary> & {
        transferToken: string;
        codeHint: string | null;
        expiresAt: string;
      }
    >('/api/account/transfer-vault/create-handoff', {method: 'POST'});
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Impossible de préparer le lien de transfert.');
      return;
    }
    setVaultSummary(res.data);
    setHandoffData({
      transferToken: res.data.transferToken,
      codeHint: res.data.codeHint,
      expiresAt: res.data.expiresAt,
    });
    setMessage('Lien de transfert rapide prêt (valable 10 min, usage unique).');
  };

  const handleSaveVaultNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vaultNoteDraft.trim() || vaultPassphrase.length < 6) {
      setError(
        'Saisissez un texte secret et une phrase secrète d’au moins 6 caractères.',
      );
      return;
    }
    setVaultBusy(true);
    setError('');
    setMessage('');
    const res = await safeApiFetch<NonNullable<typeof vaultSummary>>(
      '/api/account/transfer-vault/save-note',
      {
        method: 'POST',
        body: JSON.stringify({
          note: vaultNoteDraft.trim(),
          passphrase: vaultPassphrase,
        }),
      },
    );
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Enregistrement dans le coffre impossible.');
      return;
    }
    setVaultSummary(res.data);
    setVaultNoteDraft('');
    setVaultPassphrase('');
    setUnlockedNote(null);
    setMessage('Note personnelle chiffrée (AES-256-GCM) par votre phrase secrète.');
  };

  const handleUnlockVaultNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassphrase) return;
    setVaultBusy(true);
    setError('');
    const res = await safeApiFetch<{note: string}>(
      '/api/account/transfer-vault/unlock-note',
      {
        method: 'POST',
        body: JSON.stringify({passphrase: unlockPassphrase}),
      },
    );
    setVaultBusy(false);
    if (!res.ok || !res.data) {
      setError(res.error || 'Phrase secrète incorrecte.');
      return;
    }
    setUnlockedNote(res.data.note);
    setUnlockPassphrase('');
  };

  const handleDeleteVaultNote = async () => {
    setVaultBusy(true);
    setError('');
    const res = await safeApiFetch<NonNullable<typeof vaultSummary>>(
      '/api/account/transfer-vault/note',
      {method: 'DELETE'},
    );
    setVaultBusy(false);
    if (res.ok && res.data) {
      setVaultSummary(res.data);
      setUnlockedNote(null);
      setMessage('Note personnelle supprimée du coffre.');
    }
  };

  const handleDownloadCodes = (codesToExport: string[]) => {
    if (codesToExport.length === 0) return;
    const content = [
      `Weshbien2 — Codes de transfert de compte (@${currentUser.pseudo})`,
      `Exportés le : ${new Date().toLocaleString('fr-FR')}`,
      '',
      ...codesToExport.map((c, idx) => `${idx + 1}. ${c}`),
      '',
      'Chaque code est à usage unique pour transférer ou récupérer votre compte.',
    ].join('\n');
    const blob = new Blob([content], {type: 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weshbien2-codes-transfert-${currentUser.pseudo}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const firebaseUser = auth.currentUser;

  return (
    <div className="space-y-6">
      {!isSelf && (
        <button
          type="button"
          onClick={onBackToSelf}
          className="text-xs font-medium wb-accent-text hover:underline"
        >
          ← Revenir à mon profil
        </button>
      )}

      {/* Couverture + Entête */}
      <div className="rounded-2xl overflow-hidden bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800">
        <div className="relative h-44 sm:h-56 bg-slate-900">
          <img
            src={
              viewedProfile.coverUrl ||
              '/src/assets/images/weshbien_cover_urban_1796836228614.jpg'
            }
            alt="Photo de couverture"
            className="w-full h-full object-cover"
          />
          {isSelf && currentUser.id > 0 && (
            <label className="absolute bottom-3 right-3 px-3 py-1.5 rounded-xl bg-black/70 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-black/85">
              <Camera className="h-3.5 w-3.5" />
              <span>Changer la couverture</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleUploadImage('coverUrl', e)}
              />
            </label>
          )}
        </div>

        <div className="p-6">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-14 mb-4">
            <div className="relative">
              <Avatar
                src={viewedProfile.avatarUrl}
                name={viewedProfile.displayName}
                size="xl"
                isOnline={viewedProfile.isOnline}
              />
              {isSelf && currentUser.id > 0 && (
                <label className="absolute bottom-0 right-0 h-8 w-8 rounded-full wb-accent-bg text-slate-950 flex items-center justify-center cursor-pointer shadow-md">
                  <Camera className="h-4 w-4" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => handleUploadImage('avatarUrl', e)}
                  />
                </label>
              )}
            </div>

            {!isSelf && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAddFriend}
                  className="min-h-[40px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
                >
                  Ajouter en ami
                </button>
                <button
                  type="button"
                  onClick={() => onStartChat(viewedProfile.id)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Message privé
                </button>
              </div>
            )}
          </div>

          <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-display">
            {viewedProfile.displayName}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-1">
            <span>@{viewedProfile.pseudo}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                viewedProfile.isOnline ? 'text-emerald-500 font-semibold' : ''
              }
            >
              {formatLastSeen(viewedProfile.isOnline, viewedProfile.lastSeenAt)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Membre depuis {formatFrenchDate(viewedProfile.createdAt)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{friendsCount} ami(s)</span>
          </div>

          {!restricted && viewedProfile.moodText && (
            <div className="mt-3 inline-flex items-center gap-1.5 text-xs wb-accent-text font-medium">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{viewedProfile.moodText}</span>
            </div>
          )}

          {restricted ? (
            <p className="mt-4 text-sm text-slate-500">
              Ce profil est restreint aux amis ou privé.
            </p>
          ) : (
            <>
              {viewedProfile.bio && (
                <p className="mt-4 text-sm text-slate-700 dark:text-slate-300 whitespace-pre-line">
                  {viewedProfile.bio}
                </p>
              )}

              {/* Statistiques & Badges d'activité */}
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span>
                    <strong className="text-slate-900 dark:text-white tabular-nums">
                      {userPosts.length}
                    </strong>{' '}
                    <span className="text-slate-500">publication(s)</span>
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white tabular-nums">
                      {userAlbums.length}
                    </strong>{' '}
                    <span className="text-slate-500">album(s)</span>
                  </span>
                  <span>
                    <strong className="text-slate-900 dark:text-white tabular-nums">
                      {friendsCount}
                    </strong>{' '}
                    <span className="text-slate-500">ami(s)</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg wb-accent-soft wb-accent-text font-semibold">
                    <Award className="h-3.5 w-3.5" />
                    <span>Membre Weshbien2</span>
                  </span>
                  {userPosts.length >= 1 && (
                    <span className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium">
                      Voix active
                    </span>
                  )}
                  {userAlbums.length >= 1 && (
                    <span className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium">
                      Photographe
                    </span>
                  )}
                  {friendsCount >= 2 && (
                    <span className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium">
                      Ambassadeur
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {message && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-600 dark:text-emerald-300 font-medium">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500 font-medium">
          {error}
        </div>
      )}

      {/* Paramètres et personnalisation (uniquement sur son propre profil) */}
      {isSelf && (
        <div className="grid lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <UserCheck className="h-4 w-4 wb-accent-text" />
              <span>Informations du profil &amp; confidentialité</span>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Pseudo unique
              </label>
              <input
                type="text"
                required
                value={pseudo}
                onChange={(e) => setPseudo(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Nom affiché
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Humeur du jour
              </label>
              <input
                type="text"
                maxLength={140}
                value={moodText}
                onChange={(e) => setMoodText(e.target.value)}
                placeholder="Ex: En mode musique & création..."
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Description personnelle
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Confidentialité du profil
              </label>
              <select
                value={privacyProfile}
                onChange={(e) =>
                  setPrivacyProfile(
                    e.target.value as 'public' | 'friends' | 'private',
                  )
                }
                className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-700 dark:text-slate-200"
              >
                <option value="public">Public (visible par tous)</option>
                <option value="friends">Amis uniquement</option>
                <option value="private">Privé</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={!isOnline || saving || currentUser.id <= 0}
              className="w-full min-h-[44px] rounded-xl wb-accent-bg text-slate-950 text-sm font-semibold disabled:opacity-50"
            >
              {saving ? 'Enregistrement...' : 'Enregistrer le profil'}
            </button>
          </form>

          <div className="space-y-6">
            <div
              id="wb2-profile-theme"
              className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Palette className="h-4 w-4 wb-accent-text" />
                <span>Apparence &amp; couleur principale</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onThemeChange('dark', currentUser.accentColor)
                  }
                  className={`min-h-[42px] rounded-xl border text-xs font-semibold ${
                    currentUser.themeMode === 'dark'
                      ? 'wb-accent-soft wb-accent-text wb-accent-border'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Dark Neon (Sombre)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onThemeChange('light', currentUser.accentColor)
                  }
                  className={`min-h-[42px] rounded-xl border text-xs font-semibold ${
                    currentUser.themeMode === 'light'
                      ? 'wb-accent-soft wb-accent-text wb-accent-border'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Mode Clair
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                {ACCENTS.map((acc) => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() =>
                      onThemeChange(currentUser.themeMode, acc.id)
                    }
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-2 ${
                      currentUser.accentColor === acc.id
                        ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span
                      className="h-3 w-3 rounded-full"
                      style={{backgroundColor: acc.hex}}
                    />
                    <span>{acc.label}</span>
                    {currentUser.accentColor === acc.id && (
                      <Check className="h-3.5 w-3.5" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {currentUser.id > 0 && (
              <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <KeyRound className="h-4 w-4 wb-accent-text" />
                  <span>Sécurité du compte</span>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    E-mail : {currentUser.email || 'Associé au compte'}
                  </span>
                  {firebaseUser?.emailVerified || currentUser.isVerified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-500 font-medium">
                      <MailCheck className="h-3.5 w-3.5" />
                      Vérifié
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await resendVerification();
                        setMessage('E-mail de vérification renvoyé.');
                      }}
                      className="wb-accent-text hover:underline font-medium"
                    >
                      Vérifier l’adresse
                    </button>
                  )}
                </div>

                <form onSubmit={handlePasswordChange} className="flex gap-2">
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Nouveau mot de passe (8+ car.)"
                    className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!newPassword}
                    className="min-h-[40px] px-3 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium disabled:opacity-40"
                  >
                    Modifier
                  </button>
                </form>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="text-xs text-rose-500 hover:underline inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Supprimer définitivement mon compte</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 bg-rose-500/10 rounded-xl p-3">
                      <span className="text-xs text-rose-500 font-medium inline-flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        Confirmer la suppression ?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="text-xs text-slate-500"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteAccount}
                          className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                        >
                          Supprimer
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {currentUser.id > 0 && (
              <div
                id="wb2-profile-vault"
                className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <ShieldCheck className="h-4 w-4 wb-accent-text" />
                    <span>Coffre des codes de transfert (accessible par le site)</span>
                  </div>
                  {vaultSummary && (
                    <span className="text-[11px] font-semibold wb-accent-text tabular-nums">
                      {vaultSummary.codeCountRemaining}/{vaultSummary.totalCodes}{' '}
                      actif(s)
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Le site conserve vos codes chiffrés côté serveur : réaffichez-les
                  à tout moment, enregistrez vos propres codes personnels ou créez
                  un lien de transfert en 1 clic si vous changez d’appareil.
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={vaultBusy || !isOnline}
                    onClick={handleGenerateTransferCodes}
                    className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${vaultBusy ? 'animate-spin' : ''}`}
                    />
                    <span>Générer 6 codes de transfert</span>
                  </button>

                  <button
                    type="button"
                    disabled={vaultBusy || !isOnline}
                    onClick={handleRevealVaultCodes}
                    className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Eye className="h-3.5 w-3.5 wb-accent-text" />
                    <span>Afficher mes codes enregistrés</span>
                  </button>

                  <button
                    type="button"
                    disabled={vaultBusy || !isOnline}
                    onClick={handleCreateTransferHandoff}
                    className="min-h-[38px] px-3.5 rounded-xl border border-cyan-500/40 wb-accent-soft wb-accent-text text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Lien / jeton de transfert rapide (10 min)</span>
                  </button>
                </div>

                {handoffData && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                        <Link2 className="h-3.5 w-3.5 wb-accent-text" />
                        <span>
                          Transfert automatique prêt ({handoffData.codeHint || 'Code actif'})
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setHandoffData(null);
                          setVaultCopyHint('');
                        }}
                        className="text-[11px] text-slate-400 hover:text-rose-500"
                      >
                        Masquer
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300">
                      Barre de lien 1-clic (copiez ou sélectionnez directement pour
                      l’ouvrir sur un autre navigateur) :
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        ref={handoffLinkInputRef}
                        type="text"
                        readOnly
                        value={`${window.location.origin}/#transfer=${encodeURIComponent(handoffData.transferToken)}`}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        aria-label="Barre du lien de transfert 1-clic"
                        className="flex-1 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const url = `${window.location.origin}/#transfer=${encodeURIComponent(handoffData.transferToken)}`;
                          const res = await copyWithFallback(
                            url,
                            handoffLinkInputRef.current,
                          );
                          setHandoffCopied('link');
                          setVaultCopyHint(
                            res === 'copied'
                              ? 'Lien de transfert copié !'
                              : 'Lien sélectionné dans la barre — appuyez sur Ctrl+C (ou maintenez pour copier).',
                          );
                          setTimeout(() => setHandoffCopied(null), 2400);
                        }}
                        className="min-h-[36px] px-3 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        {handoffCopied === 'link' ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {handoffCopied === 'link' ? 'Copié !' : 'Copier'}
                        </span>
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        ref={handoffTokenInputRef}
                        type="text"
                        readOnly
                        value={handoffData.transferToken}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        aria-label="Barre du jeton de transfert"
                        className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-[11px] text-slate-800 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await copyWithFallback(
                            handoffData.transferToken,
                            handoffTokenInputRef.current,
                          );
                          setHandoffCopied('token');
                          setVaultCopyHint(
                            res === 'copied'
                              ? 'Jeton copié !'
                              : 'Jeton sélectionné dans la barre — appuyez sur Ctrl+C.',
                          );
                          setTimeout(() => setHandoffCopied(null), 2400);
                        }}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>
                          {handoffCopied === 'token'
                            ? 'Jeton copié !'
                            : 'Copier jeton'}
                        </span>
                      </button>
                    </div>

                    {vaultCopyHint && (
                      <p className="text-[11px] wb-accent-text font-medium">
                        {vaultCopyHint}
                      </p>
                    )}
                  </div>
                )}

                {(revealedCodes.length > 0 || freshCodes.length > 0) && (
                  <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Vos codes enregistrés accessibles :
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadCodes(
                              revealedCodes.length > 0
                                ? revealedCodes.map((c) => c.code)
                                : freshCodes,
                            )
                          }
                          className="text-[11px] text-slate-600 dark:text-slate-300 font-semibold inline-flex items-center gap-1"
                        >
                          <Download className="h-3 w-3" />
                          <span>.txt</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFreshCodes([]);
                            setRevealedCodes([]);
                          }}
                          className="text-[11px] text-slate-400 hover:text-rose-500"
                        >
                          Masquer
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        ref={vaultCodesInputRef}
                        type="text"
                        readOnly
                        value={(revealedCodes.length > 0
                          ? revealedCodes.filter((c) => !c.used).map((c) => c.code)
                          : freshCodes
                        ).join(' , ')}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        aria-label="Barre de copie des codes de transfert"
                        className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 font-mono text-xs text-slate-900 dark:text-cyan-200"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const activeList =
                            revealedCodes.length > 0
                              ? revealedCodes
                                  .filter((c) => !c.used)
                                  .map((c) => c.code)
                              : freshCodes;
                          const res = await copyWithFallback(
                            activeList.join('\n'),
                            vaultCodesInputRef.current,
                          );
                          setCodesCopied(true);
                          setVaultCopyHint(
                            res === 'copied'
                              ? 'Codes copiés !'
                              : 'Codes sélectionnés dans la barre — appuyez sur Ctrl+C.',
                          );
                          setTimeout(() => setCodesCopied(false), 2200);
                        }}
                        className="min-h-[34px] px-3 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{codesCopied ? 'Copiés !' : 'Copier'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 font-mono text-xs text-slate-900 dark:text-cyan-200">
                      {(revealedCodes.length > 0
                        ? revealedCodes
                        : freshCodes.map((code) => ({
                            code,
                            hint: code,
                            used: false,
                            usedAt: null,
                          }))
                      ).map((entry) => (
                        <div
                          key={entry.code}
                          className={`rounded-lg px-2.5 py-1.5 border text-center select-all ${
                            entry.used
                              ? 'bg-slate-100/60 dark:bg-slate-900/60 border-slate-300 dark:border-slate-800 text-slate-400 line-through'
                              : 'bg-white/80 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {entry.code}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {vaultSummary &&
                  vaultSummary.maskedHints.length > 0 &&
                  revealedCodes.length === 0 &&
                  freshCodes.length === 0 && (
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      {vaultSummary.maskedHints.map((item, idx) => (
                        <div
                          key={`${item.hint}-${idx}`}
                          className={`rounded-lg px-2.5 py-1.5 border flex items-center justify-between font-mono ${
                            item.used
                              ? 'border-slate-200 dark:border-slate-800 text-slate-400 line-through'
                              : 'border-emerald-500/30 bg-emerald-500/5 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span>{item.hint}</span>
                          <span className="font-sans text-[10px]">
                            {item.used ? 'Utilisé' : 'Prêt'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {/* Codes personnels enregistrés et accessibles par le site */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 wb-accent-text" />
                      <span>Mes autres codes de transfert (gérés par le site)</span>
                    </span>
                    {vaultSummary?.hasSiteManagedCodes && (
                      <span className="text-[11px] text-emerald-500">
                        Enregistrés
                      </span>
                    )}
                  </div>

                  {revealedSiteCodes !== null && revealedSiteCodes !== '' && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                          Codes enregistrés sur le site :
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await copyWithFallback(
                                revealedSiteCodes,
                                siteCodesAreaRef.current,
                              );
                              setVaultCopyHint(
                                res === 'copied'
                                  ? 'Codes personnels copiés !'
                                  : 'Sélectionnés dans la barre — appuyez sur Ctrl+C.',
                              );
                            }}
                            className="wb-accent-text font-semibold inline-flex items-center gap-1"
                          >
                            <Copy className="h-3 w-3" />
                            <span>Copier</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevealedSiteCodes(null)}
                            className="text-slate-600 dark:text-slate-300 hover:underline"
                          >
                            Masquer
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteSiteSecret}
                            className="text-rose-500 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                      <textarea
                        ref={siteCodesAreaRef}
                        readOnly
                        rows={2}
                        value={revealedSiteCodes}
                        onFocus={(e) => e.currentTarget.select()}
                        onClick={(e) => e.currentTarget.select()}
                        className="w-full font-mono text-xs text-slate-900 dark:text-slate-100 bg-white/80 dark:bg-slate-950/70 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800"
                      />
                    </div>
                  )}

                  <form onSubmit={handleSaveSiteSecret} className="space-y-2">
                    <textarea
                      rows={2}
                      value={siteCodesDraft}
                      onChange={(e) => setSiteCodesDraft(e.target.value)}
                      placeholder="Saisissez d’autres codes de transfert ou de secours : le site les chiffre et vous les restitue sur votre compte..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={vaultBusy || !siteCodesDraft.trim()}
                        className="min-h-[36px] px-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold disabled:opacity-40"
                      >
                        Enregistrer pour le site
                      </button>
                    </div>
                  </form>
                </div>

                {/* Note optionnelle verrouillée uniquement par phrase personnelle */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 wb-accent-text" />
                      <span>Coffre privé supplémentaire (à phrase secrète)</span>
                    </span>
                    {vaultSummary?.hasSecretNote && (
                      <span className="text-[11px] text-emerald-500">
                        Coffre verrouillé actif
                      </span>
                    )}
                  </div>

                  {vaultSummary?.hasSecretNote && unlockedNote === null && (
                    <form onSubmit={handleUnlockVaultNote} className="flex gap-2">
                      <input
                        type="password"
                        value={unlockPassphrase}
                        onChange={(e) => setUnlockPassphrase(e.target.value)}
                        placeholder="Phrase secrète pour déverrouiller la note"
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <button
                        type="submit"
                        disabled={vaultBusy || !unlockPassphrase}
                        className="min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        <span>Ouvrir</span>
                      </button>
                    </form>
                  )}

                  {unlockedNote !== null && (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                          Contenu privé déverrouillé :
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setUnlockedNote(null)}
                            className="text-slate-600 dark:text-slate-300 hover:underline"
                          >
                            Verrouiller
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteVaultNote}
                            className="text-rose-500 hover:underline"
                          >
                            Supprimer
                          </button>
                        </div>
                      </div>
                      <pre className="whitespace-pre-wrap font-mono text-xs text-slate-900 dark:text-slate-100 bg-white/70 dark:bg-slate-950/60 p-2.5 rounded-lg">
                        {unlockedNote}
                      </pre>
                    </div>
                  )}

                  <form onSubmit={handleSaveVaultNote} className="space-y-2">
                    <textarea
                      rows={2}
                      value={vaultNoteDraft}
                      onChange={(e) => setVaultNoteDraft(e.target.value)}
                      placeholder="Note personnelle protégée uniquement par votre phrase secrète..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showVaultPass ? 'text' : 'password'}
                          value={vaultPassphrase}
                          onChange={(e) => setVaultPassphrase(e.target.value)}
                          placeholder="Phrase secrète (6+ car.)"
                          className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-3 pr-9 text-xs text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => setShowVaultPass((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                        >
                          {showVaultPass ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={
                          vaultBusy ||
                          !vaultNoteDraft.trim() ||
                          vaultPassphrase.length < 6
                        }
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      >
                        Chiffrer
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {!restricted && (userPosts.length > 0 || userAlbums.length > 0) && (
        <div className="grid md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Publications récentes ({userPosts.length})
            </h3>
            {userPosts.slice(0, 5).map((p) => (
              <div
                key={p.id}
                className="text-sm text-slate-700 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0"
              >
                <p>{p.content}</p>
                <span className="text-xs text-slate-500">
                  {formatFrenchDate(p.createdAt)}
                </span>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Albums photos ({userAlbums.length})
            </h3>
            {userAlbums.map((a) => (
              <div
                key={a.id}
                className="text-sm border-b border-slate-100 dark:border-slate-800 pb-2 last:border-0"
              >
                <div className="font-medium text-slate-900 dark:text-white">
                  {a.title}
                </div>
                <div className="text-xs text-slate-500">
                  Visibilité : {a.visibility}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
