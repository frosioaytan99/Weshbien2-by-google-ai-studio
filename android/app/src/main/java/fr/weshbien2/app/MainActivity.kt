package fr.weshbien2.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Mail
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.google.firebase.auth.FirebaseAuth
import fr.weshbien2.app.data.Profile
import fr.weshbien2.app.data.WeshbienApiClient
import fr.weshbien2.app.ui.screens.AuthScreen
import fr.weshbien2.app.ui.screens.FeedScreen
import fr.weshbien2.app.ui.screens.MessagesScreen
import fr.weshbien2.app.ui.screens.ProfileScreen
import fr.weshbien2.app.ui.theme.AccentPalette
import fr.weshbien2.app.ui.theme.WeshbienTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val auth = remember { FirebaseAuth.getInstance() }
            val api = remember { WeshbienApiClient(auth) }
            var isSignedIn by remember { mutableStateOf(auth.currentUser != null) }
            var profile by remember { mutableStateOf<Profile?>(null) }
            var darkTheme by remember { mutableStateOf(true) }
            var accent by remember { mutableStateOf(AccentPalette.CYAN) }

            LaunchedEffect(isSignedIn) {
                if (isSignedIn) {
                    runCatching { api.fetchMe() }.onSuccess { p ->
                        profile = p
                        darkTheme = p.themeMode != "light"
                        accent = AccentPalette.entries.find { it.key == p.accentColor } ?: AccentPalette.CYAN
                    }
                } else {
                    profile = null
                }
            }

            WeshbienTheme(darkTheme = darkTheme, accent = accent) {
                if (!isSignedIn) {
                    AuthScreen(onAuthenticated = { isSignedIn = true })
                } else {
                    val navController = rememberNavController()
                    Scaffold(
                        bottomBar = {
                            NavigationBar {
                                NavigationBarItem(
                                    selected = false,
                                    onClick = { navController.navigate("feed") },
                                    icon = { Icon(Icons.Default.Home, contentDescription = "Fil") },
                                    label = { Text("Fil") },
                                )
                                NavigationBarItem(
                                    selected = false,
                                    onClick = { navController.navigate("messages") },
                                    icon = { Icon(Icons.Default.Mail, contentDescription = "Messages") },
                                    label = { Text("Messages") },
                                )
                                NavigationBarItem(
                                    selected = false,
                                    onClick = { navController.navigate("profile") },
                                    icon = { Icon(Icons.Default.Person, contentDescription = "Profil") },
                                    label = { Text("Profil") },
                                )
                            }
                        },
                    ) { innerPadding ->
                        NavHost(
                            navController = navController,
                            startDestination = "feed",
                            modifier = Modifier.padding(innerPadding),
                        ) {
                            composable("feed") { FeedScreen(api = api) }
                            composable("messages") { MessagesScreen(api = api) }
                            composable("profile") {
                                ProfileScreen(
                                    profile = profile,
                                    darkTheme = darkTheme,
                                    onToggleTheme = { darkTheme = it },
                                    onSelectAccent = { accent = it },
                                    onSignOut = {
                                        auth.signOut()
                                        isSignedIn = false
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
