/**
 * Copie un texte dans le presse-papiers avec repli automatique :
 * 1. Sélectionne visuellement la barre de lien/texte si fournie
 * 2. Tente navigator.clipboard.writeText()
 * 3. Tente document.execCommand('copy') si bloqué
 * 4. Sinon laisse le texte sélectionné dans la barre pour un Ctrl+C / appui long immédiat
 */
export async function copyWithFallback(
  text: string,
  inputEl?: HTMLInputElement | HTMLTextAreaElement | null,
): Promise<'copied' | 'selected'> {
  if (inputEl) {
    try {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange?.(0, inputEl.value.length);
    } catch {
      // ignorer si élément non focusable
    }
  }

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return 'copied';
    }
  } catch {
    // Le navigateur ou le contexte iframe bloque navigator.clipboard
  }

  try {
    if (inputEl && typeof document.execCommand === 'function') {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange?.(0, inputEl.value.length);
      if (document.execCommand('copy')) {
        return 'copied';
      }
    }

    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.top = '0';
    temp.style.left = '-9999px';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.focus();
    temp.select();
    temp.setSelectionRange(0, temp.value.length);
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    document.body.removeChild(temp);

    if (inputEl) {
      inputEl.focus();
      inputEl.select();
      inputEl.setSelectionRange?.(0, inputEl.value.length);
    }

    if (ok) {
      return 'copied';
    }
  } catch {
    // execCommand bloqué également
  }

  return 'selected';
}

export function isAudioAttachmentUrl(url: string): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return (
    clean.endsWith('.webm') ||
    clean.endsWith('.ogg') ||
    clean.endsWith('.m4a') ||
    clean.endsWith('.mp3')
  );
}
