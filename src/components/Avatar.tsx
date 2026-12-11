import React, {useState} from 'react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
}

const sizeMap = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-base',
  xl: 'h-24 w-24 text-xl',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  isOnline,
}) => {
  const [failed, setFailed] = useState(false);
  const initials = (name || 'W')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="relative inline-flex shrink-0">
      {src && !failed ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className={`${sizeMap[size]} rounded-full object-cover border border-slate-200 dark:border-slate-700/80`}
        />
      ) : (
        <div
          aria-label={name}
          className={`${sizeMap[size]} rounded-full flex items-center justify-center font-semibold wb-accent-soft wb-accent-text border border-slate-200 dark:border-slate-700/80`}
        >
          {initials}
        </div>
      )}
      {isOnline && (
        <span
          title="En ligne"
          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-[#0E1422]"
        />
      )}
    </div>
  );
};
