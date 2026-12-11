package fr.weshbien2.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.google.firebase.auth.FirebaseAuth
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await

@Composable
fun AuthScreen(onAuthenticated: () -> Unit) {
    val auth = remember { FirebaseAuth.getInstance() }
    val scope = rememberCoroutineScope()

    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var isRegister by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var infoMessage by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = "Weshbien2",
            style = MaterialTheme.typography.headlineLarge,
            color = MaterialTheme.colorScheme.primary,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            text = if (isRegister) "Créer un compte partagé Web et Android" else "Connexion sécurisée à votre réseau social",
            style = MaterialTheme.typography.bodyMedium,
        )
        Spacer(Modifier.height(24.dp))

        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Adresse e-mail") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Mot de passe") },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        Spacer(Modifier.height(16.dp))

        errorMessage?.let {
            Text(text = it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.height(8.dp))
        }
        infoMessage?.let {
            Text(text = it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.height(8.dp))
        }

        Button(
            onClick = {
                scope.launch {
                    loading = true
                    errorMessage = null
                    infoMessage = null
                    try {
                        if (isRegister) {
                            auth.createUserWithEmailAndPassword(email.trim(), password).await()
                            auth.currentUser?.sendEmailVerification()?.await()
                        } else {
                            auth.signInWithEmailAndPassword(email.trim(), password).await()
                        }
                        onAuthenticated()
                    } catch (e: Exception) {
                        errorMessage = e.localizedMessage ?: "Échec de connexion."
                    } finally {
                        loading = false
                    }
                }
            },
            enabled = !loading && email.isNotBlank() && password.length >= 8,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) {
            Text(if (loading) "Chargement..." else if (isRegister) "Créer mon compte" else "Se connecter")
        }

        Spacer(Modifier.height(12.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            TextButton(onClick = { isRegister = !isRegister }) {
                Text(if (isRegister) "Déjà inscrit ?" else "Créer un compte")
            }
            TextButton(onClick = {
                scope.launch {
                    if (email.isNotBlank()) {
                        runCatching { auth.sendPasswordResetEmail(email.trim()).await() }
                        infoMessage = "Lien de réinitialisation envoyé si le compte existe."
                    } else {
                        errorMessage = "Saisissez votre adresse e-mail ci-dessus."
                    }
                }
            }) {
                Text("Mot de passe oublié")
            }
        }
    }
}
