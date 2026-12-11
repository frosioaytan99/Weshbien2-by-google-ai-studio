import React, {useCallback, useEffect, useState} from 'react';
import {
  Bookmark,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  FileText,
  MessageSquare,
  Plus,
  Presentation,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import type {WorkspaceBookmarkItem, WorkspaceProduct} from '../lib/firestoreSync';
import {WorkspaceClassroomKeepTabs} from './WorkspaceClassroomKeepTabs';

export type ExtendedWorkspaceTab =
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

export interface ConfirmPromptRequest {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceExtendedTabsProps {
  tab: ExtendedWorkspaceTab;
  authorizedFetch: (url: string, init?: RequestInit) => Promise<Response>;
  requestConfirm: (req: ConfirmPromptRequest) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  bookmarks: WorkspaceBookmarkItem[];
  onPinBookmark: (input: {
    product: WorkspaceProduct;
    resourceId: string;
    title: string;
    url?: string;
  }) => Promise<void>;
  onRemoveBookmark: (id: string) => Promise<void>;
}

interface CalendarEventItem {
  id: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  start?: {dateTime?: string; date?: string};
  end?: {dateTime?: string; date?: string};
}

interface DriveDocSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface TaskListItem {
  id: string;
  title: string;
}

interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
}

interface ChatSpaceItem {
  name: string;
  displayName?: string;
  spaceType?: string;
}

interface ChatMessageItem {
  name: string;
  text?: string;
  createTime?: string;
  sender?: {displayName?: string; name?: string};
}

interface ContactPersonItem {
  resourceName: string;
  names?: Array<{displayName?: string}>;
  emailAddresses?: Array<{value?: string}>;
  phoneNumbers?: Array<{value?: string}>;
}

function extractDocsPlainText(docJson: {
  body?: {
    content?: Array<{
      paragraph?: {
        elements?: Array<{textRun?: {content?: string}}>;
      };
    }>;
  };
}): string {
  const blocks = docJson.body?.content || [];
  const parts: string[] = [];
  for (const b of blocks) {
    const els = b.paragraph?.elements || [];
    const line = els.map((e) => e.textRun?.content || '').join('');
    if (line) parts.push(line);
  }
  return parts.join('');
}

export const WorkspaceExtendedTabs: React.FC<WorkspaceExtendedTabsProps> = ({
  tab,
  authorizedFetch,
  requestConfirm,
  onStatus,
  onError,
  bookmarks,
  onPinBookmark,
  onRemoveBookmark,
}) => {
  // Calendar
  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [evSummary, setEvSummary] = useState('');
  const [evDate, setEvDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [evStartTime, setEvStartTime] = useState('14:00');
  const [evLocation, setEvLocation] = useState('');

  // Docs
  const [docsList, setDocsList] = useState<DriveDocSummary[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [docContent, setDocContent] = useState('');
  const [docTitleInput, setDocTitleInput] = useState('');
  const [docAppendText, setDocAppendText] = useState('');
  const [docsLoading, setDocsLoading] = useState(false);

  // Slides
  const [slidesList, setSlidesList] = useState<DriveDocSummary[]>([]);
  const [selectedSlideId, setSelectedSlideId] = useState('');
  const [slideDeckInfo, setSlideDeckInfo] = useState<{
    title: string;
    slideCount: number;
  } | null>(null);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [slidesLoading, setSlidesLoading] = useState(false);

  // Forms
  const [formsList, setFormsList] = useState<DriveDocSummary[]>([]);
  const [selectedFormId, setSelectedFormId] = useState('');
  const [formDetail, setFormDetail] = useState<{
    title: string;
    responderUri?: string;
    questionsCount: number;
    responsesCount: number;
  } | null>(null);
  const [newFormTitle, setNewFormTitle] = useState('');
  const [formsLoading, setFormsLoading] = useState(false);

  // Tasks
  const [taskLists, setTaskLists] = useState<TaskListItem[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState('');
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [tasksLoading, setTasksLoading] = useState(false);

  // Chat
  const [chatSpaces, setChatSpaces] = useState<ChatSpaceItem[]>([]);
  const [selectedSpace, setSelectedSpace] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatPrereqError, setChatPrereqError] = useState('');

  // Meet
  const [meetSpace, setMeetSpace] = useState<{
    name?: string;
    meetingUri?: string;
    meetingCode?: string;
  } | null>(null);
  const [meetCopied, setMeetCopied] = useState(false);
  const [meetLookupName, setMeetLookupName] = useState('');

  // Contacts
  const [meContact, setMeContact] = useState<{
    name: string;
    email: string;
  } | null>(null);
  const [contacts, setContacts] = useState<ContactPersonItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactGivenName, setContactGivenName] = useState('');
  const [contactFamilyName, setContactFamilyName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // ---- LOADERS ----
  const loadCalendar = useCallback(async () => {
    setCalLoading(true);
    onError('');
    try {
      const nowIso = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const params = new URLSearchParams({
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '15',
        timeMin: nowIso,
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
      );
      const data = (await res.json()) as {
        items?: CalendarEventItem[];
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Erreur Google Agenda.');
      setEvents(data.items || []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Calendar.');
    } finally {
      setCalLoading(false);
    }
  }, [authorizedFetch, onError]);

  const loadDocsList = useCallback(async () => {
    setDocsLoading(true);
    onError('');
    try {
      const params = new URLSearchParams({
        pageSize: '20',
        orderBy: 'modifiedTime desc',
        q: "trashed = false and mimeType = 'application/vnd.google-apps.document'",
        fields: 'files(id,name,modifiedTime,webViewLink)',
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      );
      const data = (await res.json()) as {
        files?: DriveDocSummary[];
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Erreur Google Docs.');
      const list = data.files || [];
      setDocsList(list);
      if (list.length > 0 && !selectedDocId) setSelectedDocId(list[0].id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Docs.');
    } finally {
      setDocsLoading(false);
    }
  }, [authorizedFetch, onError, selectedDocId]);

  const loadDocContent = useCallback(
    async (docId: string) => {
      if (!docId) return;
      setDocsLoading(true);
      try {
        const res = await authorizedFetch(
          `https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}`,
        );
        const data = (await res.json()) as {
          body?: {
            content?: Array<{
              paragraph?: {elements?: Array<{textRun?: {content?: string}}>};
            }>;
          };
          error?: {message?: string};
        };
        if (!res.ok) throw new Error(data.error?.message || 'Lecture Doc impossible.');
        setDocContent(extractDocsPlainText(data));
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Lecture Google Docs impossible.');
      } finally {
        setDocsLoading(false);
      }
    },
    [authorizedFetch, onError],
  );

  const loadSlidesList = useCallback(async () => {
    setSlidesLoading(true);
    onError('');
    try {
      const params = new URLSearchParams({
        pageSize: '20',
        orderBy: 'modifiedTime desc',
        q: "trashed = false and mimeType = 'application/vnd.google-apps.presentation'",
        fields: 'files(id,name,modifiedTime,webViewLink)',
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      );
      const data = (await res.json()) as {
        files?: DriveDocSummary[];
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Erreur Google Slides.');
      const list = data.files || [];
      setSlidesList(list);
      if (list.length > 0 && !selectedSlideId) setSelectedSlideId(list[0].id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Slides.');
    } finally {
      setSlidesLoading(false);
    }
  }, [authorizedFetch, onError, selectedSlideId]);

  const loadSlideDetail = useCallback(
    async (presId: string) => {
      if (!presId) return;
      try {
        const res = await authorizedFetch(
          `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presId)}`,
        );
        const data = (await res.json()) as {
          title?: string;
          slides?: unknown[];
          error?: {message?: string};
        };
        if (!res.ok) throw new Error(data.error?.message || 'Lecture Slides impossible.');
        setSlideDeckInfo({
          title: data.title || 'Présentation',
          slideCount: Array.isArray(data.slides) ? data.slides.length : 0,
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Lecture Slides impossible.');
      }
    },
    [authorizedFetch, onError],
  );

  const loadFormsList = useCallback(async () => {
    setFormsLoading(true);
    onError('');
    try {
      const params = new URLSearchParams({
        pageSize: '20',
        orderBy: 'modifiedTime desc',
        q: "trashed = false and mimeType = 'application/vnd.google-apps.form'",
        fields: 'files(id,name,modifiedTime,webViewLink)',
      });
      const res = await authorizedFetch(
        `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
      );
      const data = (await res.json()) as {
        files?: DriveDocSummary[];
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Erreur Google Forms.');
      const list = data.files || [];
      setFormsList(list);
      if (list.length > 0 && !selectedFormId) setSelectedFormId(list[0].id);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Forms.');
    } finally {
      setFormsLoading(false);
    }
  }, [authorizedFetch, onError, selectedFormId]);

  const loadFormDetail = useCallback(
    async (formId: string) => {
      if (!formId.trim()) return;
      const safeFormId = encodeURIComponent(formId.trim());
      setFormsLoading(true);
      try {
        const [metaRes, respRes] = await Promise.all([
          authorizedFetch(`https://forms.googleapis.com/v1/forms/${safeFormId}`),
          authorizedFetch(
            `https://forms.googleapis.com/v1/forms/${safeFormId}/responses`,
          ),
        ]);
        const metaData = (await metaRes.json()) as {
          info?: {title?: string};
          responderUri?: string;
          items?: unknown[];
          error?: {message?: string};
        };
        if (!metaRes.ok) {
          throw new Error(metaData.error?.message || 'Lecture Google Form impossible.');
        }
        const respData = (await respRes.json().catch(() => ({}))) as {
          responses?: unknown[];
        };
        setFormDetail({
          title: metaData.info?.title || 'Formulaire Google',
          responderUri: metaData.responderUri,
          questionsCount: Array.isArray(metaData.items)
            ? metaData.items.length
            : 0,
          responsesCount: Array.isArray(respData.responses)
            ? respData.responses.length
            : 0,
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erreur Google Forms.');
      } finally {
        setFormsLoading(false);
      }
    },
    [authorizedFetch, onError],
  );

  const loadTaskLists = useCallback(async () => {
    setTasksLoading(true);
    onError('');
    try {
      const res = await authorizedFetch(
        'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
      );
      const data = (await res.json()) as {
        items?: TaskListItem[];
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Erreur Google Tasks.');
      const lists = data.items || [];
      setTaskLists(lists);
      if (lists.length > 0 && !selectedTaskListId) {
        setSelectedTaskListId(lists[0].id);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Tasks.');
    } finally {
      setTasksLoading(false);
    }
  }, [authorizedFetch, onError, selectedTaskListId]);

  const loadTasks = useCallback(
    async (listId: string) => {
      if (!listId) return;
      setTasksLoading(true);
      try {
        const res = await authorizedFetch(
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
            listId,
          )}/tasks?showCompleted=true`,
        );
        const data = (await res.json()) as {
          items?: TaskItem[];
          error?: {message?: string};
        };
        if (!res.ok) throw new Error(data.error?.message || 'Lecture tâches impossible.');
        setTasks(data.items || []);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Lecture Google Tasks impossible.');
      } finally {
        setTasksLoading(false);
      }
    },
    [authorizedFetch, onError],
  );

  const loadChatSpaces = useCallback(async () => {
    setChatLoading(true);
    setChatPrereqError('');
    onError('');
    try {
      const res = await authorizedFetch('https://chat.googleapis.com/v1/spaces');
      const data = (await res.json().catch(() => ({}))) as {
        spaces?: ChatSpaceItem[];
        error?: {message?: string; status?: string};
      };
      if (!res.ok) {
        const msg = data.error?.message || `Erreur HTTP ${res.status}`;
        if (
          res.status === 404 ||
          res.status === 403 ||
          msg.toLowerCase().includes('chat app not found') ||
          msg.toLowerCase().includes('workspace')
        ) {
          setChatPrereqError(msg);
          return;
        }
        throw new Error(msg);
      }
      const spaces = data.spaces || [];
      setChatSpaces(spaces);
      if (spaces.length > 0 && !selectedSpace) setSelectedSpace(spaces[0].name);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Chat.');
    } finally {
      setChatLoading(false);
    }
  }, [authorizedFetch, onError, selectedSpace]);

  const loadChatMessages = useCallback(
    async (spaceName: string) => {
      if (!spaceName) return;
      setChatLoading(true);
      try {
        const res = await authorizedFetch(
          `https://chat.googleapis.com/v1/${spaceName}/messages?pageSize=20`,
        );
        const data = (await res.json()) as {
          messages?: ChatMessageItem[];
          error?: {message?: string};
        };
        if (!res.ok) throw new Error(data.error?.message || 'Messages Chat inaccessibles.');
        setChatMessages(data.messages || []);
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Erreur messages Google Chat.');
      } finally {
        setChatLoading(false);
      }
    },
    [authorizedFetch, onError],
  );

  const loadContacts = useCallback(async () => {
    setContactsLoading(true);
    onError('');
    try {
      const [meRes, connRes] = await Promise.all([
        authorizedFetch(
          'https://people.googleapis.com/v1/people/me?personFields=names,emailAddresses',
        ),
        authorizedFetch(
          'https://people.googleapis.com/v1/people/me/connections?pageSize=30&personFields=names,emailAddresses,phoneNumbers',
        ),
      ]);
      const meData = (await meRes.json()) as {
        names?: Array<{displayName?: string}>;
        emailAddresses?: Array<{value?: string}>;
      };
      if (meRes.ok) {
        setMeContact({
          name: meData.names?.[0]?.displayName || 'Compte Google',
          email: meData.emailAddresses?.[0]?.value || '',
        });
      }
      const connData = (await connRes.json()) as {
        connections?: ContactPersonItem[];
        error?: {message?: string};
      };
      if (!connRes.ok) {
        throw new Error(connData.error?.message || 'Erreur Google Contacts.');
      }
      setContacts(connData.connections || []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Contacts.');
    } finally {
      setContactsLoading(false);
    }
  }, [authorizedFetch, onError]);

  useEffect(() => {
    if (tab === 'calendar') void loadCalendar();
    if (tab === 'docs') void loadDocsList();
    if (tab === 'slides') void loadSlidesList();
    if (tab === 'forms') void loadFormsList();
    if (tab === 'tasks') void loadTaskLists();
    if (tab === 'chat') void loadChatSpaces();
    if (tab === 'contacts') void loadContacts();
  }, [
    tab,
    loadCalendar,
    loadDocsList,
    loadSlidesList,
    loadFormsList,
    loadTaskLists,
    loadChatSpaces,
    loadContacts,
  ]);

  useEffect(() => {
    if (tab === 'docs' && selectedDocId) void loadDocContent(selectedDocId);
  }, [tab, selectedDocId, loadDocContent]);

  useEffect(() => {
    if (tab === 'slides' && selectedSlideId) void loadSlideDetail(selectedSlideId);
  }, [tab, selectedSlideId, loadSlideDetail]);

  useEffect(() => {
    if (tab === 'forms' && selectedFormId) void loadFormDetail(selectedFormId);
  }, [tab, selectedFormId, loadFormDetail]);

  useEffect(() => {
    if (tab === 'tasks' && selectedTaskListId) void loadTasks(selectedTaskListId);
  }, [tab, selectedTaskListId, loadTasks]);

  useEffect(() => {
    if (tab === 'chat' && selectedSpace) void loadChatMessages(selectedSpace);
  }, [tab, selectedSpace, loadChatMessages]);

  // ---- MUTATIONS WITH MANDATORY CONFIRMATION DIALOG ----
  const handleCreateCalendarEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSummary.trim() || !evDate) return;
    const startDt = new Date(`${evDate}T${evStartTime || '14:00'}:00`);
    const endDt = new Date(startDt.getTime() + 60 * 60 * 1000);
    requestConfirm({
      title: 'Ajouter cet événement à Google Agenda ?',
      description: `Titre : ${evSummary.trim()}\nDate : ${evDate} à ${evStartTime}`,
      confirmLabel: 'Créer l’événement',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://www.googleapis.com/calendar/v3/calendars/primary/events',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              summary: evSummary.trim(),
              location: evLocation.trim() || undefined,
              start: {dateTime: startDt.toISOString()},
              end: {dateTime: endDt.toISOString()},
            }),
          },
        );
        if (!res.ok) throw new Error('Création événement refusée.');
        setEvSummary('');
        setEvLocation('');
        onStatus('Événement ajouté dans Google Agenda.');
        await loadCalendar();
      },
    });
  };

  const handleDeleteCalendarEvent = (ev: CalendarEventItem) => {
    requestConfirm({
      title: 'Supprimer cet événement de Google Agenda ?',
      description: `Événement : « ${ev.summary || '(Sans titre)'} »`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
            ev.id,
          )}`,
          {method: 'DELETE'},
        );
        if (!res.ok) throw new Error('Suppression événement impossible.');
        onStatus('Événement supprimé de Google Agenda.');
        await loadCalendar();
      },
    });
  };

  const handleCreateDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitleInput.trim()) return;
    const title = docTitleInput.trim();
    requestConfirm({
      title: 'Créer un document Google Docs ?',
      description: `Un nouveau document « ${title} » sera créé dans votre compte Google.`,
      confirmLabel: 'Créer le Doc',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://docs.googleapis.com/v1/documents',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title}),
          },
        );
        const data = (await res.json()) as {documentId?: string};
        if (!res.ok || !data.documentId) {
          throw new Error('Création Google Docs impossible.');
        }
        setDocTitleInput('');
        onStatus(`Document « ${title} » créé.`);
        await loadDocsList();
        setSelectedDocId(data.documentId);
      },
    });
  };

  const handleAppendDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDocId || !docAppendText.trim()) return;
    const textToInsert = `${docAppendText.trim()}\n`;
    requestConfirm({
      title: 'Ajouter du texte dans ce Google Doc ?',
      description: `Le paragraphe sera inséré au début du document sélectionné.`,
      confirmLabel: 'Insérer le texte',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://docs.googleapis.com/v1/documents/${encodeURIComponent(
            selectedDocId,
          )}:batchUpdate`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              requests: [{insertText: {location: {index: 1}, text: textToInsert}}],
            }),
          },
        );
        if (!res.ok) throw new Error('Modification Google Docs impossible.');
        setDocAppendText('');
        onStatus('Texte ajouté au document Google Docs.');
        await loadDocContent(selectedDocId);
      },
    });
  };

  const handleCreateSlides = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckTitle.trim()) return;
    const title = newDeckTitle.trim();
    requestConfirm({
      title: 'Créer une présentation Google Slides ?',
      description: `Présentation : « ${title} »`,
      confirmLabel: 'Créer la présentation',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://slides.googleapis.com/v1/presentations',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title}),
          },
        );
        const data = (await res.json()) as {presentationId?: string};
        if (!res.ok || !data.presentationId) {
          throw new Error('Création Google Slides impossible.');
        }
        setNewDeckTitle('');
        onStatus(`Présentation « ${title} » créée.`);
        await loadSlidesList();
        setSelectedSlideId(data.presentationId);
      },
    });
  };

  const handleAddSlide = () => {
    if (!selectedSlideId) return;
    requestConfirm({
      title: 'Ajouter une diapositive à cette présentation ?',
      description: `Une nouvelle diapositive vierge sera ajoutée à « ${slideDeckInfo?.title || 'Présentation'} ».`,
      confirmLabel: 'Ajouter la diapositive',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(
            selectedSlideId,
          )}:batchUpdate`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({requests: [{createSlide: {}}]}),
          },
        );
        if (!res.ok) throw new Error('Ajout de diapositive impossible.');
        onStatus('Nouvelle diapositive ajoutée dans Google Slides.');
        await loadSlideDetail(selectedSlideId);
      },
    });
  };

  const handleCreateForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFormTitle.trim()) return;
    const title = newFormTitle.trim();
    requestConfirm({
      title: 'Créer un formulaire Google Forms ?',
      description: `Nom du formulaire : « ${title} »`,
      confirmLabel: 'Créer le formulaire',
      onConfirm: async () => {
        const res = await authorizedFetch('https://forms.googleapis.com/v1/forms', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({info: {title, documentTitle: title}}),
        });
        const data = (await res.json()) as {formId?: string};
        if (!res.ok || !data.formId) {
          throw new Error('Création Google Forms impossible.');
        }
        setNewFormTitle('');
        onStatus(`Formulaire « ${title} » créé.`);
        await loadFormsList();
        setSelectedFormId(data.formId);
      },
    });
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskListId || !newTaskTitle.trim()) return;
    const title = newTaskTitle.trim();
    requestConfirm({
      title: 'Ajouter une tâche dans Google Tasks ?',
      description: `Tâche : « ${title} »`,
      confirmLabel: 'Ajouter la tâche',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
            selectedTaskListId,
          )}/tasks`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title}),
          },
        );
        if (!res.ok) throw new Error('Ajout de tâche impossible.');
        setNewTaskTitle('');
        onStatus(`Tâche « ${title} » ajoutée.`);
        await loadTasks(selectedTaskListId);
      },
    });
  };

  const handleToggleTask = (task: TaskItem) => {
    const nextStatus = task.status === 'completed' ? 'needsAction' : 'completed';
    requestConfirm({
      title:
        nextStatus === 'completed'
          ? 'Marquer cette tâche comme terminée ?'
          : 'Rouvrir cette tâche ?',
      description: `Tâche : « ${task.title} »`,
      confirmLabel: 'Confirmer',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
            selectedTaskListId,
          )}/tasks/${encodeURIComponent(task.id)}`,
          {
            method: 'PATCH',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({status: nextStatus}),
          },
        );
        if (!res.ok) throw new Error('Mise à jour de tâche impossible.');
        await loadTasks(selectedTaskListId);
      },
    });
  };

  const handleDeleteTask = (task: TaskItem) => {
    requestConfirm({
      title: 'Supprimer cette tâche ?',
      description: `Tâche : « ${task.title} »`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
            selectedTaskListId,
          )}/tasks/${encodeURIComponent(task.id)}`,
          {method: 'DELETE'},
        );
        if (!res.ok) throw new Error('Suppression de tâche impossible.');
        await loadTasks(selectedTaskListId);
      },
    });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSpace || !chatDraft.trim()) return;
    const text = chatDraft.trim();
    requestConfirm({
      title: 'Envoyer ce message dans Google Chat ?',
      description: `Espace : ${selectedSpace}\nMessage : ${text}`,
      confirmLabel: 'Envoyer',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://chat.googleapis.com/v1/${selectedSpace}/messages`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({text}),
          },
        );
        if (!res.ok) throw new Error('Envoi Google Chat impossible.');
        setChatDraft('');
        onStatus('Message envoyé sur Google Chat.');
        await loadChatMessages(selectedSpace);
      },
    });
  };

  const handleCreateMeet = () => {
    requestConfirm({
      title: 'Créer une salle de réunion Google Meet ?',
      description:
        'Un nouveau lien de visioconférence Google Meet sera généré sur votre compte.',
      confirmLabel: 'Créer la réunion',
      onConfirm: async () => {
        const res = await authorizedFetch('https://meet.googleapis.com/v2/spaces', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({}),
        });
        const data = (await res.json()) as {
          name?: string;
          meetingUri?: string;
          meetingCode?: string;
          error?: {message?: string};
        };
        if (!res.ok || !data.meetingUri) {
          throw new Error(data.error?.message || 'Création Google Meet impossible.');
        }
        setMeetSpace(data);
        onStatus('Salle Google Meet prête.');
      },
    });
  };

  const handleLookupMeet = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = meetLookupName.trim();
    if (!raw) return;
    const spacePath = raw.startsWith('spaces/') ? raw : `spaces/${raw}`;
    try {
      const res = await authorizedFetch(
        `https://meet.googleapis.com/v2/${spacePath}`,
      );
      const data = (await res.json()) as {
        name?: string;
        meetingUri?: string;
        meetingCode?: string;
        error?: {message?: string};
      };
      if (!res.ok) throw new Error(data.error?.message || 'Salle Meet introuvable.');
      setMeetSpace(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Salle Meet introuvable.');
    }
  };

  const handleCreateContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactGivenName.trim()) return;
    requestConfirm({
      title: 'Ajouter ce contact dans Google Contacts ?',
      description: `Nom : ${contactGivenName.trim()} ${contactFamilyName.trim()}\nE-mail : ${contactEmail.trim() || '—'}`,
      confirmLabel: 'Créer le contact',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://people.googleapis.com/v1/people:createContact',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              names: [
                {
                  givenName: contactGivenName.trim(),
                  familyName: contactFamilyName.trim() || undefined,
                },
              ],
              ...(contactEmail.trim()
                ? {emailAddresses: [{value: contactEmail.trim()}]}
                : {}),
              ...(contactPhone.trim()
                ? {phoneNumbers: [{value: contactPhone.trim()}]}
                : {}),
            }),
          },
        );
        if (!res.ok) throw new Error('Création du contact refusée.');
        setContactGivenName('');
        setContactFamilyName('');
        setContactEmail('');
        setContactPhone('');
        onStatus('Contact enregistré dans Google Contacts.');
        await loadContacts();
      },
    });
  };

  // ---- RENDER ----
  if (tab === 'calendar') {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="h-4 w-4 wb-accent-text" />
              <span>Événements Google Agenda à venir</span>
            </h3>
            <button
              type="button"
              onClick={loadCalendar}
              disabled={calLoading}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${calLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun événement prochain.</p>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              {events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {ev.summary || '(Sans titre)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {ev.start?.dateTime
                        ? new Date(ev.start.dateTime).toLocaleString('fr-FR')
                        : ev.start?.date || ''}
                      {ev.location ? ` · ${ev.location}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-cyan-400"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteCalendarEvent(ev)}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500"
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
          onSubmit={handleCreateCalendarEvent}
          className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Plus className="h-4 w-4 wb-accent-text" />
            <span>Nouvel événement</span>
          </h3>
          <input
            type="text"
            required
            value={evSummary}
            onChange={(e) => setEvSummary(e.target.value)}
            placeholder="Titre (ex : Réunion Weshbien2)"
            className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={evDate}
              onChange={(e) => setEvDate(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="time"
              required
              value={evStartTime}
              onChange={(e) => setEvStartTime(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <input
            type="text"
            value={evLocation}
            onChange={(e) => setEvLocation(e.target.value)}
            placeholder="Lieu ou lien visio (optionnel)"
            className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="w-full min-h-[40px] rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
          >
            Planifier dans Google Agenda
          </button>
        </form>
      </div>
    );
  }

  if (tab === 'docs') {
    const activeDoc = docsList.find((d) => d.id === selectedDocId);
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="h-4 w-4 wb-accent-text" />
              <span>Vos Google Docs</span>
            </h3>
            <button
              type="button"
              onClick={loadDocsList}
              disabled={docsLoading}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${docsLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>
          <form onSubmit={handleCreateDoc} className="flex gap-2">
            <input
              type="text"
              value={docTitleInput}
              onChange={(e) => setDocTitleInput(e.target.value)}
              placeholder="Nouveau document Google Docs..."
              className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="min-h-[38px] px-3 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
            >
              Créer
            </button>
          </form>
          <div className="space-y-1.5 max-h-[320px] overflow-y-auto">
            {docsList.map((d) => (
              <div
                key={d.id}
                className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                  d.id === selectedDocId
                    ? 'wb-accent-soft border-cyan-400/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedDocId(d.id)}
                  className="text-left min-w-0 flex-1 text-xs font-semibold text-slate-900 dark:text-white truncate"
                >
                  {d.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPinBookmark({
                      product: 'docs',
                      resourceId: d.id,
                      title: d.name,
                      url: d.webViewLink,
                    })
                  }
                  title="Épingler aux favoris"
                  className="p-1.5 text-slate-400 hover:text-cyan-400"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {activeDoc?.name || 'Sélectionnez un document'}
            </h4>
            {activeDoc?.webViewLink && (
              <a
                href={activeDoc.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs wb-accent-text inline-flex items-center gap-1 shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Ouvrir</span>
              </a>
            )}
          </div>
          <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 min-h-[180px] max-h-[280px] overflow-y-auto">
            {docContent || 'Document vide ou en attente de chargement.'}
          </pre>
          {selectedDocId && (
            <form onSubmit={handleAppendDoc} className="flex gap-2">
              <input
                type="text"
                value={docAppendText}
                onChange={(e) => setDocAppendText(e.target.value)}
                placeholder="Insérer une note au début du document..."
                className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
              >
                Insérer
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  if (tab === 'slides') {
    const activeSlide = slidesList.find((s) => s.id === selectedSlideId);
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Presentation className="h-4 w-4 wb-accent-text" />
              <span>Présentations Google Slides</span>
            </h3>
            <button
              type="button"
              onClick={loadSlidesList}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${slidesLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>
          <form onSubmit={handleCreateSlides} className="flex gap-2">
            <input
              type="text"
              value={newDeckTitle}
              onChange={(e) => setNewDeckTitle(e.target.value)}
              placeholder="Nouvelle présentation Slides..."
              className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
            >
              Créer
            </button>
          </form>
          <div className="space-y-1.5 max-h-[320px] overflow-y-auto">
            {slidesList.map((s) => (
              <div
                key={s.id}
                className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                  s.id === selectedSlideId
                    ? 'wb-accent-soft border-cyan-400/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedSlideId(s.id)}
                  className="text-left min-w-0 flex-1 text-xs font-semibold text-slate-900 dark:text-white truncate"
                >
                  {s.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPinBookmark({
                      product: 'slides',
                      resourceId: s.id,
                      title: s.name,
                      url: s.webViewLink,
                    })
                  }
                  className="p-1.5 text-slate-400 hover:text-cyan-400"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4 h-fit">
          {slideDeckInfo ? (
            <>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {slideDeckInfo.title}
              </div>
              <p className="text-xs text-slate-500">
                Nombre de diapositives :{' '}
                <strong className="text-slate-900 dark:text-white">
                  {slideDeckInfo.slideCount}
                </strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleAddSlide}
                  className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Ajouter une diapositive</span>
                </button>
                {activeSlide?.webViewLink && (
                  <a
                    href={activeSlide.webViewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Ouvrir dans Slides</span>
                  </a>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Sélectionnez ou créez une présentation Google Slides.
            </p>
          )}
        </div>
      </div>
    );
  }

  if (tab === 'forms') {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardList className="h-4 w-4 wb-accent-text" />
              <span>Formulaires Google Forms</span>
            </h3>
            <button
              type="button"
              onClick={loadFormsList}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${formsLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>
          <form onSubmit={handleCreateForm} className="flex gap-2">
            <input
              type="text"
              value={newFormTitle}
              onChange={(e) => setNewFormTitle(e.target.value)}
              placeholder="Nouveau formulaire Google Forms..."
              className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
            >
              Créer
            </button>
          </form>
          <div className="space-y-1.5 max-h-[320px] overflow-y-auto">
            {formsList.map((f) => (
              <div
                key={f.id}
                className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                  f.id === selectedFormId
                    ? 'wb-accent-soft border-cyan-400/50'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedFormId(f.id)}
                  className="text-left min-w-0 flex-1 text-xs font-semibold text-slate-900 dark:text-white truncate"
                >
                  {f.name}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPinBookmark({
                      product: 'forms',
                      resourceId: f.id,
                      title: f.name,
                      url: f.webViewLink,
                    })
                  }
                  className="p-1.5 text-slate-400 hover:text-cyan-400"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit">
          {formDetail ? (
            <>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {formDetail.title}
              </h4>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Questions</div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white">
                    {formDetail.questionsCount}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 p-3 border border-slate-200 dark:border-slate-800">
                  <div className="text-slate-500">Réponses reçues</div>
                  <div className="text-lg font-bold wb-accent-text">
                    {formDetail.responsesCount}
                  </div>
                </div>
              </div>
              {formDetail.responderUri && (
                <a
                  href={formDetail.responderUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Ouvrir le lien de réponse</span>
                </a>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Sélectionnez ou créez un formulaire Google Forms.
            </p>
          )}
        </div>
      </div>
    );
  }

  if (tab === 'tasks') {
    return (
      <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 wb-accent-text" />
            <select
              value={selectedTaskListId}
              onChange={(e) => setSelectedTaskListId(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              {taskLists.map((l) => (
                <option key={l.id} value={l.id}>
                  Liste : {l.title}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => void loadTasks(selectedTaskListId)}
            className="text-xs wb-accent-text inline-flex items-center gap-1"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${tasksLoading ? 'animate-spin' : ''}`}
            />
            <span>Actualiser</span>
          </button>
        </div>

        <form onSubmit={handleCreateTask} className="flex gap-2">
          <input
            type="text"
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="Nouvelle tâche à faire..."
            className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
          >
            Ajouter
          </button>
        </form>

        <div className="space-y-2 max-h-[360px] overflow-y-auto">
          {tasks.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune tâche dans cette liste.</p>
          ) : (
            tasks.map((t) => (
              <div
                key={t.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => handleToggleTask(t)}
                  className="flex items-center gap-2.5 text-left min-w-0 flex-1"
                >
                  <CheckCircle2
                    className={`h-4 w-4 shrink-0 ${
                      t.status === 'completed'
                        ? 'text-emerald-500'
                        : 'text-slate-400'
                    }`}
                  />
                  <span
                    className={`text-xs truncate ${
                      t.status === 'completed'
                        ? 'line-through text-slate-400'
                        : 'text-slate-900 dark:text-white font-medium'
                    }`}
                  >
                    {t.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteTask(t)}
                  className="p-1.5 text-slate-400 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === 'chat') {
    return (
      <div className="space-y-4">
        {chatPrereqError && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 text-xs text-amber-700 dark:text-amber-300">
            <div className="font-bold">
              Configuration Google Chat requise (compte Workspace Business/Enterprise)
            </div>
            <p>
              L’API Google Chat nécessite un compte Google Workspace
              professionnel/éducation (les comptes @gmail.com personnels ne sont
              pas pris en charge par Google Chat API) ainsi que l’activation
              de l’application dans Google Cloud Console.
            </p>
            <p className="font-mono text-[11px] opacity-90">{chatPrereqError}</p>
            <a
              href="https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=crucial-module-4lhpf"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Configurer Google Chat dans Google Cloud Console</span>
            </a>
          </div>
        )}

        <div className="grid lg:grid-cols-12 gap-5">
          <div className="lg:col-span-4 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="h-4 w-4 wb-accent-text" />
                <span>Espaces Chat</span>
              </h3>
              <button
                type="button"
                onClick={loadChatSpaces}
                className="text-xs wb-accent-text"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${chatLoading ? 'animate-spin' : ''}`}
                />
              </button>
            </div>
            {chatSpaces.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun espace disponible.</p>
            ) : (
              <div className="space-y-1.5">
                {chatSpaces.map((sp) => (
                  <button
                    key={sp.name}
                    type="button"
                    onClick={() => setSelectedSpace(sp.name)}
                    className={`w-full text-left rounded-xl p-2.5 text-xs font-medium border ${
                      selectedSpace === sp.name
                        ? 'wb-accent-soft border-cyan-400/50 wb-accent-text'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {sp.displayName || sp.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="space-y-2 max-h-[280px] overflow-y-auto">
              {chatMessages.map((m) => (
                <div
                  key={m.name}
                  className="rounded-xl bg-slate-50 dark:bg-slate-900 p-2.5 text-xs"
                >
                  <div className="font-semibold text-slate-900 dark:text-white">
                    {m.sender?.displayName || m.sender?.name || 'Membre'}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{m.text}</p>
                </div>
              ))}
            </div>
            {selectedSpace && (
              <form onSubmit={handleSendChat} className="flex gap-2">
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(e) => setChatDraft(e.target.value)}
                  placeholder="Écrire dans Google Chat..."
                  className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
                />
                <button
                  type="submit"
                  className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Envoyer</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'meet') {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Video className="h-4 w-4 wb-accent-text" />
            <span>Créer une visioconférence Google Meet</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Générez instantanément une salle Google Meet sécurisée et partagez
            le lien dans vos messages privés Weshbien2.
          </p>
          <button
            type="button"
            onClick={handleCreateMeet}
            className="min-h-[42px] px-4 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-2"
          >
            <Video className="h-4 w-4" />
            <span>Créer une réunion Google Meet</span>
          </button>

          {meetSpace?.meetingUri && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-300">
                Réunion prête ({meetSpace.meetingCode || meetSpace.name})
              </div>
              <div className="text-xs font-mono break-all text-slate-900 dark:text-white">
                {meetSpace.meetingUri}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href={meetSpace.meetingUri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 rounded-lg wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Rejoindre Meet</span>
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(meetSpace.meetingUri!);
                    setMeetCopied(true);
                    setTimeout(() => setMeetCopied(false), 2000);
                  }}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{meetCopied ? 'Copié !' : 'Copier le lien'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onPinBookmark({
                      product: 'meet',
                      resourceId: meetSpace.meetingCode || meetSpace.name || 'meet',
                      title: `Meet ${meetSpace.meetingCode || ''}`.trim(),
                      url: meetSpace.meetingUri,
                    })
                  }
                  className="min-h-[36px] px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  <span>Épingler</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <form
          onSubmit={handleLookupMeet}
          className="lg:col-span-6 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
        >
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Consulter une salle Meet existante
          </h4>
          <input
            type="text"
            value={meetLookupName}
            onChange={(e) => setMeetLookupName(e.target.value)}
            placeholder="Identifiant de salle (ex : spaces/abc123)"
            className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
          >
            Vérifier la salle
          </button>
        </form>
      </div>
    );
  }

  if (tab === 'contacts') {
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 wb-accent-text" />
              <span>Google Contacts ({contacts.length})</span>
            </h3>
            <button
              type="button"
              onClick={loadContacts}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${contactsLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>
          {meContact && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 text-xs">
              Connecté en tant que <strong>{meContact.name}</strong> (
              {meContact.email})
            </div>
          )}
          <div className="space-y-2 max-h-[340px] overflow-y-auto">
            {contacts.map((c) => (
              <div
                key={c.resourceName}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs"
              >
                <div className="font-semibold text-slate-900 dark:text-white">
                  {c.names?.[0]?.displayName || 'Contact sans nom'}
                </div>
                <div className="text-slate-500">
                  {c.emailAddresses?.[0]?.value || 'Pas d’e-mail'}
                  {c.phoneNumbers?.[0]?.value
                    ? ` · ${c.phoneNumbers[0].value}`
                    : ''}
                </div>
              </div>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleCreateContact}
          className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
        >
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <UserPlus className="h-4 w-4 wb-accent-text" />
            <span>Ajouter un contact Google</span>
          </h4>
          <input
            type="text"
            required
            value={contactGivenName}
            onChange={(e) => setContactGivenName(e.target.value)}
            placeholder="Prénom *"
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
          />
          <input
            type="text"
            value={contactFamilyName}
            onChange={(e) => setContactFamilyName(e.target.value)}
            placeholder="Nom de famille"
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
          />
          <input
            type="email"
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="E-mail"
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
          />
          <input
            type="tel"
            value={contactPhone}
            onChange={(e) => setContactPhone(e.target.value)}
            placeholder="Téléphone"
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
          />
          <button
            type="submit"
            className="w-full min-h-[40px] rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
          >
            Créer le contact
          </button>
        </form>
      </div>
    );
  }

  if (tab === 'classroom' || tab === 'keep') {
    return (
      <WorkspaceClassroomKeepTabs
        tab={tab}
        authorizedFetch={authorizedFetch}
        requestConfirm={requestConfirm}
        onStatus={onStatus}
        onError={onError}
        onPinBookmark={onPinBookmark}
      />
    );
  }

  // Bookmarks Firestore tab
  return (
    <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Bookmark className="h-4 w-4 wb-accent-text" />
          <span>Favoris Google Workspace synchronisés ({bookmarks.length})</span>
        </h3>
      </div>
      {bookmarks.length === 0 ? (
        <p className="text-xs text-slate-500 py-4">
          Cliquez sur l’icône marque-page à côté d’un document, formulaire,
          présentation ou réunion Meet pour l’épingler dans votre espace
          Firestore.
        </p>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {bookmarks.map((bm) => (
            <div
              key={bm.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                  {bm.title}
                </div>
                <div className="text-[11px] uppercase text-slate-500">
                  {bm.product}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {bm.url && (
                  <a
                    href={bm.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-cyan-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void onRemoveBookmark(bm.id)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
