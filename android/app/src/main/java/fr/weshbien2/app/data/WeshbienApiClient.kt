package fr.weshbien2.app.data

import com.google.firebase.auth.FirebaseAuth
import fr.weshbien2.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class WeshbienApiClient(
    private val auth: FirebaseAuth = FirebaseAuth.getInstance(),
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    private suspend fun getToken(): String? {
        val user = auth.currentUser ?: return null
        return user.getIdToken(false).await().token
    }

    private suspend fun request(
        method: String,
        path: String,
        body: JSONObject? = null,
    ): JSONObject = withContext(Dispatchers.IO) {
        val token = getToken() ?: throw IllegalStateException("Connexion requise")
        val builder = Request.Builder()
            .url("${BuildConfig.API_BASE_URL}$path")
            .header("Authorization", "Bearer $token")

        val reqBody = body?.toString()?.toRequestBody(jsonType)
        when (method) {
            "GET" -> builder.get()
            "POST" -> builder.post(reqBody ?: "{}".toRequestBody(jsonType))
            "PATCH" -> builder.patch(reqBody ?: "{}".toRequestBody(jsonType))
            "DELETE" -> builder.delete()
        }

        client.newCall(builder.build()).execute().use { resp ->
            val raw = resp.body?.string().orEmpty()
            val json = if (raw.isNotEmpty()) JSONObject(raw) else JSONObject()
            if (!resp.isSuccessful) {
                throw IllegalStateException(json.optString("error", "Erreur serveur (${resp.code})"))
            }
            json
        }
    }

    suspend fun fetchMe(): Profile {
        val p = request("GET", "/api/me").getJSONObject("profile")
        return Profile(
            id = p.getInt("id"),
            pseudo = p.getString("pseudo"),
            displayName = p.getString("displayName"),
            bio = p.optString("bio"),
            avatarUrl = p.optString("avatarUrl"),
            coverUrl = p.optString("coverUrl"),
            role = p.optString("role", "member"),
            isOnline = p.optBoolean("isOnline", true),
            privacyProfile = p.optString("privacyProfile", "public"),
            themeMode = p.optString("themeMode", "dark"),
            accentColor = p.optString("accentColor", "cyan"),
        )
    }

    suspend fun fetchFeed(): List<PostItem> {
        val arr = request("GET", "/api/posts").optJSONArray("posts") ?: JSONArray()
        return List(arr.length()) { idx ->
            val o = arr.getJSONObject(idx)
            val author = o.optJSONObject("author")
            PostItem(
                id = o.getInt("id"),
                authorId = o.getInt("authorId"),
                authorPseudo = author?.optString("pseudo", "membre") ?: "membre",
                authorName = author?.optString("displayName", "Membre") ?: "Membre",
                content = o.getString("content"),
                imageUrl = o.optString("imageUrl"),
                visibility = o.optString("visibility", "public"),
                createdAt = o.optString("createdAt"),
                reactionsCount = o.optJSONArray("reactions")?.length() ?: 0,
                commentsCount = o.optJSONArray("comments")?.length() ?: 0,
            )
        }
    }

    suspend fun createPost(content: String, visibility: String = "public") {
        val payload = JSONObject()
            .put("content", content)
            .put("visibility", visibility)
        request("POST", "/api/posts", payload)
    }

    suspend fun fetchConversations(): List<ConversationItem> {
        val arr = request("GET", "/api/conversations").optJSONArray("conversations") ?: JSONArray()
        return List(arr.length()) { idx ->
            val c = arr.getJSONObject(idx)
            val last = c.optJSONObject("lastMessage")
            ConversationItem(
                id = c.getInt("id"),
                peerName = c.optString("title").ifBlank { "Conversation #${c.getInt("id")}" },
                peerPseudo = "",
                lastMessageText = last?.optString("content", "") ?: "",
                unreadCount = c.optInt("unreadCount", 0),
            )
        }
    }

    suspend fun fetchMessages(conversationId: Int): List<MessageItem> {
        val arr = request("GET", "/api/conversations/$conversationId/messages")
            .optJSONArray("messages") ?: JSONArray()
        return List(arr.length()) { idx ->
            val m = arr.getJSONObject(idx)
            MessageItem(
                id = m.getInt("id"),
                conversationId = m.getInt("conversationId"),
                senderId = m.getInt("senderId"),
                content = m.optString("content"),
                imageUrl = m.optString("imageUrl"),
                isDeleted = m.optBoolean("isDeleted", false),
                createdAt = m.optString("createdAt"),
            )
        }
    }

    suspend fun sendMessage(conversationId: Int, content: String) {
        val payload = JSONObject().put("content", content)
        request("POST", "/api/conversations/$conversationId/messages", payload)
    }

    suspend fun openRealtimeSocket(onEvent: (String, JSONObject) -> Unit): WebSocket? {
        val token = getToken() ?: return null
        val req = Request.Builder()
            .url("${BuildConfig.WS_BASE_URL}/ws?token=$token")
            .build()
        return client.newWebSocket(req, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                runCatching {
                    val obj = JSONObject(text)
                    onEvent(obj.optString("type"), obj)
                }
            }
        })
    }
}
