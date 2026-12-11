import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type {AccentColor, ThemeMode} from '../types';

export type WorkspaceProduct =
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
  | 'keep';

export interface WorkspaceBookmarkItem {
  id: string;
  ownerId: string;
  product: WorkspaceProduct;
  resourceId: string;
  title: string;
  url?: string;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

function makeSafeBookmarkId(product: WorkspaceProduct, resourceId: string): string {
  const sanitized = `${product}_${resourceId}`
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 120);
  return sanitized || `${product}_${Date.now()}`;
}

export async function saveUserCloudSettings(
  themeMode: ThemeMode,
  accentColor: AccentColor,
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) return;
  const allowedThemes: ThemeMode[] = ['dark', 'light'];
  const allowedAccents: AccentColor[] = [
    'cyan',
    'emerald',
    'blue',
    'amber',
    'rose',
  ];
  const safeTheme: ThemeMode = allowedThemes.includes(themeMode)
    ? themeMode
    : 'dark';
  const safeAccent: AccentColor = allowedAccents.includes(accentColor)
    ? accentColor
    : 'cyan';

  const path = `users/${user.uid}`;
  try {
    await setDoc(doc(db, 'users', user.uid), {
      ownerId: user.uid,
      themeMode: safeTheme,
      accentColor: safeAccent,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listWorkspaceBookmarks(): Promise<WorkspaceBookmarkItem[]> {
  const user = auth.currentUser;
  if (!user) return [];
  const path = 'workspace_bookmarks';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      limit(40),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Omit<WorkspaceBookmarkItem, 'id'>;
      return {
        id: d.id,
        ownerId: data.ownerId,
        product: data.product,
        resourceId: data.resourceId,
        title: data.title,
        url: data.url,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveWorkspaceBookmark(input: {
  product: WorkspaceProduct;
  resourceId: string;
  title: string;
  url?: string;
}): Promise<WorkspaceBookmarkItem | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(user.uid)) {
    return null;
  }
  const bookmarkId = makeSafeBookmarkId(input.product, input.resourceId);
  const resourceId = input.resourceId.trim().slice(0, 200) || 'item';
  const title = input.title.trim().slice(0, 160) || 'Élément Workspace';
  const cleanUrl = input.url?.trim().slice(0, 512);

  const path = `workspace_bookmarks/${bookmarkId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: user.uid,
      product: input.product,
      resourceId,
      title,
      createdAt: serverTimestamp(),
    };
    if (cleanUrl) {
      payload.url = cleanUrl;
    }
    await setDoc(doc(db, 'workspace_bookmarks', bookmarkId), payload);
    return {
      id: bookmarkId,
      ownerId: user.uid,
      product: input.product,
      resourceId,
      title,
      ...(cleanUrl ? {url: cleanUrl} : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeWorkspaceBookmark(bookmarkId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !VALID_ID_REGEX.test(bookmarkId)) return;
  const path = `workspace_bookmarks/${bookmarkId}`;
  try {
    await deleteDoc(doc(db, 'workspace_bookmarks', bookmarkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
