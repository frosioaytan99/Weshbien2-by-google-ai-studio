# Weshbien2

Réseau social français construit avec une identité visuelle **Dark Neon** (et un véritable **Mode Clair** personnalisable), regroupant une application Web installable (**PWA**) avec mode hors connexion intelligent, un backend PostgreSQL sécurisé avec assistant de modération **Lia** (`@google/genai`), et une application **Android native** en Kotlin & Jetpack Compose partageant les mêmes comptes et données.

---

## Architecture du dépôt

- **`/src`** : Application Web React 19 + TypeScript + Tailwind CSS v4 + PWA (`vite-plugin-pwa`).
  - `src/components/LandingPage.tsx`, `AuthModal.tsx`, `FeedView.tsx`, `DiscussionsView.tsx`, `MessagesView.tsx`, `AlbumsView.tsx`, `FriendsView.tsx`, `NotificationsView.tsx`, `ProfileView.tsx`, `AdminView.tsx`, `InstallGuideView.tsx`.
  - `src/lib/pwa.ts`, `src/lib/offline.ts`, `src/lib/imageCompression.ts`, `src/lib/firebase.ts`.
- **`/server.ts` & `/src/server`** : API REST Express, WebSocket temps réel (`/ws`), limitation de requêtes (`rateLimit.ts`), assistant de modération **Lia** (`lia.ts`), et accès PostgreSQL via Drizzle ORM (`src/db/schema.ts`).
- **`/supabase`** : Scripts SQL prêts pour Supabase (`schema.sql` et `rls.sql`) couvrant les 16 tables et leurs politiques de sécurité Row Level Security.
- **`/android`** : Application Android native en **Kotlin + Jetpack Compose + Navigation Compose**, connectée à la même authentification et au même backend.
- **`/tests`** : Tests automatisés (`tests/weshbien.test.ts`).

---

## Installation & Lancement local

1. Copiez `.env.example` vers `.env` et renseignez les variables nécessaires (ne jamais commiter de secrets).
2. Installez les dépendances :
   ```bash
   npm install
   ```
3. Démarrez l'application Web + API + WebSocket sur le port 3000 :
   ```bash
   npm run dev
   ```
4. Exécutez les vérifications et tests :
   ```bash
   npm run lint
   npm run build
   node --experimental-strip-types --test tests/weshbien.test.ts
   ```

---

## Configuration Supabase (si déploiement externe)

1. Créez un projet Supabase et ouvrez **SQL Editor**.
2. Exécutez `/supabase/schema.sql`, puis `/supabase/rls.sql`.
3. Renseignez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` dans vos variables d'environnement (ne jamais exposer `SUPABASE_SERVICE_ROLE_KEY` côté navigateur ou Android).

---

## Application Android native

1. Ouvrez le dossier `/android` dans **Android Studio Ladybug** (ou plus récent).
2. Ajoutez votre fichier `google-services.json` dans `android/app/` (lié au même projet Firebase Auth que le site Web).
3. Définissez `WESHBIEN2_API_URL` et `WESHBIEN2_WS_URL` dans `gradle.properties` vers l'URL publique de votre déploiement.
4. Compilez et lancez sur émulateur ou téléphone Android.

---

## Déploiement & PWA

Consultez [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) pour les instructions complètes d'hébergement statique / Cloud Run / Railway et la grille de tests PWA hors connexion.
