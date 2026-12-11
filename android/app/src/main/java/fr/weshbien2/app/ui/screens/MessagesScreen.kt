package fr.weshbien2.app.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import fr.weshbien2.app.data.ConversationItem
import fr.weshbien2.app.data.MessageItem
import fr.weshbien2.app.data.WeshbienApiClient
import kotlinx.coroutines.launch

@Composable
fun MessagesScreen(api: WeshbienApiClient) {
    val scope = rememberCoroutineScope()
    var conversations by remember { mutableStateOf<List<ConversationItem>>(emptyList()) }
    var selectedConvId by remember { mutableStateOf<Int?>(null) }
    var messages by remember { mutableStateOf<List<MessageItem>>(emptyList()) }
    var draft by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        runCatching { api.fetchConversations() }.onSuccess {
            conversations = it
            if (it.isNotEmpty() && selectedConvId == null) {
                selectedConvId = it.first().id
            }
        }
    }

    LaunchedEffect(selectedConvId) {
        selectedConvId?.let { id ->
            runCatching { api.fetchMessages(id) }.onSuccess { messages = it }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        if (selectedConvId == null) {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(conversations, key = { it.id }) { conv ->
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { selectedConvId = conv.id },
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Text(text = conv.peerName, style = MaterialTheme.typography.titleSmall)
                            Text(text = conv.lastMessageText, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        } else {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                TextButton(onClick = { selectedConvId = null }) { Text("← Conversations") }
                Text("Messages privés", style = MaterialTheme.typography.titleMedium)
            }
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(messages, key = { it.id }) { msg ->
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Text(
                                text = if (msg.isDeleted) "Message supprimé" else msg.content,
                                style = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    }
                }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("Message...") },
                )
                Button(onClick = {
                    val convId = selectedConvId ?: return@Button
                    val content = draft.trim()
                    if (content.isNotEmpty()) {
                        scope.launch {
                            runCatching { api.sendMessage(convId, content) }.onSuccess {
                                draft = ""
                                messages = api.fetchMessages(convId)
                            }
                        }
                    }
                }) {
                    Text("Envoyer")
                }
            }
        }
    }
}
