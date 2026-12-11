import React, {useState} from 'react';
import {Flag, X} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';

interface ReportModalProps {
  targetType: 'post' | 'photo' | 'message' | 'profile' | 'question';
  targetId: number;
  label: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

const REASONS = [
  'Contenu inapproprié ou choquant',
  'Harcèlement ou propos haineux',
  'Spam ou tentative d’arnaque',
  'Atteinte à la vie privée',
  'Autre motif',
];

export const ReportModal: React.FC<ReportModalProps> = ({
  targetType,
  targetId,
  label,
  onClose,
  onSubmitted,
}) => {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    const res = await safeApiFetch('/api/reports', {
      method: 'POST',
      body: JSON.stringify({targetType, targetId, reason, details}),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Impossible d’envoyer le signalement.');
      return;
    }
    setDone(true);
    onSubmitted?.();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-rose-500" />
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
              Signaler : {label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {done ? (
          <div className="mt-4 space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Votre signalement a bien été transmis à l’équipe de modération.
              L’assistant Lia et un modérateur humain l’examineront
              prochainement.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-xl wb-accent-bg text-slate-950 font-semibold text-sm"
            >
              Fermer
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Motif principal
              </label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100"
              >
                {REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Précisions (facultatif)
              </label>
              <textarea
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Décrivez brièvement le problème constaté..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-500 font-medium">{error}</p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-medium disabled:opacity-50"
              >
                {submitting ? 'Envoi...' : 'Envoyer le signalement'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
