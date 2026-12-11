import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    pseudo: text('pseudo').notNull().unique(),
    displayName: text('display_name').notNull(),
    passwordHash: text('password_hash').notNull().default(''),
    bio: text('bio').notNull().default(''),
    avatarUrl: text('avatar_url').notNull().default(''),
    coverUrl: text('cover_url').notNull().default(''),
    role: text('role').notNull().default('member'), // member | moderator | admin
    isVerified: boolean('is_verified').notNull().default(false),
    isOnline: boolean('is_online').notNull().default(false),
    lastSeenAt: timestamp('last_seen_at').notNull().defaultNow(),
    privacyProfile: text('privacy_profile').notNull().default('public'), // public | friends | private
    themeMode: text('theme_mode').notNull().default('dark'), // dark | light
    accentColor: text('accent_color').notNull().default('cyan'), // cyan | emerald | rose | amber | blue
    moodText: text('mood_text').notNull().default(''),
    status: text('status').notNull().default('active'), // active | suspended | deleted
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('profiles_pseudo_idx').on(table.pseudo),
    index('profiles_uid_idx').on(table.uid),
  ],
);

export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterId: integer('requester_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    addresseeId: integer('addressee_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    status: text('status').notNull().default('pending'), // pending | accepted | rejected
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('friendships_requester_idx').on(table.requesterId),
    index('friendships_addressee_idx').on(table.addresseeId),
  ],
);

export const blockedUsers = pgTable(
  'blocked_users',
  {
    id: serial('id').primaryKey(),
    blockerId: integer('blocker_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    blockedId: integer('blocked_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    reason: text('reason').notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('blocked_users_pair_idx').on(table.blockerId, table.blockedId),
  ],
);

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  title: text('title').notNull().default(''),
  isGroup: boolean('is_group').notNull().default(false),
  createdBy: integer('created_by')
    .references(() => profiles.id, {onDelete: 'cascade'})
    .notNull(),
  lastMessageAt: timestamp('last_message_at').notNull().defaultNow(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const conversationMembers = pgTable(
  'conversation_members',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, {onDelete: 'cascade'})
      .notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    lastReadAt: timestamp('last_read_at').notNull().defaultNow(),
    joinedAt: timestamp('joined_at').notNull().defaultNow(),
  },
  (table) => [
    index('conv_members_conv_idx').on(table.conversationId),
    index('conv_members_profile_idx').on(table.profileId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: serial('id').primaryKey(),
    conversationId: integer('conversation_id')
      .references(() => conversations.id, {onDelete: 'cascade'})
      .notNull(),
    senderId: integer('sender_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    content: text('content').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    isDeleted: boolean('is_deleted').notNull().default(false),
    deletedBy: integer('deleted_by'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('messages_conv_created_idx').on(table.conversationId, table.createdAt),
  ],
);

export const posts = pgTable(
  'posts',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    content: text('content').notNull(),
    imageUrl: text('image_url').notNull().default(''),
    visibility: text('visibility').notNull().default('public'), // public | friends
    pollOptions: jsonb('poll_options').$type<string[]>().notNull().default([]),
    pollVotes: jsonb('poll_votes').$type<Record<string, number>>().notNull().default({}),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('posts_author_created_idx').on(table.authorId, table.createdAt)],
);

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    category: text('category').notNull().default('Général'),
    imageUrl: text('image_url').notNull().default(''),
    isIcebreaker: boolean('is_icebreaker').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('questions_category_idx').on(table.category)],
);

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id').references(() => posts.id, {onDelete: 'cascade'}),
    questionId: integer('question_id').references(() => questions.id, {
      onDelete: 'cascade',
    }),
    authorId: integer('author_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('comments_post_idx').on(table.postId),
    index('comments_question_idx').on(table.questionId),
  ],
);

export const reactions = pgTable(
  'reactions',
  {
    id: serial('id').primaryKey(),
    targetType: text('target_type').notNull(), // post | comment | question | photo
    targetId: integer('target_id').notNull(),
    profileId: integer('profile_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    emoji: text('emoji').notNull().default('like'), // like | fire | heart | idea
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('reactions_target_idx').on(table.targetType, table.targetId),
  ],
);

export const albums = pgTable(
  'albums',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility').notNull().default('public'), // public | friends | custom | private
    allowedViewerIds: jsonb('allowed_viewer_ids').$type<number[]>().notNull().default([]),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('albums_owner_idx').on(table.ownerId)],
);

export const photos = pgTable(
  'photos',
  {
    id: serial('id').primaryKey(),
    albumId: integer('album_id').references(() => albums.id, {
      onDelete: 'set null',
    }),
    ownerId: integer('owner_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    url: text('url').notNull(),
    caption: text('caption').notNull().default(''),
    mimeType: text('mime_type').notNull().default('image/jpeg'),
    sizeBytes: integer('size_bytes').notNull().default(0),
    visibility: text('visibility').notNull().default('public'), // public | friends | private
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('photos_album_idx').on(table.albumId),
    index('photos_owner_idx').on(table.ownerId),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    recipientId: integer('recipient_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    actorId: integer('actor_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    type: text('type').notNull(), // message | friend_request | friend_accept | comment | reaction | moderation
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    linkPath: text('link_path').notNull().default('/'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    index('notifications_recipient_read_idx').on(table.recipientId, table.isRead),
  ],
);

export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    reporterId: integer('reporter_id')
      .references(() => profiles.id, {onDelete: 'cascade'})
      .notNull(),
    targetType: text('target_type').notNull(), // post | photo | message | profile | question
    targetId: integer('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details').notNull().default(''),
    status: text('status').notNull().default('pending'), // pending | reviewing | resolved | dismissed
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('reports_status_idx').on(table.status)],
);

export const moderationResults = pgTable(
  'moderation_results',
  {
    id: serial('id').primaryKey(),
    reportId: integer('report_id')
      .references(() => reports.id, {onDelete: 'cascade'})
      .notNull(),
    analyzedBy: text('analyzed_by').notNull().default('Lia'),
    visualDescription: text('visual_description').notNull().default(''),
    visibleElements: jsonb('visible_elements').$type<string[]>().notNull().default([]),
    elementsToVerify: jsonb('elements_to_verify').$type<string[]>().notNull().default([]),
    confidenceNote: text('confidence_note').notNull().default(''),
    analysisStatus: text('analysis_status').notNull().default('available'), // available | unavailable
    recommendedAction: text('recommended_action').notNull().default('Vérification humaine requise'),
    humanDecision: text('human_decision').notNull().default('pending'), // pending | approved_keep | removed | warned | suspended
    moderatorId: integer('moderator_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    moderatorNote: text('moderator_note').notNull().default(''),
    analyzedAt: timestamp('analyzed_at').notNull().defaultNow(),
    decidedAt: timestamp('decided_at'),
  },
  (table) => [index('mod_results_report_idx').on(table.reportId)],
);

export const adminLogs = pgTable(
  'admin_logs',
  {
    id: serial('id').primaryKey(),
    adminId: integer('admin_id')
      .references(() => profiles.id, {onDelete: 'set null'}),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: integer('target_id'),
    details: text('details').notNull().default(''),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('admin_logs_created_idx').on(table.createdAt)],
);

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

