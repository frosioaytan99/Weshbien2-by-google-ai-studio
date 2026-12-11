package fr.weshbien2.app.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import fr.weshbien2.app.data.Profile
import fr.weshbien2.app.ui.theme.AccentPalette

@Composable
fun ProfileScreen(
    profile: Profile?,
    darkTheme: Boolean,
    onToggleTheme: (Boolean) -> Unit,
    onSelectAccent: (AccentPalette) -> Unit,
    onSignOut: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(
            text = profile?.displayName ?: "Profil",
            style = MaterialTheme.typography.headlineSmall,
        )
        Text(
            text = "@${profile?.pseudo ?: "membre"} · ${if (profile?.isOnline == true) "En ligne" else "Hors ligne"}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.primary,
        )
        if (!profile?.bio.isNullOrBlank()) {
            Text(text = profile!!.bio, style = MaterialTheme.typography.bodyMedium)
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text("Mode Dark Neon")
            Switch(checked = darkTheme, onCheckedChange = onToggleTheme)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            AccentPalette.entries.forEach { palette ->
                FilterChip(
                    selected = false,
                    onClick = { onSelectAccent(palette) },
                    label = { Text(palette.key) },
                )
            }
        }

        Button(
            onClick = onSignOut,
            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Se déconnecter")
        }
    }
}
