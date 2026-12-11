const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10 Mo avant compression

export async function validateAndCompressImage(
  file: File,
  maxDimension = 1280,
): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Format refusé : utilisez une image JPEG, PNG ou WebP.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image trop lourde (maximum 10 Mo avant optimisation).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Impossible de lire le fichier image.'));
      el.src = bitmapUrl;
    });

    let {width, height} = img;
    if (width > maxDimension || height > maxDimension) {
      const ratio = Math.min(maxDimension / width, maxDimension / height);
      width = Math.round(width * ratio);
      height = Math.round(height * ratio);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Traitement image indisponible sur ce navigateur.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outputType, 0.82);
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function formatFrenchDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatLastSeen(
  isOnline?: boolean,
  lastSeenAt?: string | null,
): string {
  if (isOnline) return 'En ligne maintenant';
  if (!lastSeenAt) return 'Hors ligne';
  const ts = new Date(lastSeenAt).getTime();
  if (!Number.isFinite(ts)) return 'Hors ligne';
  const diffMs = Math.max(0, Date.now() - ts);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'En ligne à l’instant';
  if (diffMin < 60) return `En ligne il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `En ligne il y a ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `En ligne il y a ${diffDays} j`;
  return `En ligne le ${formatFrenchDate(lastSeenAt)}`;
}

