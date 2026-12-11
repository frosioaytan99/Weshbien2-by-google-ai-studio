import React, {useState} from 'react';
import {Download, Share, Smartphone, X} from 'lucide-react';
import {usePWAInstall} from '../lib/pwa';

interface PWAInstallButtonProps {
  compact?: boolean;
  onOpenGuide?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  onOpenGuide,
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    } else if (onOpenGuide) {
      onOpenGuide();
    } else {
      setShowIOSGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-colors whitespace-nowrap shrink-0 min-h-[44px] ${
          compact
            ? 'px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            : 'px-4 py-2.5 text-sm text-slate-950 wb-accent-bg wb-neon-shadow font-semibold'
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Installer Weshbien2</span>
      </button>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Smartphone className="h-5 w-5 wb-accent-text" />
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                  Installer sur votre appareil
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Fermer"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300">
                <p>Sur iPhone ou iPad avec Safari :</p>
                <ol className="list-decimal pl-5 space-y-2">
                  <li>
                    Appuyez sur le bouton{' '}
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
                      <Share className="h-4 w-4" /> Partager
                    </span>{' '}
                    dans la barre du navigateur.
                  </li>
                  <li>
                    Faites défiler puis sélectionnez{' '}
                    <strong className="text-slate-900 dark:text-white">
                      Sur l’écran d’accueil
                    </strong>
                    .
                  </li>
                  <li>
                    Confirmez avec{' '}
                    <strong className="text-slate-900 dark:text-white">Ajouter</strong>.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300">
                <p>
                  Sur Android (Chrome, Edge) ou ordinateur, ouvrez le menu du
                  navigateur puis cliquez sur{' '}
                  <strong className="text-slate-900 dark:text-white">
                    Installer l’application
                  </strong>{' '}
                  ou{' '}
                  <strong className="text-slate-900 dark:text-white">
                    Ajouter à l’écran d’accueil
                  </strong>
                  .
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-6 w-full min-h-[44px] rounded-xl bg-slate-900 text-white dark:bg-slate-800 dark:text-slate-100 text-sm font-medium hover:opacity-90 transition"
            >
              Compris
            </button>
          </div>
        </div>
      )}
    </>
  );
};
