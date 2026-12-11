# Guide de déploiement & tests PWA — Weshbien2

## 1. Déploiement automatisable depuis GitHub

### Option A — Hébergement Cloud Run / Railway (Web + API + WebSocket + Lia)
- Commande de build : `npm run build`
- Commande de démarrage : `npm start` (`tsx server.ts` sur le port `3000`)
- Variables d'environnement requises :
  - `GEMINI_API_KEY` (uniquement côté serveur pour l'assistant Lia)
  - `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`
  - `APP_URL`

### Option B — Hébergement statique (Vercel / Cloudflare Pages / Netlify) + Supabase
- Dossier de build : `dist` (`npm run build`)
- Exécutez `/supabase/schema.sql` et `/supabase/rls.sql` sur votre projet Supabase.
- Renseignez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.

---

## 2. Grille de tests PWA et hors connexion

1. **Installation PWA** : Ouvrir le site sur Android Chrome -> vérifier le bouton « Installer Weshbien2 » ; sur iPhone Safari -> vérifier le guide « Partager > Sur l'écran d'accueil ».
2. **Lancement autonome** : Ouvrir depuis l'icône sur l'écran d'accueil et vérifier l'affichage en fenêtre indépendante (`display: standalone`).
3. **Mode hors connexion** : Couper le réseau -> recharger l'application -> vérifier la présence du bandeau « Mode hors connexion actif », la lecture du fil public mis en cache, et la création d'un brouillon marqué « En attente de synchronisation ».
4. **Retour de connexion** : Réactiver Internet -> vérifier que la file locale est automatiquement envoyée et confirmée par le serveur.
5. **Sécurité du cache** : Vérifier que les conversations privées et jetons secrets ne sont jamais stockés en clair dans le cache public local.
