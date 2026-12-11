import React, {useEffect} from 'react';
import {X} from 'lucide-react';

interface ImageLightboxProps {
  src: string;
  caption?: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  src,
  caption,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-4"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Fermer l’image"
        className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition"
      >
        <X className="h-5 w-5" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="max-w-5xl max-h-[85vh] flex flex-col items-center gap-3"
      >
        <img
          src={src}
          alt={caption || 'Aperçu photo'}
          referrerPolicy="no-referrer"
          className="max-h-[78vh] max-w-full rounded-2xl object-contain shadow-2xl border border-white/10"
        />
        {caption && (
          <p className="text-sm text-slate-200 text-center max-w-xl">
            {caption}
          </p>
        )}
      </div>
    </div>
  );
};
