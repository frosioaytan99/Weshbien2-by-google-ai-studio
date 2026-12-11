import React from 'react';
import {
  CheckCircle2,
  Monitor,
  Share,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../lib/pwa';
import {PWAInstallButton} from './PWAInstallButton';

interface InstallGuideViewProps {
  onBack?: () => void;
}

export const InstallGuideView: React.FC<InstallGuideViewProps> = ({onBack}) => {
  const {isInstalled, isIOS} = usePWAInstall();
  const isOnline = useOnlineStatus();

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white font-display">
            Installer Weshbien2
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Accès rapide depuis votre écran d’accueil sans télécharger de
            fichier APK inconnu.
          </p>
        </div>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Retour
          </button>
        )}
      </div>

      {isInstalled ? (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/30 p-5 flex items-center gap-3 text-sm text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>
            Weshbien2 est déjà installé et fonctionne actuellement en mode
            application indépendante.
          </span>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Installation directe en un geste
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              {isIOS
                ? 'Appareil iOS détecté : suivez les étapes Safari ci-dessous.'
                : 'Utilisez le bouton ci-contre si votre navigateur propose l’installation directe.'}
            </p>
          </div>
          <PWAInstallButton />
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-semibold">
            <Smartphone className="h-5 w-5 wb-accent-text" />
            <h3>Sur Android (Chrome, Edge, Brave)</h3>
          </div>
          <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <li>Appuyez sur « Installer Weshbien2 » ci-dessus.</li>
            <li>
              Si le bouton n’apparaît pas, ouvrez le menu <strong>⋮</strong> en
              haut à droite du navigateur.
            </li>
            <li>
              Sélectionnez <strong>Installer l’application</strong> ou{' '}
              <strong>Ajouter à l’écran d’accueil</strong>.
            </li>
          </ol>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-semibold">
            <Share className="h-5 w-5 wb-accent-text" />
            <h3>Sur iPhone / iPad (Safari)</h3>
          </div>
          <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-600 dark:text-slate-300">
            <li>Ouvrez Weshbien2 dans Safari.</li>
            <li>
              Appuyez sur l’icône <strong>Partager</strong> (carré avec flèche
              vers le haut).
            </li>
            <li>
              Choisissez <strong>Sur l’écran d’accueil</strong> puis appuyez sur{' '}
              <strong>Ajouter</strong>.
            </li>
          </ol>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-semibold">
            <Monitor className="h-5 w-5 wb-accent-text" />
            <h3>Sur ordinateur (Windows, macOS, Linux)</h3>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Dans Chrome ou Edge, cliquez sur l’icône d’installation dans la
            barre d’adresse pour lancer Weshbien2 dans sa propre fenêtre. Les
            mises à jour s’appliquent automatiquement.
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-slate-900 dark:text-white font-semibold">
            <WifiOff className="h-5 w-5 wb-accent-text" />
            <h3>Mode hors connexion intelligent</h3>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            État actuel :{' '}
            <strong className="text-slate-900 dark:text-white">
              {isOnline ? 'En ligne' : 'Hors connexion'}
            </strong>
            . Sans Internet, vous pouvez ouvrir l’application et consulter les
            publications publiques en cache. Les brouillons créés hors ligne
            attendent la reconnexion avant d’être marqués comme envoyés.
          </p>
        </div>
      </div>
    </div>
  );
};
