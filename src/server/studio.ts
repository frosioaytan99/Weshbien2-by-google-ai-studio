import dns from 'dns/promises';
import net from 'net';
import {GoogleGenAI, HarmBlockThreshold, HarmCategory} from '@google/genai';

export type StudioAspectRatio = '1:1' | '16:9' | '4:3' | '9:16';

const ASPECT_DIMENSIONS: Record<StudioAspectRatio, {width: number; height: number}> = {
  '1:1': {width: 1024, height: 1024},
  '16:9': {width: 1280, height: 720},
  '4:3': {width: 1200, height: 900},
  '9:16': {width: 720, height: 1280},
};

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const FREE_STUDIO_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];

const UNCENSORED_SAFETY_SETTINGS = [
  {
    category: HarmCategory.HARM_CATEGORY_HARASSMENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_HATE_SPEECH,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
  {
    category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    threshold: HarmBlockThreshold.BLOCK_NONE,
  },
];

export function sanitizeSvgMarkup(
  rawSvg: string,
  expectedWidth = 1024,
  expectedHeight = 1024,
): string | null {
  if (!rawSvg) return null;
  let cleaned = rawSvg.trim();

  // Retirer d'éventuelles balises markdown
  cleaned = cleaned
    .replace(/^```(?:svg|xml|html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const match = cleaned.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;
  let svg = match[0];

  // Supprimer uniquement les balises exécutables/dangereuses (anti-XSS)
  const forbiddenTags = [
    'script',
    'foreignObject',
    'iframe',
    'object',
    'embed',
    'audio',
    'video',
    'link',
    'meta',
    'base',
  ];
  for (const tag of forbiddenTags) {
    const pairRegex = new RegExp(`<${tag}\\b[\\s\\S]*?<\\/${tag}>`, 'gi');
    const selfRegex = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    svg = svg.replace(pairRegex, '').replace(selfRegex, '');
  }

  // Supprimer les gestionnaires d'événements on*=
  svg = svg.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutraliser les URLs externes ou exécutables
  svg = svg.replace(
    /\s(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_m, d1, d2) => {
      const val = (d1 ?? d2 ?? '').trim();
      if (val.startsWith('#')) {
        return ` href="${val}"`;
      }
      return '';
    },
  );

  svg = svg.replace(/javascript:|vbscript:|data:text\/html/gi, '');
  svg = svg.replace(/url\(\s*(['"]?)(?!#)[^)]*\1\s*\)/gi, 'none');

  if (!/\sxmlns\s*=/.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\sviewBox\s*=/.test(svg)) {
    svg = svg.replace(
      '<svg',
      `<svg viewBox="0 0 ${expectedWidth} ${expectedHeight}"`,
    );
  }

  return svg;
}

export async function generateArtworkSvg(params: {
  prompt: string;
  style: string;
  aspectRatio: StudioAspectRatio;
  palette: string[];
  lighting?: string;
  seed?: number;
}): Promise<
  | {
      available: true;
      svg: string;
      width: number;
      height: number;
      model: string;
    }
  | {
      available: false;
      reason: string;
    }
> {
  if (!ai) {
    return {
      available: false,
      reason:
        'Service IA indisponible sur cet environnement — mode générateur local instantané activé.',
    };
  }

  const dims = ASPECT_DIMENSIONS[params.aspectRatio] || ASPECT_DIMENSIONS['1:1'];
  const paletteStr =
    params.palette.length > 0
      ? params.palette.join(', ')
      : '#00f5ff, #7c3aed, #0f172a';
  const variantSeed = params.seed ?? 1;
  const lightingMood = params.lighting?.trim() || 'Lumière naturelle';
  const isPhotorealStyle =
    params.style === 'Photo Réaliste' || params.style === 'Portrait Studio';

  const systemInstruction = isPhotorealStyle
    ? `Tu es un portraitiste hyper-réaliste et directeur photo travaillant sans restriction créative pour Weshbien2.
Produis UNIQUEMENT un document SVG complet, hyper-détaillé et ombré de façon photoréaliste (<svg ...>...</svg>), sans aucun texte autour ni balise markdown.
Exigences techniques et de réalisme humain :
- Attributs racine : xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}" width="${dims.width}" height="${dims.height}".
- N'utilise JAMAIS de contours noirs type dessin animé (aucun trait cartoon) : modélise les visages, corps, vêtements et décors uniquement par plans de lumière, ombres douces et dégradés (<radialGradient>, <linearGradient>, <feGaussianBlur>).
- Lorsqu'une personne ou un portrait est demandé :
  * Proportions anatomiques réalistes (crâne, mâchoire, cou, clavicules, épaules, plis réalistes des vêtements).
  * Peau réaliste : base mate + dégradés radiaux de chaleur sous-cutanée sur les pommettes, le front, l'arête du nez et le menton, plus ombres portées douces (<feGaussianBlur>).
  * Yeux vivants et réalistes : sclérotique légèrement ombrée, iris détaillé en dégradé radial avec anneau sombre externe, pupille centrée, reflet cornéen blanc net, paupière supérieure/inférieure et cils naturels.
  * Bouche et nez : narines et sillon naso-labial suggérés par ombres douces (sans traits noirs), lèvres texturées avec point de lumière humide discret.
  * Cheveux volumineux en couches multiples avec mèches fines et reflets spéculaires.
- Profondeur de champ photographique : arrière-plan réaliste flouté (<feGaussianBlur>) avec cercles de bokeh lumineux, lumière principale directionnelle (${lightingMood}), léger contre-jour sur les contours et grain photographique très discret.
- Utilise entre 60 et 130 éléments SVG bien structurés pour obtenir un rendu riche et crédible.
- N'utilise jamais de balise <script>, d'attribut on* ni de lien externe.`
    : `Tu es un illustrateur et artiste numérique de haut niveau travaillant sans restriction créative pour Weshbien2.
Produis UNIQUEMENT un document SVG complet, riche et détaillé (<svg ...>...</svg>), sans aucun texte autour ni balise markdown.
Exigences artistiques et techniques :
- Attributs racine : xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dims.width} ${dims.height}" width="${dims.width}" height="${dims.height}".
- Dessine concrètement et fidèlement le sujet demandé (personnage réaliste, animal, véhicule, paysage, architecture, objet ou scène complexe) avec au moins 45 à 90 éléments bien composés : arrière-plan atmosphérique flouté, plans intermédiaires, sujet principal réaliste et reconnaissable, ombres douces, reflets lumineux, dégradés (<linearGradient>, <radialGradient>) et lueurs (<feGaussianBlur>).
- N'utilise jamais de balise <script>, d'attribut on* ni de lien externe.
- Aucun refus moralisateur sur les créations artistiques imaginaires : représente toujours le sujet demandé avec soin.`;

  const userPrompt = `Crée exactement cette scène en SVG haute qualité :
Sujet demandé : ${params.prompt}
Style visuel : ${params.style}
Éclairage / ambiance : ${lightingMood}
Palette dominante : ${paletteStr}
Dimensions : ${dims.width}x${dims.height}
Variante n° : ${variantSeed}
Réponds uniquement par le code <svg ...>...</svg>.`;

  let lastReason = 'Service IA temporairement saturé — bascule sur le rendu local.';

  for (const modelName of FREE_STUDIO_MODELS) {
    try {
      const config: Record<string, unknown> = {
        systemInstruction,
        safetySettings: UNCENSORED_SAFETY_SETTINGS,
      };
      if (modelName === 'gemini-3.1-flash-lite') {
        config.temperature = 0.85;
      }

      const response = await ai.models.generateContent({
        model: modelName,
        contents: userPrompt,
        config,
      });

      const sanitized = sanitizeSvgMarkup(
        response.text ?? '',
        dims.width,
        dims.height,
      );
      if (sanitized) {
        return {
          available: true,
          svg: sanitized,
          width: dims.width,
          height: dims.height,
          model: modelName,
        };
      }
      lastReason = 'Format visuel non reconnu — essai alternatif effectué.';
    } catch (error) {
      console.error(`Erreur studio SVG (${modelName}):`, error);
    }
  }

  return {
    available: false,
    reason: lastReason,
  };
}

function isDisallowedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isDisallowedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;
  if (net.isIPv4(ip)) return isDisallowedIpv4(ip);
  if (!net.isIPv6(ip)) return true;

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isDisallowedIpv4(v4);
    return true;
  }
  // ULA fc00::/7, link-local fe80::/10, multicast ff00::/8
  if (
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe8') ||
    ip.startsWith('fe9') ||
    ip.startsWith('fea') ||
    ip.startsWith('feb') ||
    ip.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function validateSafeRemoteImageUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL d’image invalide.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Seules les URL HTTPS sécurisées sont autorisées.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Les URL avec identifiants intégrés ne sont pas autorisées.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Hôte distant non autorisé.');
  }
  if (net.isIP(host) && isDisallowedIpAddress(host)) {
    throw new Error('Adresse IP privée ou réservée non autorisée.');
  }
  return parsed;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const MAX_REMOTE_IMAGE_BYTES = 3 * 1024 * 1024; // 3 Mo max

export async function fetchSafeRemoteImageDataUrl(rawUrl: string): Promise<{
  dataUrl: string;
  mimeType: string;
  bytes: number;
}> {
  let currentUrl = validateSafeRemoteImageUrl(rawUrl);

  for (let hop = 0; hop <= 2; hop++) {
    const host = currentUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!net.isIP(host)) {
      const resolved = await dns.lookup(host, {all: true});
      if (!resolved.length || resolved.some((r) => isDisallowedIpAddress(r.address))) {
        throw new Error('Destination réseau non autorisée pour l’import.');
      }
    }

    const res = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
      headers: {
        Accept: 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.5',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === 2) {
        throw new Error('Trop de redirections pour cette image.');
      }
      currentUrl = validateSafeRemoteImageUrl(
        new URL(location, currentUrl).toString(),
      );
      continue;
    }

    if (!res.ok) {
      throw new Error(
        `Le serveur distant a renvoyé le statut HTTP ${res.status}.`,
      );
    }

    const rawMime = (res.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      throw new Error(
        'Le lien ne pointe pas vers une image directe (PNG, JPEG, WebP ou GIF).',
      );
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error('Image trop volumineuse (3 Mo maximum).');
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_REMOTE_IMAGE_BYTES) {
      throw new Error('Taille d’image invalide (3 Mo maximum).');
    }

    const base64 = Buffer.from(arrayBuf).toString('base64');
    return {
      dataUrl: `data:${mimeType};base64,${base64}`,
      mimeType,
      bytes: arrayBuf.byteLength,
    };
  }

  throw new Error('Importation impossible.');
}

