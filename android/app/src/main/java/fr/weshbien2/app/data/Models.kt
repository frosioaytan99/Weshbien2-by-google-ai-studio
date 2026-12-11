package fr.weshbien2.app.data

data class Profile(
    val id: Int,
    val pseudo: String,
    val displayName: String,
    val bio: String,
    val avatarUrl: String,
    val coverUrl: String,
    val role: String,
    val isOnline: Boolean,
    val privacyProfile: String,
    val themeMode: String,
    val accentColor: String,
)

data class PostItem(
    val id: Int,
    val authorId: Int,
    val authorPseudo: String,
    val authorName: String,
    val content: String,
    val imageUrl: String,
    val visibility: String,
    val createdAt: String,
    val reactionsCount: Int,
    val commentsCount: Int,
)

data class QuestionItem(
    val id: Int,
    val title: String,
    val body: String,
    val category: String,
    val authorName: String,
    val createdAt: String,
)

data class ConversationItem(
    val id: Int,
    val peerName: String,
    val peerPseudo: String,
    val lastMessageText: String,
    val unreadCount: Int,
)

data class MessageItem(
    val id: Int,
    val conversationId: Int,
    val senderId: Int,
    val content: String,
    val imageUrl: String,
    val isDeleted: Boolean,
    val createdAt: String,
)
