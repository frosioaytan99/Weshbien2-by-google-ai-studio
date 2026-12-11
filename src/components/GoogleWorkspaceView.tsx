import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  GraduationCap,
  LogOut,
  Mail,
  MessageSquare,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Send,
  StickyNote,
  Table2,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  clearWorkspaceAccessToken,
  connectGoogleWorkspace,
  getWorkspaceAccessToken,
  subscribeWorkspaceToken,
} from '../lib/firebase';
import {
  listWorkspaceBookmarks,
  removeWorkspaceBookmark,
  saveWorkspaceBookmark,
  type WorkspaceBookmarkItem,
  type WorkspaceProduct,
} from '../lib/firestoreSync';
import type {Profile} from '../types';
import {
  WorkspaceExtendedTabs,
  type ExtendedWorkspaceTab,
} from './WorkspaceExtendedTabs';

type WorkspaceTab = 'drive' | 'gmail' | 'sheets' | ExtendedWorkspaceTab;

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

interface GmailMessageSummary {
  id: string;
  threadId?: string;
  snippet?: string;
  subject: string;
  from: string;
  date: string;
  bodyText?: string;
}

interface SheetTabInfo {
  sheetId: number;
  title: string;
}

interface ConfirmPromptState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface GoogleWorkspaceViewProps {
  currentUser: Profile;
  initialTab?: {tab: WorkspaceTab; nonce: number} | null;
}

function decodeBase64UrlUtf8(encoded?: string): string {
  if (!encoded) return '';
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (base64.length % 4)) % 4;
    const binary = atob(base64 + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function extractGmailBody(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const p = payload as {
    mimeType?: string;
    body?: {data?: string};
    parts?: unknown[];
  };
  if (p.mimeType === 'text/plain' && p.body?.data) {
    return decodeBase64UrlUtf8(p.body.data);
  }
  if (Array.isArray(p.parts)) {
    for (const part of p.parts) {
      const found = extractGmailBody(part);
      if (found) return found;
    }
  }
  if (p.body?.data) {
    return decodeBase64UrlUtf8(p.body.data);
  }
  return '';
}

function formatBytes(sizeStr?: string): string {
  const n = Number(sizeStr);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} o`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Ko`;
  return `${(n / (1024 * 1024)).toFixed(1)} Mo`;
}

