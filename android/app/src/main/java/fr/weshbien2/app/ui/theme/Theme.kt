package fr.weshbien2.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

enum class AccentPalette(val key: String, val color: Color) {
    CYAN("cyan", Color(0xFF06B6D4)),
    EMERALD("emerald", Color(0xFF10B981)),
    ROSE("rose", Color(0xFFF43F5E)),
    AMBER("amber", Color(0xFFF59E0B)),
    BLUE("blue", Color(0xFF3B82F6)),
}

@Composable
fun WeshbienTheme(
    darkTheme: Boolean = true,
    accent: AccentPalette = AccentPalette.CYAN,
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) {
        darkColorScheme(
            primary = accent.color,
            onPrimary = Color(0xFF070B14),
            background = Color(0xFF070B14),
            onBackground = Color(0xFFF1F5F9),
            surface = Color(0xFF0E1422),
            onSurface = Color(0xFFF1F5F9),
            surfaceVariant = Color(0xFF162035),
            outline = Color(0xFF1E293B),
        )
    } else {
        lightColorScheme(
            primary = accent.color,
            onPrimary = Color.White,
            background = Color(0xFFF8FAFC),
            onBackground = Color(0xFF0F172A),
            surface = Color.White,
            onSurface = Color(0xFF0F172A),
            surfaceVariant = Color(0xFFF1F5F9),
            outline = Color(0xFFE2E8F0),
        )
    }

    MaterialTheme(
        colorScheme = colors,
        content = content,
    )
}
