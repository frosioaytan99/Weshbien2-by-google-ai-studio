import React from 'react';
import {
  Camera,
  Lock,
  MessageCircle,
  Moon,
  Shield,
  Smartphone,
  Sun,
  Users,
  WifiOff,
} from 'lucide-react';
import type {ThemeMode} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface LandingPageProps {
  themeMode: ThemeMode;
  isOnline: boolean;
  serverReachable: boolean;
  onToggleTheme: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onOpenInstallGuide: () => void;
  onOpenOfflineGuest: () => void;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  themeMode,
  isOnline,
  serverReachable,
  onToggleTheme,
  onOpenAuth,
  onOpenInstallGuide,
  onOpenOfflineGuest,
}) => {
  return (
    <div className="min-h-screen wb-surface-bg text-slate-900 dark:text-slate-100">
      {/* Header strictement 3 zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#060913]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#accueil"
            className="text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 font-display"
          >
            Weshbien2
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#fonctionnalites"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Découvrir
            </a>
            <a
              href="#galerie"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Galerie
            </a>
            <a
              href="#installer"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Installer
            </a>
            <a
              href="#securite"
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Sécurité
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-4 py-2 min-h-[40px] rounded-xl wb-accent-bg wb-neon-shadow text-slate-950 text-sm font-semibold transition whitespace-nowrap shrink-0"
            >
              Se connecter
            </button>
          </div>
        </div>
      </header>

      {(!isOnline || !serverReachable) && (
        <div className="bg-amber-500/10 border-b border-amber-500/25 px-4 py-2 text-xs text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-3.5 w-3.5" />
            {!isOnline
              ? 'Vous êtes hors connexion.'
              : 'Serveur momentanément indisponible — le cache local reste accessible.'}
          </span>
          <button
            type="button"
            onClick={onOpenOfflineGuest}
            className="font-semibold underline hover:opacity-80"
          >
            Consulter le fil local
          </button>
        </div>
      )}

      {/* Hero Section */}
      <section
        id="accueil"
        className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-16 lg:pt-16"
      >
        <div className="grid lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mb-4">
              <span>Réseau social français</span>
              <span aria-hidden="true">·</span>
              <span>Web PWA &amp; Android natif</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 font-medium hover:text-slate-900 dark:hover:text-white transition"
              >
                {themeMode === 'dark' ? (
                  <>
                    <Sun className="h-3.5 w-3.5" />
                    <span>Mode clair</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5" />
                    <span>Mode Dark Neon</span>
                  </>
                )}
              </button>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-slate-900 dark:text-white font-display text-balance">
              Partagez vos moments, vos idées et vos échanges en toute liberté.
            </h1>

            <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl">
              Weshbien2 réunit fil d’actualité, sondages, discussions
              thématiques, albums photos contrôlés et messagerie privée en temps
              réel dans une interface fluide, installable et résiliente.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="min-h-[48px] px-6 py-3 rounded-xl wb-accent-bg wb-neon-shadow text-slate-950 text-sm font-semibold transition whitespace-nowrap"
              >
                Créer un compte
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="min-h-[48px] px-6 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition whitespace-nowrap"
              >
                J’ai déjà un compte
              </button>
              <PWAInstallButton compact onOpenGuide={onOpenInstallGuide} />
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] sm:min-h-[400px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 relative shadow-2xl">
              <img
                src="/src/assets/images/weshbien_hero_night_1796836227738.jpg"
                alt="Membres réunis dans un loft parisien au crépuscule"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex items-end p-6">
                <p className="text-sm text-slate-100 font-medium max-w-md">
                  Un seul compte pour retrouver vos amis sur téléphone Android,
                  iPhone, tablette et ordinateur — même en connexion instable.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Fonctionnalités principales */}
      <section
        id="fonctionnalites"
        className="border-t border-slate-200/80 dark:border-slate-800/80 py-16"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white font-display">
              Conçu pour les vrais échanges du quotidien
            </h2>
            <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-400">
              Chaque espace de Weshbien2 sépare clairement le public, les amis
              proches et vos conversations privées.
            </p>
          </div>

          <div className="mt-10 grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-6">
              <Users className="h-6 w-6 wb-accent-text mb-4" />
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                01. Fil social &amp; Sondages
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Publiez en mode public ou amis, lancez des sondages rapides,
                partagez votre humeur et sauvegardez vos favoris hors ligne.
              </p>
            </div>

            <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-6">
              <MessageCircle className="h-6 w-6 wb-accent-text mb-4" />
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                02. Messagerie privée
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Échanges en temps réel avec photos, indicateurs de lecture et
                confidentialité stricte entre participants.
              </p>
            </div>

            <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-6">
              <Camera className="h-6 w-6 wb-accent-text mb-4" />
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                03. Albums maîtrisés
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Organisez vos photos par visibilité (public, amis, liste
                personnalisée ou privé) avec visionneuse plein écran.
              </p>
            </div>

            <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-6">
              <Shield className="h-6 w-6 wb-accent-text mb-4" />
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                04. Modération Lia
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Signalement rapide des contenus. L’assistante Lia prépare une
                analyse factuelle validée par un modérateur humain.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Galerie éditoriale */}
      <section
        id="galerie"
        className="border-t border-slate-200/80 dark:border-slate-800/80 py-16"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid md:grid-cols-2 gap-6">
          <div className="wb-card rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1422]/95">
            <div className="aspect-[4/3] overflow-hidden">
              <img
                src="/src/assets/images/weshbien_photo_street_1796836228987.jpg"
                alt="Rue parisienne après la pluie au crépuscule"
                referrerPolicy="no-referrer"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Identité Dark Neon &amp; Mode Clair
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Choisissez l’ambiance sombre ou claire et personnalisez votre
                couleur d’accent principale depuis vos préférences.
              </p>
            </div>
          </div>

          <div className="wb-card rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1422]/95">
            <div className="aspect-[4/3] overflow-hidden">
              <img
                src="/src/assets/images/weshbien_photo_studio_1796836229110.jpg"
                alt="Espace créatif avec appareil photo argentique et vinyle"
                referrerPolicy="no-referrer"
                loading="lazy"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-5">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Bibliothèque de questions &amp; discussions
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Lancez des débats, répondez en photo et utilisez les questions
                brise-glace pour faire connaissance naturellement.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Installer Weshbien2 */}
      <section
        id="installer"
        className="border-t border-slate-200/80 dark:border-slate-800/80 py-16"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="wb-card rounded-2xl bg-white/95 dark:bg-[#0E1422]/95 border border-slate-200 dark:border-slate-800 p-6 sm:p-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-xs font-medium wb-accent-text mb-2">
                <Smartphone className="h-4 w-4" />
                <span>Application Web Progressive (PWA)</span>
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-display">
                Installez Weshbien2 sur votre écran d’accueil
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Sans passer par un fichier APK inconnu : ouvrez Weshbien2 dans
                une fenêtre dédiée, recevez les mises à jour automatiquement et
                consultez vos pages mises en cache même hors connexion.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <PWAInstallButton onOpenGuide={onOpenInstallGuide} />
              <button
                type="button"
                onClick={onOpenInstallGuide}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                Voir le guide complet
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Sécurité & Footer */}
      <footer
        id="securite"
        className="border-t border-slate-200/80 dark:border-slate-800/80 py-10"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <Lock className="h-3.5 w-3.5 wb-accent-text" />
            <span>
              Weshbien2 · Authentification sécurisée · Contrôle des accès côté
              serveur
            </span>
          </div>
          <div>© 2026 Weshbien2 — France</div>
        </div>
      </footer>
    </div>
  );
};