export const GoogleWorkspaceView: React.FC<GoogleWorkspaceViewProps> = ({
  currentUser,
  initialTab,
}) => {
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getWorkspaceAccessToken(),
  );
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<WorkspaceTab>(initialTab?.tab || 'drive');
  const [statusBanner, setStatusBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmPromptState | null>(
    null,
  );
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    if (initialTab?.tab) {
      setTab(initialTab.tab);
    }
  }, [initialTab]);

  // Google Drive state
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocBody, setNewDocBody] = useState('');

  // Gmail state
  const [gmailMessages, setGmailMessages] = useState<GmailMessageSummary[]>([]);
  const [selectedGmail, setSelectedGmail] =
    useState<GmailMessageSummary | null>(null);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  // Google Sheets state
  const [spreadsheets, setSpreadsheets] = useState<DriveFileItem[]>([]);
  const [selectedSheetId, setSelectedSheetId] = useState('');
  const [sheetTitle, setSheetTitle] = useState('');
  const [sheetTabs, setSheetTabs] = useState<SheetTabInfo[]>([]);
  const [activeSheetTab, setActiveSheetTab] = useState('');
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [sheetsLoading, setSheetsLoading] = useState(false);
  const [newRowInput, setNewRowInput] = useState('');
  const [newSheetTitle, setNewSheetTitle] = useState('');
  const [bookmarks, setBookmarks] = useState<WorkspaceBookmarkItem[]>([]);

  useEffect(() => {
    return subscribeWorkspaceToken(() => {
      setAccessToken(getWorkspaceAccessToken());
    });
  }, []);

  const reloadBookmarks = useCallback(async () => {
    try {
      const list = await listWorkspaceBookmarks();
      setBookmarks(list);
    } catch {
      // ignorer si utilisateur non vérifié
    }
  }, []);

  useEffect(() => {
    if (accessToken) {
      void reloadBookmarks();
    }
  }, [accessToken, reloadBookmarks]);

  const handlePinBookmark = useCallback(
    async (input: {
      product: WorkspaceProduct;
      resourceId: string;
      title: string;
      url?: string;
    }) => {
      try {
        const saved = await saveWorkspaceBookmark(input);
        if (saved) {
          setStatusBanner(`« ${saved.title} » épinglé dans vos favoris.`);
          await reloadBookmarks();
        } else {
          setErrorBanner(
            'Vérifiez votre compte Google pour enregistrer des favoris cloud.',
          );
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Enregistrement du favori impossible.',
        );
      }
    },
    [reloadBookmarks],
  );

  const handleRemoveBookmark = useCallback(
    async (id: string) => {
      try {
        await removeWorkspaceBookmark(id);
        await reloadBookmarks();
      } catch {
        setErrorBanner('Suppression du favori impossible.');
      }
    },
    [reloadBookmarks],
  );

  const authorizedFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const token = getWorkspaceAccessToken();
      if (!token) {
        throw new Error('Connexion Google Workspace requise.');
      }
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${token}`);
      const res = await fetch(url, {...init, headers});
      if (res.status === 401) {
        clearWorkspaceAccessToken();
        setAccessToken(null);
        throw new Error(
          'Session Google expirée. Reconnectez-vous avec Google pour continuer.',
        );
      }
      if (res.status === 403 && !url.includes('keep.googleapis.com')) {
        const cloned = res.clone();
        const data = (await cloned.json().catch(() => ({}))) as {
          error?: {
            message?: string;
            status?: string;
            details?: Array<{reason?: string}>;
          };
        };
        const errMsg = data.error?.message || '';
        const isInsufficient =
          errMsg.toLowerCase().includes('insufficient') ||
          errMsg.toLowerCase().includes('scope') ||
          data.error?.status === 'PERMISSION_DENIED' ||
          data.error?.details?.some((d) =>
            d.reason?.includes('SCOPE_INSUFFICIENT'),
          );
        if (isInsufficient) {
          clearWorkspaceAccessToken();
          setAccessToken(null);
          throw new Error(
            'Autorisations Google Workspace incomplètes : veuillez reconnecter Google Workspace pour accorder les permissions nécessaires.',
          );
        }
      }
      return res;
    },
    [],
  );

  const loadDriveFiles = useCallback(async () => {
    if (!accessToken) return;
    setDriveLoading(true);
    setErrorBanner('');
    try {
      const trimmed = driveQuery.trim().replace(/'/g, "\\'");
      const q = trimmed
        ? `trashed = false and name contains '${trimmed}'`
        : 'trashed = false';
      const params = new URLSearchParams({
        pageSize: '20',
        orderBy: 'modifiedTime desc',
        q,
        fields: 'files(id,name,mimeType,modifiedTime,size,webViewLink)',
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      );
      const data = (await res.json()) as {
        files?: DriveFileItem[];
        error?: {message?: string};
      };
      if (!res.ok) {
        throw new Error(data.error?.message || 'Erreur Google Drive.');
      }
      setDriveFiles(data.files || []);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Chargement Google Drive impossible.',
      );
    } finally {
      setDriveLoading(false);
    }
  }, [accessToken, driveQuery, authorizedFetch]);

  const loadGmailMessages = useCallback(async () => {
    if (!accessToken) return;
    setGmailLoading(true);
    setErrorBanner('');
    try {
      const listRes = await authorizedFetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=12',
      );
      const listData = (await listRes.json()) as {
        messages?: Array<{id: string}>;
        error?: {message?: string};
      };
      if (!listRes.ok) {
        throw new Error(listData.error?.message || 'Erreur Gmail.');
      }
      const ids = (listData.messages || []).slice(0, 12).map((m) => m.id);
      const details = await Promise.all(
        ids.map(async (id) => {
          const r = await authorizedFetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`,
          );
          const d = (await r.json()) as {
            id: string;
            threadId?: string;
            snippet?: string;
            payload?: {headers?: Array<{name: string; value: string}>};
          };
          const headers = d.payload?.headers || [];
          const findHeader = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())
              ?.value || '';
          return {
            id: d.id,
            threadId: d.threadId,
            snippet: d.snippet || '',
            subject: findHeader('Subject') || '(Sans objet)',
            from: findHeader('From') || 'Expéditeur inconnu',
            date: findHeader('Date') || '',
          } satisfies GmailMessageSummary;
        }),
      );
      setGmailMessages(details);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Chargement Gmail impossible.',
      );
    } finally {
      setGmailLoading(false);
    }
  }, [accessToken, authorizedFetch]);

  const loadSpreadsheetsList = useCallback(async () => {
    if (!accessToken) return;
    setSheetsLoading(true);
    setErrorBanner('');
    try {
      const params = new URLSearchParams({
        pageSize: '20',
        orderBy: 'modifiedTime desc',
        q: "trashed = false and mimeType = 'application/vnd.google-apps.spreadsheet'",
        fields: 'files(id,name,modifiedTime,webViewLink)',
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      );
      const data = (await res.json()) as {
        files?: DriveFileItem[];
        error?: {message?: string};
      };
      if (!res.ok) {
        throw new Error(data.error?.message || 'Erreur Google Sheets.');
      }
      const list = data.files || [];
      setSpreadsheets(list);
      if (list.length > 0 && !selectedSheetId) {
        setSelectedSheetId(list[0].id);
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Chargement Sheets impossible.',
      );
    } finally {
      setSheetsLoading(false);
    }
  }, [accessToken, authorizedFetch, selectedSheetId]);

  const loadSheetMetadataAndValues = useCallback(
    async (spreadsheetId: string, preferredTab?: string) => {
      if (!accessToken || !spreadsheetId) return;
      setSheetsLoading(true);
      setErrorBanner('');
      try {
        // Toujours lire les métadonnées pour connaître les noms réels des onglets
        const metaRes = await authorizedFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            spreadsheetId,
          )}?fields=properties.title,sheets.properties(sheetId,title)`,
        );
        const metaData = (await metaRes.json()) as {
          properties?: {title?: string};
          sheets?: Array<{properties?: {sheetId?: number; title?: string}}>;
          error?: {message?: string};
        };
        if (!metaRes.ok) {
          throw new Error(
            metaData.error?.message || 'Impossible de lire le classeur.',
          );
        }
        const tabs: SheetTabInfo[] = (metaData.sheets || [])
          .map((s) => ({
            sheetId: s.properties?.sheetId ?? 0,
            title: s.properties?.title || '',
          }))
          .filter((t) => Boolean(t.title));

        setSheetTitle(metaData.properties?.title || 'Feuille Google Sheets');
        setSheetTabs(tabs);

        const targetTab =
          (preferredTab && tabs.some((t) => t.title === preferredTab)
            ? preferredTab
            : tabs[0]?.title) || '';
        setActiveSheetTab(targetTab);

        if (targetTab) {
          const escapedTab = `'${targetTab.replace(/'/g, "''")}'`;
          const valRes = await authorizedFetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
              spreadsheetId,
            )}/values/${encodeURIComponent(`${escapedTab}!A1:H40`)}`,
          );
          const valData = (await valRes.json()) as {
            values?: string[][];
            error?: {message?: string};
          };
          if (!valRes.ok) {
            throw new Error(
              valData.error?.message || 'Impossible de lire les cellules.',
            );
          }
          setSheetRows(valData.values || []);
        } else {
          setSheetRows([]);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Lecture du classeur Google Sheets impossible.',
        );
      } finally {
        setSheetsLoading(false);
      }
    },
    [accessToken, authorizedFetch],
  );

  useEffect(() => {
    if (!accessToken) return;
    if (tab === 'drive') void loadDriveFiles();
    if (tab === 'gmail') void loadGmailMessages();
    if (tab === 'sheets') void loadSpreadsheetsList();
  }, [accessToken, tab, loadDriveFiles, loadGmailMessages, loadSpreadsheetsList]);

  useEffect(() => {
    if (accessToken && tab === 'sheets' && selectedSheetId) {
      void loadSheetMetadataAndValues(selectedSheetId);
    }
  }, [accessToken, tab, selectedSheetId, loadSheetMetadataAndValues]);

  const handleConnect = async () => {
    setConnecting(true);
    setAuthError('');
    setErrorBanner('');
    try {
      const res = await connectGoogleWorkspace();
      setAccessToken(res.accessToken);
      setStatusBanner('Google Workspace connecté avec succès.');
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Impossible de se connecter avec Google.',
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleOpenGmailDetail = async (msg: GmailMessageSummary) => {
    setSelectedGmail(msg);
    try {
      const res = await authorizedFetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
      );
      const data = (await res.json()) as {payload?: unknown};
      const bodyText = extractGmailBody(data.payload) || msg.snippet || '';
      setSelectedGmail({...msg, bodyText});
    } catch {
      // Conserver l'extrait en repli
    }
  };

  const runConfirmedAction = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    setErrorBanner('');
    setStatusBanner('');
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Opération impossible.',
      );
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const requestDriveUpload = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newDocTitle.trim() || `Note Weshbien2 - ${currentUser.pseudo}`;
    const body = newDocBody.trim();
    if (!body) return;

    setConfirmState({
      title: 'Créer un fichier dans Google Drive ?',
      description: `Un nouveau fichier texte « ${title}.txt » sera enregistré dans votre espace Google Drive.`,
      confirmLabel: 'Enregistrer sur Drive',
      onConfirm: async () => {
        const boundary = `wb2_boundary_${Date.now()}`;
        const metadata = JSON.stringify({
          name: title.endsWith('.txt') ? title : `${title}.txt`,
          mimeType: 'text/plain',
        });
        const multipartBody = [
          `--${boundary}`,
          'Content-Type: application/json; charset=UTF-8',
          '',
          metadata,
          `--${boundary}`,
          'Content-Type: text/plain; charset=UTF-8',
          '',
          body,
          `--${boundary}--`,
        ].join('\r\n');

        const res = await authorizedFetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
          {
            method: 'POST',
            headers: {
              'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: multipartBody,
          },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            error?: {message?: string};
          };
          throw new Error(
            err.error?.message || 'Création sur Google Drive refusée.',
          );
        }
        setNewDocTitle('');
        setNewDocBody('');
        setStatusBanner(`Fichier « ${title} » enregistré sur Google Drive.`);
        await loadDriveFiles();
      },
    });
  };

  const requestDriveDelete = (file: DriveFileItem) => {
    setConfirmState({
      title: 'Supprimer ce fichier de Google Drive ?',
      description: `Le fichier « ${file.name} » sera définitivement supprimé de votre Google Drive. Cette action est irréversible.`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`,
          {method: 'DELETE'},
        );
        if (!res.ok) {
          throw new Error('Suppression Google Drive impossible.');
        }
        setStatusBanner(`Fichier « ${file.name} » supprimé.`);
        await loadDriveFiles();
      },
    });
  };

  const requestSendGmail = (e: React.FormEvent) => {
    e.preventDefault();
    const to = mailTo.trim();
    const subject = mailSubject.trim();
    const body = mailBody.trim();
    if (!to || !subject || !body) return;

    setConfirmState({
      title: 'Envoyer cet e-mail via Gmail ?',
      description: `Destinataire : ${to}\nObjet : ${subject}\nCet e-mail sera envoyé depuis votre compte Gmail.`,
      confirmLabel: 'Confirmer l’envoi',
      onConfirm: async () => {
        const encodedSubject = `=?UTF-8?B?${btoa(
          unescape(encodeURIComponent(subject)),
        )}?=`;
        const rawMime = [
          `To: ${to}`,
          `Subject: ${encodedSubject}`,
          'Content-Type: text/plain; charset="UTF-8"',
          'MIME-Version: 1.0',
          '',
          body,
        ].join('\r\n');

        const res = await authorizedFetch(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({raw: encodeBase64UrlUtf8(rawMime)}),
          },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            error?: {message?: string};
          };
          throw new Error(err.error?.message || 'Envoi Gmail refusé.');
        }
        setMailTo('');
        setMailSubject('');
        setMailBody('');
        setStatusBanner(`E-mail envoyé à ${to}.`);
        await loadGmailMessages();
      },
    });
  };

  const requestTrashGmail = (msg: GmailMessageSummary) => {
    setConfirmState({
      title: 'Placer cet e-mail dans la corbeille Gmail ?',
      description: `Objet : « ${msg.subject} » (${msg.from}).`,
      confirmLabel: 'Mettre à la corbeille',
      danger: true,
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
            msg.id,
          )}/trash`,
          {method: 'POST'},
        );
        if (!res.ok) {
          throw new Error('Mise à la corbeille Gmail impossible.');
        }
        setSelectedGmail(null);
        setStatusBanner('Message déplacé dans la corbeille Gmail.');
        await loadGmailMessages();
      },
    });
  };

  const requestCreateSpreadsheet = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSheetTitle.trim();
    if (!title) return;

    setConfirmState({
      title: 'Créer une nouvelle feuille Google Sheets ?',
      description: `Un nouveau classeur nommé « ${title} » sera créé dans votre Google Drive.`,
      confirmLabel: 'Créer la feuille',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://sheets.googleapis.com/v4/spreadsheets',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({properties: {title}}),
          },
        );
        const data = (await res.json()) as {
          spreadsheetId?: string;
          error?: {message?: string};
        };
        if (!res.ok || !data.spreadsheetId) {
          throw new Error(
            data.error?.message || 'Création Google Sheets impossible.',
          );
        }
        setNewSheetTitle('');
        setStatusBanner(`Classeur « ${title} » créé.`);
        await loadSpreadsheetsList();
        setSelectedSheetId(data.spreadsheetId);
      },
    });
  };

  const requestAppendSheetRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSheetId || !activeSheetTab || !newRowInput.trim()) return;
    const cells = newRowInput
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (cells.length === 0) return;

    setConfirmState({
      title: 'Ajouter une ligne dans Google Sheets ?',
      description: `Classeur : « ${sheetTitle} » (onglet ${activeSheetTab})\nValeurs : ${cells.join(' | ')}`,
      confirmLabel: 'Ajouter la ligne',
      onConfirm: async () => {
        const escapedTab = `'${activeSheetTab.replace(/'/g, "''")}'`;
        const range = `${escapedTab}!A1`;
        const res = await authorizedFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            selectedSheetId,
          )}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({values: [cells]}),
          },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as {
            error?: {message?: string};
          };
          throw new Error(
            err.error?.message || 'Ajout de ligne Google Sheets impossible.',
          );
        }
        setNewRowInput('');
        setStatusBanner('Ligne ajoutée à la feuille Google Sheets.');
        await loadSheetMetadataAndValues(selectedSheetId, activeSheetTab);
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
            <FolderOpen className="h-5 w-5 wb-accent-text" />
            <span>Google Workspace Complet</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Accédez à Drive, Gmail, Sheets, Agenda, Docs, Slides, Forms, Tasks,
            Chat, Meet, Contacts, Classroom et Keep depuis Weshbien2, avec
            confirmation avant toute action.
          </p>
        </div>

        {accessToken && (
          <button
            type="button"
            onClick={() => {
              clearWorkspaceAccessToken();
              setDriveFiles([]);
              setGmailMessages([]);
              setSpreadsheets([]);
              setSelectedGmail(null);
            }}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-500 inline-flex items-center gap-1.5"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Déconnecter Workspace</span>
          </button>
        )}
      </div>

      {!accessToken ? (
        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 text-center space-y-4">
          <div className="max-w-lg mx-auto space-y-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Connectez votre compte Google pour accéder à tous vos outils Google Workspace
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Votre autorisation reste uniquement en mémoire pour la session en
              cours et aucune modification n’est effectuée sans votre
              confirmation explicite.
            </p>
          </div>

          {authError && (
            <div className="max-w-lg mx-auto rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 text-xs text-rose-500">
              {authError}
            </div>
          )}

          {errorBanner && (
            <div className="max-w-lg mx-auto rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-600 dark:text-amber-400">
              {errorBanner}
            </div>
          )}

          <div className="flex justify-center pt-1">
            <button
              type="button"
              disabled={connecting}
              onClick={handleConnect}
              className="inline-flex items-center gap-3 min-h-[44px] px-5 rounded-xl bg-white text-slate-800 border border-slate-300 shadow-sm hover:bg-slate-50 font-medium text-sm transition disabled:opacity-60"
            >
              <svg
                version="1.1"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 48 48"
                className="h-5 w-5 shrink-0"
              >
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>
                {connecting ? 'Connexion en cours...' : 'Sign in with Google'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Onglets Workspace */}
          <div className="flex flex-wrap gap-2">
            {[
              {id: 'drive' as WorkspaceTab, label: 'Drive', Icon: FolderOpen},
              {id: 'gmail' as WorkspaceTab, label: 'Gmail', Icon: Mail},
              {id: 'sheets' as WorkspaceTab, label: 'Sheets', Icon: FileSpreadsheet},
              {id: 'calendar' as WorkspaceTab, label: 'Agenda', Icon: Calendar},
              {id: 'docs' as WorkspaceTab, label: 'Docs', Icon: FileText},
              {id: 'slides' as WorkspaceTab, label: 'Slides', Icon: Presentation},
              {id: 'forms' as WorkspaceTab, label: 'Forms', Icon: ClipboardList},
              {id: 'tasks' as WorkspaceTab, label: 'Tasks', Icon: CheckCircle2},
              {id: 'chat' as WorkspaceTab, label: 'Chat', Icon: MessageSquare},
              {id: 'meet' as WorkspaceTab, label: 'Meet', Icon: Video},
              {id: 'contacts' as WorkspaceTab, label: 'Contacts', Icon: Users},
              {id: 'classroom' as WorkspaceTab, label: 'Classroom', Icon: GraduationCap},
              {id: 'keep' as WorkspaceTab, label: 'Keep', Icon: StickyNote},
              {id: 'bookmarks' as WorkspaceTab, label: `Favoris (${bookmarks.length})`, Icon: Bookmark},
            ].map(({id, label, Icon}) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  tab === id
                    ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                    : 'bg-white dark:bg-[#0E1422] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {statusBanner && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-500">
              {statusBanner}
            </div>
          )}
          {errorBanner && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-500 flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{errorBanner}</span>
              {(errorBanner.toLowerCase().includes('incomplète') ||
                errorBanner.toLowerCase().includes('insufficient') ||
                errorBanner.toLowerCase().includes('scope') ||
                errorBanner.toLowerCase().includes('permission')) && (
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={connecting}
                  className="px-3.5 py-1.5 rounded-xl wb-accent-bg text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 shrink-0 shadow-sm hover:opacity-95 transition"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${connecting ? 'animate-spin' : ''}`}
                  />
                  <span>Accorder les autorisations Google Workspace</span>
                </button>
              )}
            </div>
          )}

          {/* GOOGLE DRIVE */}
          {tab === 'drive' && (
            <div className="grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Fichiers Google Drive
                  </h3>
                  <button
                    type="button"
                    onClick={loadDriveFiles}
                    disabled={driveLoading}
                    className="text-xs wb-accent-text inline-flex items-center gap-1"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${driveLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Actualiser</span>
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={driveQuery}
                    onChange={(e) => setDriveQuery(e.target.value)}
                    placeholder="Rechercher un fichier sur Drive..."
                    className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={loadDriveFiles}
                    className="min-h-[40px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Chercher</span>
                  </button>
                </div>

                {driveLoading ? (
                  <p className="text-xs text-slate-500">
                    Chargement des fichiers Drive...
                  </p>
                ) : driveFiles.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aucun fichier trouvé.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {driveFiles.map((file) => (
                      <div
                        key={file.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 wb-accent-text shrink-0" />
                            <span className="truncate">{file.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatBytes(file.size)} ·{' '}
                            {file.modifiedTime
                              ? new Date(file.modifiedTime).toLocaleDateString(
                                  'fr-FR',
                                )
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {file.webViewLink && (
                            <a
                              href={file.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-cyan-400"
                              title="Ouvrir dans Google Drive"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => requestDriveDelete(file)}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500"
                            title="Supprimer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={requestDriveUpload}
                className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Plus className="h-4 w-4 wb-accent-text" />
                  <span>Enregistrer une note sur Drive</span>
                </h3>
                <input
                  type="text"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  placeholder="Titre du document (ex : Idées Weshbien2)"
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <textarea
                  rows={5}
                  value={newDocBody}
                  onChange={(e) => setNewDocBody(e.target.value)}
                  placeholder="Contenu texte à sauvegarder sur Google Drive..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
                  required
                />
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl wb-accent-bg text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="h-4 w-4" />
                  <span>Sauvegarder sur Google Drive</span>
                </button>
              </form>
            </div>
          )}

          {/* GMAIL */}
          {tab === 'gmail' && (
            <div className="grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Boîte de réception Gmail
                  </h3>
                  <button
                    type="button"
                    onClick={loadGmailMessages}
                    disabled={gmailLoading}
                    className="text-xs wb-accent-text inline-flex items-center gap-1"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${gmailLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Actualiser</span>
                  </button>
                </div>

                {gmailLoading ? (
                  <p className="text-xs text-slate-500">
                    Chargement de vos e-mails...
                  </p>
                ) : gmailMessages.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun message récent.</p>
                ) : (
                  <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                    {gmailMessages.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleOpenGmailDetail(m)}
                        className={`w-full text-left rounded-xl border p-3 transition ${
                          selectedGmail?.id === m.id
                            ? 'border-cyan-400/50 wb-accent-soft'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {m.subject}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {m.from}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-1 mt-0.5">
                          {m.snippet}
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {selectedGmail && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {selectedGmail.subject}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          De : {selectedGmail.from}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => requestTrashGmail(selectedGmail)}
                        className="px-2.5 py-1 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-medium inline-flex items-center gap-1 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Corbeille</span>
                      </button>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 max-h-48 overflow-y-auto">
                      {selectedGmail.bodyText || selectedGmail.snippet}
                    </pre>
                  </div>
                )}
              </div>

              <form
                onSubmit={requestSendGmail}
                className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Send className="h-4 w-4 wb-accent-text" />
                  <span>Envoyer un e-mail via Gmail</span>
                </h3>
                <input
                  type="email"
                  required
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="Destinataire (ex : ami@gmail.com)"
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  placeholder="Objet de l’e-mail"
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <textarea
                  rows={5}
                  required
                  value={mailBody}
                  onChange={(e) => setMailBody(e.target.value)}
                  placeholder="Votre message..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="w-full min-h-[42px] rounded-xl wb-accent-bg text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Envoyer via Gmail</span>
                </button>
              </form>
            </div>
          )}

          {/* GOOGLE SHEETS */}
          {tab === 'sheets' && (
            <div className="space-y-5">
              <div className="grid md:grid-cols-12 gap-4">
                <div className="md:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center gap-3">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Classeur :
                  </label>
                  <select
                    value={selectedSheetId}
                    onChange={(e) => setSelectedSheetId(e.target.value)}
                    className="flex-1 min-w-[180px] min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Choisir un classeur Google Sheets</option>
                    {spreadsheets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={loadSpreadsheetsList}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs wb-accent-text inline-flex items-center gap-1"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${sheetsLoading ? 'animate-spin' : ''}`}
                    />
                    <span>Actualiser</span>
                  </button>
                </div>

                <form
                  onSubmit={requestCreateSpreadsheet}
                  className="md:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 flex gap-2"
                >
                  <input
                    type="text"
                    value={newSheetTitle}
                    onChange={(e) => setNewSheetTitle(e.target.value)}
                    placeholder="Nouveau classeur Sheets..."
                    className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Créer</span>
                  </button>
                </form>
              </div>

              {selectedSheetId && (
                <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                      <Table2 className="h-4 w-4 wb-accent-text" />
                      <span>{sheetTitle || 'Google Sheets'}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {sheetTabs.map((t) => (
                        <button
                          key={t.sheetId}
                          type="button"
                          onClick={() =>
                            loadSheetMetadataAndValues(selectedSheetId, t.title)
                          }
                          className={`px-3 py-1 rounded-lg border text-xs font-medium ${
                            activeSheetTab === t.title
                              ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {t.title}
                        </button>
                      ))}
                    </div>
                  </div>

                  {sheetRows.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Aucune donnée dans l’onglet {activeSheetTab}.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                      <table className="min-w-full text-xs">
                        <tbody>
                          {sheetRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={
                                rIdx === 0
                                  ? 'bg-slate-100 dark:bg-slate-900 font-semibold'
                                  : 'border-t border-slate-200 dark:border-slate-800'
                              }
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="px-3 py-2 text-slate-800 dark:text-slate-200 whitespace-nowrap"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <form
                    onSubmit={requestAppendSheetRow}
                    className="flex flex-wrap gap-2 pt-2"
                  >
                    <input
                      type="text"
                      value={newRowInput}
                      onChange={(e) => setNewRowInput(e.target.value)}
                      placeholder="Ajouter une ligne (séparez les colonnes par ; ex : Camille ; Paris ; 2026)"
                      className="flex-1 min-w-[220px] min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Ajouter une ligne</span>
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {tab !== 'drive' && tab !== 'gmail' && tab !== 'sheets' && (
            <WorkspaceExtendedTabs
              tab={tab}
              authorizedFetch={authorizedFetch}
              requestConfirm={(req) => setConfirmState(req)}
              onStatus={(msg) => setStatusBanner(msg)}
              onError={(msg) => setErrorBanner(msg)}
              bookmarks={bookmarks}
              onPinBookmark={handlePinBookmark}
              onRemoveBookmark={handleRemoveBookmark}
            />
          )}
        </>
      )}

      {/* Boîte de confirmation obligatoire pour toute modification/suppression */}
      {confirmState && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <AlertTriangle
                  className={`h-5 w-5 shrink-0 ${
                    confirmState.danger ? 'text-rose-500' : 'wb-accent-text'
                  }`}
                />
                <span>{confirmState.title}</span>
              </div>
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
              {confirmState.description}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmState(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={runConfirmedAction}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold ${
                  confirmState.danger
                    ? 'bg-rose-500 text-white hover:bg-rose-600'
                    : 'wb-accent-bg text-slate-950'
                }`}
              >
                {confirmBusy ? 'Exécution...' : confirmState.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
