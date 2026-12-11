export type ThemeMode = 'dark' | 'light';
export type AccentColor = 'cyan' | 'emerald' | 'rose' | 'amber' | 'blue';
export type UserRole = 'member' | 'moderator' | 'admin';

export interface Profile {
  id: number;
  uid?: string;
  email?: string;
  pseudo: string;
  displayName: string;
  bio: string;
  moodText?: string;
  avatarUrl: string;
  coverUrl: string;
  role: UserRole;
  isVerified?: boolean;
  isOnline: boolean;
  lastSeenAt: string;
  privacyProfile: 'public' | 'friends' | 'private';
  themeMode: ThemeMode;
  accentColor: AccentColor;
  status?: 'active' | 'suspended' | 'deleted';
  createdAt: string;
  offlineFallback?: boolean;
}

export interface AuthorSummary {
  id: number;
  pseudo: string;
  displayName: string;
  avatarUrl: string;
  isOnline?: boolean;
  lastSeenAt?: string;
  moodText?: string;
}

export interface CommentItem {
  id: number;
  postId: number | null;
  questionId: number | null;
  authorId: number;
  content: string;
  createdAt: string;
  author: AuthorSummary | null;
  pendingSync?: boolean;
}

export interface ReactionItem {
  id: number;
  targetType: 'post' | 'comment' | 'question' | 'photo';
  targetId: number;
  profileId: number;
  emoji: 'like' | 'fire' | 'heart' | 'idea';
}

export interface PostItem {
  id: number;
  authorId: number;
  content: string;
  imageUrl: string;
  visibility: 'public' | 'friends';
  pollOptions?: string[];
  pollVotes?: Record<string, number>;
  createdAt: string;
  author: AuthorSummary | null;
  comments: CommentItem[];
  reactions: ReactionItem[];
  pendingSync?: boolean;
}

export interface QuestionItem {
  id: number;
  authorId: number;
  title: string;
  body: string;
  category: string;
  imageUrl: string;
  isIcebreaker: boolean;
  createdAt: string;
  author: AuthorSummary | null;
  comments: CommentItem[];
  reactions: ReactionItem[];
}

export interface AlbumItem {
  id: number;
  ownerId: number;
  title: string;
  description: string;
  visibility: 'public' | 'friends' | 'custom' | 'private';
  allowedViewerIds: number[];
  createdAt: string;
  owner?: AuthorSummary | null;
}

export interface PhotoItem {
  id: number;
  albumId: number | null;
  ownerId: number;
  url: string;
  caption: string;
  mimeType: string;
  sizeBytes: number;
  visibility: 'public' | 'friends' | 'private';
  createdAt: string;
  owner?: AuthorSummary | null;
}

export interface ConversationMemberItem {
  id: number;
  conversationId: number;
  profileId: number;
  lastReadAt: string;
  profile: AuthorSummary | null;
}

export interface MessageItem {
  id: number;
  conversationId: number;
  senderId: number;
  content: string;
  imageUrl: string;
  isDeleted: boolean;
  createdAt: string;
  pendingSync?: boolean;
}

export interface ConversationItem {
  id: number;
  title: string;
  isGroup: boolean;
  lastMessageAt: string;
  members: ConversationMemberItem[];
  lastMessage: MessageItem | null;
  unreadCount: number;
}

export interface NotificationItem {
  id: number;
  recipientId: number;
  actorId: number | null;
  type: string;
  title: string;
  body: string;
  linkPath: string;
  isRead: boolean;
  createdAt: string;
}

export interface ReportItem {
  id: number;
  reporterId: number;
  targetType: 'post' | 'photo' | 'message' | 'profile' | 'question';
  targetId: number;
  reason: string;
  details: string;
  status: 'pending' | 'reviewing' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface ModerationResultItem {
  id: number;
  reportId: number;
  analyzedBy: string;
  visualDescription: string;
  visibleElements: string[];
  elementsToVerify: string[];
  confidenceNote: string;
  analysisStatus: 'available' | 'unavailable';
  recommendedAction: string;
  humanDecision: 'pending' | 'approved_keep' | 'removed' | 'warned' | 'suspended';
  moderatorId: number | null;
  moderatorNote: string;
  analyzedAt: string;
  decidedAt: string | null;
}

export interface AdminLogItem {
  id: number;
  adminId: number | null;
  action: string;
  targetType: string;
  targetId: number | null;
  details: string;
  createdAt: string;
}
