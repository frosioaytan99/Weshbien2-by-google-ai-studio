import React, {useCallback, useEffect, useState} from 'react';
import {
  Bookmark,
  BookOpen,
  CheckSquare,
  ExternalLink,
  FolderKanban,
  GraduationCap,
  Megaphone,
  Plus,
  RefreshCw,
  Send,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import type {WorkspaceProduct} from '../lib/firestoreSync';
import type {ConfirmPromptRequest} from './WorkspaceExtendedTabs';

interface ClassroomCourse {
  id: string;
  name: string;
  section?: string;
  courseState?: string;
  alternateLink?: string;
  enrollmentCode?: string;
}

interface ClassroomAnnouncement {
  id: string;
  text?: string;
  updateTime?: string;
  alternateLink?: string;
}

interface ClassroomCourseWork {
  id: string;
  title: string;
  description?: string;
  state?: string;
  alternateLink?: string;
  maxPoints?: number;
}

interface ClassroomMaterial {
  id: string;
  title: string;
  alternateLink?: string;
}

interface ClassroomTopic {
  topicId: string;
  name: string;
}

interface ClassroomParticipant {
  userId: string;
  profile?: {
    name?: {fullName?: string};
    emailAddress?: string;
  };
}

interface KeepListItem {
  text?: {text?: string};
  checked?: boolean;
}

interface KeepNoteItem {
  name: string;
  title?: string;
  updateTime?: string;
  body?: {
    text?: {text?: string};
    list?: {listItems?: KeepListItem[]};
  };
}

interface WorkspaceClassroomKeepTabsProps {
  tab: 'classroom' | 'keep';
  authorizedFetch: (url: string, init?: RequestInit) => Promise<Response>;
  requestConfirm: (req: ConfirmPromptRequest) => void;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
  onPinBookmark: (input: {
    product: WorkspaceProduct;
    resourceId: string;
    title: string;
    url?: string;
  }) => Promise<void>;
}

export const WorkspaceClassroomKeepTabs: React.FC<
  WorkspaceClassroomKeepTabsProps
> = ({
  tab,
  authorizedFetch,
  requestConfirm,
  onStatus,
  onError,
  onPinBookmark,
}) => {
  // Classroom state
  const [courses, setCourses] = useState<ClassroomCourse[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [classroomLoading, setClassroomLoading] = useState(false);
  const [courseSectionView, setCourseSectionView] = useState<
    'announcements' | 'coursework' | 'materials' | 'roster'
  >('announcements');
  const [announcements, setAnnouncements] = useState<ClassroomAnnouncement[]>([]);
  const [courseWork, setCourseWork] = useState<ClassroomCourseWork[]>([]);
  const [materials, setMaterials] = useState<ClassroomMaterial[]>([]);
  const [topics, setTopics] = useState<ClassroomTopic[]>([]);
  const [teachers, setTeachers] = useState<ClassroomParticipant[]>([]);
  const [students, setStudents] = useState<ClassroomParticipant[]>([]);

  const [newCourseName, setNewCourseName] = useState('');
  const [newCourseSection, setNewCourseSection] = useState('');
  const [newAnnouncementText, setNewAnnouncementText] = useState('');
  const [newWorkTitle, setNewWorkTitle] = useState('');
  const [newWorkDesc, setNewWorkDesc] = useState('');

  // Keep state
  const [keepNotes, setKeepNotes] = useState<KeepNoteItem[]>([]);
  const [keepLoading, setKeepLoading] = useState(false);
  const [keepEnterpriseError, setKeepEnterpriseError] = useState('');
  const [keepTitle, setKeepTitle] = useState('');
  const [keepBody, setKeepBody] = useState('');

  const loadCourses = useCallback(async () => {
    setClassroomLoading(true);
    onError('');
    try {
      const res = await authorizedFetch(
        'https://classroom.googleapis.com/v1/courses?pageSize=25',
      );
      const data = (await res.json().catch(() => ({}))) as {
        courses?: ClassroomCourse[];
        error?: {message?: string};
      };
      if (!res.ok) {
        throw new Error(
          data.error?.message || 'Impossible de charger Google Classroom.',
        );
      }
      const list = data.courses || [];
      setCourses(list);
      if (list.length > 0 && !selectedCourseId) {
        setSelectedCourseId(list[0].id);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Erreur Google Classroom.');
    } finally {
      setClassroomLoading(false);
    }
  }, [authorizedFetch, onError, selectedCourseId]);

  const loadCourseDetails = useCallback(
    async (courseId: string) => {
      if (!courseId) return;
      setClassroomLoading(true);
      const safeId = encodeURIComponent(courseId);
      try {
        const [annRes, cwRes, matRes, topRes, tchRes, stuRes] =
          await Promise.all([
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/announcements?pageSize=15`,
            ),
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/courseWork?pageSize=15`,
            ),
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/courseWorkMaterials?pageSize=15`,
            ),
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/topics?pageSize=20`,
            ),
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/teachers?pageSize=20`,
            ),
            authorizedFetch(
              `https://classroom.googleapis.com/v1/courses/${safeId}/students?pageSize=25`,
            ),
          ]);

        const [annData, cwData, matData, topData, tchData, stuData] =
          (await Promise.all([
            annRes.json().catch(() => ({})),
            cwRes.json().catch(() => ({})),
            matRes.json().catch(() => ({})),
            topRes.json().catch(() => ({})),
            tchRes.json().catch(() => ({})),
            stuRes.json().catch(() => ({})),
          ])) as [
            {announcements?: ClassroomAnnouncement[]},
            {courseWork?: ClassroomCourseWork[]},
            {courseWorkMaterial?: ClassroomMaterial[]},
            {topic?: ClassroomTopic[]},
            {teachers?: ClassroomParticipant[]},
            {students?: ClassroomParticipant[]},
          ];

        setAnnouncements(annData.announcements || []);
        setCourseWork(cwData.courseWork || []);
        setMaterials(matData.courseWorkMaterial || []);
        setTopics(topData.topic || []);
        setTeachers(tchData.teachers || []);
        setStudents(stuData.students || []);
      } catch (err) {
        onError(
          err instanceof Error
            ? err.message
            : 'Chargement du cours Google Classroom impossible.',
        );
      } finally {
        setClassroomLoading(false);
      }
    },
    [authorizedFetch, onError],
  );

  const loadKeepNotes = useCallback(async () => {
    setKeepLoading(true);
    setKeepEnterpriseError('');
    onError('');
    try {
      const res = await authorizedFetch('https://keep.googleapis.com/v1/notes');
      const data = (await res.json().catch(() => ({}))) as {
        notes?: KeepNoteItem[];
        error?: {message?: string; status?: string};
      };
      if (!res.ok) {
        const msg = data.error?.message || `Erreur HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          setKeepEnterpriseError(msg);
          return;
        }
        throw new Error(msg);
      }
      setKeepNotes(data.notes || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur Google Keep.';
      if (
        msg.toLowerCase().includes('enterprise') ||
        msg.toLowerCase().includes('insufficient') ||
        msg.toLowerCase().includes('autorisations')
      ) {
        setKeepEnterpriseError(msg);
      } else {
        onError(msg);
      }
    } finally {
      setKeepLoading(false);
    }
  }, [authorizedFetch, onError]);

  useEffect(() => {
    if (tab === 'classroom') void loadCourses();
  }, [tab, loadCourses]);

  useEffect(() => {
    if (tab === 'classroom' && selectedCourseId) {
      void loadCourseDetails(selectedCourseId);
    }
  }, [tab, selectedCourseId, loadCourseDetails]);

  const handleCreateCourse = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newCourseName.trim();
    if (!name) return;
    const section = newCourseSection.trim();
    requestConfirm({
      title: 'Créer un cours dans Google Classroom ?',
      description: `Nom du cours : « ${name} »${section ? `\nSection : ${section}` : ''}`,
      confirmLabel: 'Créer le cours',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://classroom.googleapis.com/v1/courses',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              name,
              ...(section ? {section} : {}),
              ownerId: 'me',
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as ClassroomCourse & {
          error?: {message?: string};
        };
        if (!res.ok || !data.id) {
          throw new Error(
            data.error?.message || 'Création du cours Classroom impossible.',
          );
        }
        setNewCourseName('');
        setNewCourseSection('');
        onStatus(`Cours « ${name} » créé sur Google Classroom.`);
        await loadCourses();
        setSelectedCourseId(data.id);
      },
    });
  };

  const handleCreateAnnouncement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId || !newAnnouncementText.trim()) return;
    const text = newAnnouncementText.trim();
    requestConfirm({
      title: 'Publier cette annonce dans Google Classroom ?',
      description: `Annonce : ${text}`,
      confirmLabel: 'Publier',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(
            selectedCourseId,
          )}/announcements`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({text, state: 'PUBLISHED'}),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          error?: {message?: string};
        };
        if (!res.ok) {
          throw new Error(
            data.error?.message || 'Publication de l’annonce refusée.',
          );
        }
        setNewAnnouncementText('');
        onStatus('Annonce publiée dans Google Classroom.');
        await loadCourseDetails(selectedCourseId);
      },
    });
  };

  const handleCreateCourseWork = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCourseId || !newWorkTitle.trim()) return;
    const title = newWorkTitle.trim();
    const description = newWorkDesc.trim();
    requestConfirm({
      title: 'Créer ce devoir dans Google Classroom ?',
      description: `Titre : « ${title} »`,
      confirmLabel: 'Publier le devoir',
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(
            selectedCourseId,
          )}/courseWork`,
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              title,
              ...(description ? {description} : {}),
              workType: 'ASSIGNMENT',
              state: 'PUBLISHED',
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          error?: {message?: string};
        };
        if (!res.ok) {
          throw new Error(
            data.error?.message || 'Création du devoir impossible.',
          );
        }
        setNewWorkTitle('');
        setNewWorkDesc('');
        onStatus(`Devoir « ${title} » ajouté au cours.`);
        await loadCourseDetails(selectedCourseId);
      },
    });
  };

  const handleCreateKeepNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keepTitle.trim() && !keepBody.trim()) return;
    const title = keepTitle.trim() || 'Note sans titre';
    const text = keepBody.trim();
    requestConfirm({
      title: 'Créer cette note dans Google Keep ?',
      description: `Titre : « ${title} »\nContenu : ${text || '—'}`,
      confirmLabel: 'Créer dans Keep',
      onConfirm: async () => {
        const res = await authorizedFetch(
          'https://keep.googleapis.com/v1/notes',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
              title,
              body: {text: {text}},
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          error?: {message?: string};
        };
        if (!res.ok) {
          throw new Error(
            data.error?.message ||
              'Création Google Keep refusée (compte Enterprise avec délégation requis).',
          );
        }
        setKeepTitle('');
        setKeepBody('');
        onStatus(`Note « ${title} » créée sur Google Keep.`);
        await loadKeepNotes();
      },
    });
  };

  const handleDeleteKeepNote = (note: KeepNoteItem) => {
    requestConfirm({
      title: 'Supprimer définitivement cette note Google Keep ?',
      description: `Note : « ${note.title || '(Sans titre)'} »`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        const res = await authorizedFetch(
          `https://keep.googleapis.com/v1/${note.name}`,
          {method: 'DELETE'},
        );
        if (!res.ok) {
          throw new Error('Suppression Google Keep impossible.');
        }
        onStatus('Note supprimée de Google Keep.');
        await loadKeepNotes();
      },
    });
  };

  const handleSaveNoteToDocs = (e: React.FormEvent) => {
    e.preventDefault();
    if (!keepTitle.trim() && !keepBody.trim()) return;
    const title = keepTitle.trim() || 'Note Weshbien2';
    const content = keepBody.trim();
    requestConfirm({
      title: 'Enregistrer cette note dans Google Docs ?',
      description: `Un document Google Docs « ${title} » sera créé avec votre texte.`,
      confirmLabel: 'Créer le Google Doc',
      onConfirm: async () => {
        const createRes = await authorizedFetch(
          'https://docs.googleapis.com/v1/documents',
          {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({title}),
          },
        );
        const created = (await createRes.json().catch(() => ({}))) as {
          documentId?: string;
        };
        if (!createRes.ok || !created.documentId) {
          throw new Error('Impossible de créer le Google Doc.');
        }
        if (content) {
          await authorizedFetch(
            `https://docs.googleapis.com/v1/documents/${encodeURIComponent(
              created.documentId,
            )}:batchUpdate`,
            {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify({
                requests: [{insertText: {location: {index: 1}, text: content}}],
              }),
            },
          );
        }
        await onPinBookmark({
          product: 'keep',
          resourceId: created.documentId,
          title,
          url: `https://docs.google.com/document/d/${created.documentId}/edit`,
        });
        setKeepTitle('');
        setKeepBody('');
        onStatus(`Note « ${title} » enregistrée dans Google Docs et épinglée.`);
      },
    });
  };

  if (tab === 'classroom') {
    const activeCourse = courses.find((c) => c.id === selectedCourseId);
    return (
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <GraduationCap className="h-4 w-4 wb-accent-text" />
              <span>Cours Google Classroom ({courses.length})</span>
            </h3>
            <button
              type="button"
              onClick={loadCourses}
              disabled={classroomLoading}
              className="text-xs wb-accent-text inline-flex items-center gap-1"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${classroomLoading ? 'animate-spin' : ''}`}
              />
              <span>Actualiser</span>
            </button>
          </div>

          <form onSubmit={handleCreateCourse} className="space-y-2">
            <input
              type="text"
              required
              value={newCourseName}
              onChange={(e) => setNewCourseName(e.target.value)}
              placeholder="Nouveau cours Classroom..."
              className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={newCourseSection}
                onChange={(e) => setNewCourseSection(e.target.value)}
                placeholder="Section / groupe (optionnel)"
                className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Créer</span>
              </button>
            </div>
          </form>

          {courses.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucun cours trouvé sur votre compte Google Classroom.
            </p>
          ) : (
            <div className="space-y-2 max-h-[360px] overflow-y-auto">
              {courses.map((c) => (
                <div
                  key={c.id}
                  className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                    c.id === selectedCourseId
                      ? 'wb-accent-soft border-cyan-400/50'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCourseId(c.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {c.name}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {c.section ? `${c.section} · ` : ''}
                      {c.courseState || 'ACTIVE'}
                      {c.enrollmentCode ? ` · Code : ${c.enrollmentCode}` : ''}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onPinBookmark({
                        product: 'classroom',
                        resourceId: c.id,
                        title: c.name,
                        url: c.alternateLink,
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
          )}
        </div>

        <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          {activeCourse ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeCourse.name}
                  </h4>
                  {activeCourse.section && (
                    <p className="text-[11px] text-slate-500">
                      {activeCourse.section}
                    </p>
                  )}
                </div>
                {activeCourse.alternateLink && (
                  <a
                    href={activeCourse.alternateLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs wb-accent-text inline-flex items-center gap-1"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Ouvrir Classroom</span>
                  </a>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    id: 'announcements' as const,
                    label: `Annonces (${announcements.length})`,
                    Icon: Megaphone,
                  },
                  {
                    id: 'coursework' as const,
                    label: `Devoirs (${courseWork.length})`,
                    Icon: CheckSquare,
                  },
                  {
                    id: 'materials' as const,
                    label: `Supports (${materials.length})`,
                    Icon: BookOpen,
                  },
                  {
                    id: 'roster' as const,
                    label: `Membres (${teachers.length + students.length})`,
                    Icon: Users,
                  },
                ].map(({id, label, Icon}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setCourseSectionView(id)}
                    className={`min-h-[34px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                      courseSectionView === id
                        ? 'wb-accent-soft wb-accent-text border-cyan-400/50'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {courseSectionView === 'announcements' && (
                <div className="space-y-3">
                  <form onSubmit={handleCreateAnnouncement} className="flex gap-2">
                    <input
                      type="text"
                      value={newAnnouncementText}
                      onChange={(e) => setNewAnnouncementText(e.target.value)}
                      placeholder="Publier une annonce au flux du cours..."
                      className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Publier</span>
                    </button>
                  </form>
                  <div className="space-y-2 max-h-[260px] overflow-y-auto">
                    {announcements.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Aucune annonce dans ce cours.
                      </p>
                    ) : (
                      announcements.map((a) => (
                        <div
                          key={a.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1"
                        >
                          <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                            {a.text || '(Annonce sans texte)'}
                          </p>
                          {a.updateTime && (
                            <div className="text-[11px] text-slate-500">
                              {new Date(a.updateTime).toLocaleString('fr-FR')}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {courseSectionView === 'coursework' && (
                <div className="space-y-3">
                  <form onSubmit={handleCreateCourseWork} className="space-y-2">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newWorkTitle}
                        onChange={(e) => setNewWorkTitle(e.target.value)}
                        placeholder="Titre du devoir..."
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
                      />
                      <button
                        type="submit"
                        className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold"
                      >
                        Créer devoir
                      </button>
                    </div>
                    <input
                      type="text"
                      value={newWorkDesc}
                      onChange={(e) => setNewWorkDesc(e.target.value)}
                      placeholder="Consignes (optionnel)"
                      className="w-full min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs"
                    />
                  </form>
                  <div className="space-y-2 max-h-[250px] overflow-y-auto">
                    {courseWork.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Aucun devoir publié dans ce cours.
                      </p>
                    ) : (
                      courseWork.map((w) => (
                        <div
                          key={w.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-white truncate">
                              {w.title}
                            </div>
                            {w.description && (
                              <p className="text-slate-500 truncate">
                                {w.description}
                              </p>
                            )}
                          </div>
                          {w.alternateLink && (
                            <a
                              href={w.alternateLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 text-slate-400 hover:text-cyan-400 shrink-0"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {courseSectionView === 'materials' && (
                <div className="space-y-3 max-h-[300px] overflow-y-auto">
                  {topics.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {topics.map((t) => (
                        <span
                          key={t.topicId}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <FolderKanban className="h-3 w-3 wb-accent-text" />
                          <span>{t.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {materials.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Aucun support pédagogique dans ce cours.
                    </p>
                  ) : (
                    materials.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="font-medium text-slate-900 dark:text-white truncate">
                          {m.title}
                        </span>
                        {m.alternateLink && (
                          <a
                            href={m.alternateLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-slate-400 hover:text-cyan-400"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {courseSectionView === 'roster' && (
                <div className="grid sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto text-xs">
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Enseignants ({teachers.length})
                    </div>
                    {teachers.map((t) => (
                      <div
                        key={t.userId}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5"
                      >
                        <div className="font-medium truncate">
                          {t.profile?.name?.fullName || t.userId}
                        </div>
                        {t.profile?.emailAddress && (
                          <div className="text-[11px] text-slate-500 truncate">
                            {t.profile.emailAddress}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Élèves ({students.length})
                    </div>
                    {students.length === 0 ? (
                      <p className="text-slate-500">Aucun élève inscrit.</p>
                    ) : (
                      students.map((s) => (
                        <div
                          key={s.userId}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 p-2.5"
                        >
                          <div className="font-medium truncate">
                            {s.profile?.name?.fullName || s.userId}
                          </div>
                          {s.profile?.emailAddress && (
                            <div className="text-[11px] text-slate-500 truncate">
                              {s.profile.emailAddress}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Sélectionnez ou créez un cours Google Classroom pour consulter son
              flux, ses devoirs et ses participants.
            </p>
          )}
        </div>
      </div>
    );
  }

  // Google Keep tab
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2 text-xs text-amber-800 dark:text-amber-200">
        <div className="font-bold flex items-center gap-2">
          <StickyNote className="h-4 w-4 shrink-0" />
          <span>Google Keep & Synchronisation des notes</span>
        </div>
        <p>
          Google réserve l'accès OAuth direct à l'API <strong>keep.googleapis.com</strong> aux comptes Google Workspace Enterprise avec délégation de domaine (les comptes personnels reçoivent l'erreur Google <em>400 invalid_scope</em> sur les portées Keep). Vous pouvez ouvrir directement l'interface web officielle Google Keep en un clic ou sauvegarder vos notes instantanément dans <strong>Google Docs</strong> pour les retrouver dans vos favoris cloud Weshbien2.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <a
            href="https://keep.google.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[36px] px-3.5 rounded-xl wb-accent-bg text-slate-950 font-semibold inline-flex items-center gap-1.5 shadow-sm hover:opacity-95"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Ouvrir Google Keep dans le navigateur</span>
          </a>
          <button
            type="button"
            onClick={loadKeepNotes}
            disabled={keepLoading}
            className="min-h-[36px] px-3.5 rounded-xl border border-amber-500/40 font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${keepLoading ? 'animate-spin' : ''}`}
            />
            <span>Tester API Keep (Enterprise uniquement)</span>
          </button>
        </div>
        {keepEnterpriseError && (
          <p className="font-mono text-[11px] opacity-90 pt-1">
            Note : {keepEnterpriseError}
          </p>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <StickyNote className="h-4 w-4 wb-accent-text" />
            <span>Notes Google Keep ({keepNotes.length})</span>
          </h3>
          {keepNotes.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucune note chargée depuis Keep API pour cette session.
            </p>
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto">
              {keepNotes.map((note) => {
                const listItems = note.body?.list?.listItems || [];
                const textVal = note.body?.text?.text || '';
                return (
                  <div
                    key={note.name}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {note.title || '(Note sans titre)'}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onPinBookmark({
                              product: 'keep',
                              resourceId: note.name,
                              title: note.title || 'Note Keep',
                              url: 'https://keep.google.com/',
                            })
                          }
                          className="p-1.5 text-slate-400 hover:text-cyan-400"
                        >
                          <Bookmark className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteKeepNote(note)}
                          className="p-1.5 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {textVal && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
                        {textVal}
                      </p>
                    )}
                    {listItems.length > 0 && (
                      <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {listItems.map((li, idx) => (
                          <li key={idx} className="flex items-center gap-1.5">
                            <span>{li.checked ? '☑' : '☐'}</span>
                            <span
                              className={
                                li.checked ? 'line-through opacity-60' : ''
                              }
                            >
                              {li.text?.text || ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <form
          onSubmit={handleCreateKeepNote}
          className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-3 h-fit"
        >
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Plus className="h-4 w-4 wb-accent-text" />
            <span>Rédiger une note rapide</span>
          </h4>
          <input
            type="text"
            value={keepTitle}
            onChange={(e) => setKeepTitle(e.target.value)}
            placeholder="Titre de la note..."
            className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <textarea
            rows={4}
            value={keepBody}
            onChange={(e) => setKeepBody(e.target.value)}
            placeholder="Contenu de votre note..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleSaveNoteToDocs}
              className="w-full min-h-[38px] rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold shadow-sm"
            >
              Sauvegarder dans Google Docs + Favoris
            </button>
            <button
              type="submit"
              className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              Tester l'envoi API Google Keep (Enterprise)
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
