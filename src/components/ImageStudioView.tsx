import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Camera,
  Check,
  Clipboard,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  Frame,
  Globe,
  ImagePlus,
  Images,
  Link2,
  MessageCircle,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserCircle2,
  Wand2,
} from 'lucide-react';
import {safeApiFetch} from '../lib/apiClient';
import {copyWithFallback} from '../lib/clipboardFallback';
import type {AlbumItem, ConversationItem, PostItem, Profile} from '../types';

type AspectRatio = '1:1' | '16:9' | '4:3' | '9:16';
type StudioStyle =
  | 'Photo Réaliste'
  | 'Portrait Studio'
  | 'Illustration IA'
  | 'Dark Neon'
  | 'Aurore Cosmique'
  | 'Synthwave Rétro';

type LightingPreset =
  | 'Lumière naturelle'
  | 'Studio cinéma'
  | 'Golden Hour'
  | 'Nuit urbaine';

interface StudioPalette {
  id: string;
  label: string;
  colors: [string, string, string];
}

interface PhotoFilters {
  brightness: number;
  contrast: number;
  saturation: number;
  vignette: number;
}

type FrameStyle = 'none' | 'polaroid' | 'neon' | 'cinema';
type TextPosition = 'top' | 'center' | 'bottom';
const TEXT_COLOR_SWATCHES = ['#FFFFFF', '#00F5FF', '#FDE047', '#FB7185'] as const;

interface SavedStudioCreation {
  id: string;
  prompt: string;
  style: StudioStyle;
  ratio: AspectRatio;
  dataUrl: string;
  engineLabel: string;
  createdAt: string;
}

interface ImageStudioViewProps {
  currentUser: Profile;
  albums: AlbumItem[];
  conversations?: ConversationItem[];
  isOnline: boolean;
  serverReachable: boolean;
  onPostPublished: (post?: PostItem) => void;
  onProfileUpdated: (updated: Profile) => void;
  onSendToConversation?: (
    conversationId: number,
    dataUrl: string,
    caption?: string,
  ) => void;
  onRefresh: () => Promise<void>;
}

const STUDIO_HISTORY_KEY = 'wb2_studio_history_v1';
const PERCHANCE_CUSTOM_URL_KEY = 'wb2_perchance_custom_url_v1';
const DEFAULT_USER_PERCHANCE_URL = 'https://perchance.org/natsevknzt';

function normalizePerchanceUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://perchance.org/${candidate.replace(/^\/+/, '')}`;
  }
  try {
    const parsed = new URL(candidate);
    if (
      parsed.protocol !== 'https:' ||
      (parsed.hostname !== 'perchance.org' &&
        !parsed.hostname.endsWith('.perchance.org'))
    ) {
      return null;
    }
    parsed.searchParams.delete('fbclid');
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (key.toLowerCase().startsWith('utm_')) {
        parsed.searchParams.delete(key);
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function extractImageUrlFromHtml(html: string): string | null {
  if (!html) return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const img = doc.querySelector('img');
    const src = img?.getAttribute('src')?.trim() || '';
    if (src.startsWith('data:image/') || src.startsWith('https://')) {
      return src;
    }
  } catch {
    // ignore
  }
  return null;
}

const DEFAULT_FILTERS: PhotoFilters = {
  brightness: 100,
  contrast: 104,
  saturation: 105,
  vignette: 22,
};

const RATIO_DIMENSIONS: Record<AspectRatio, {w: number; h: number; label: string}> = {
  '1:1': {w: 1024, h: 1024, label: '1:1 Carré'},
  '16:9': {w: 1280, h: 720, label: '16:9 Bannière'},
  '4:3': {w: 1200, h: 900, label: '4:3 Photo'},
  '9:16': {w: 720, h: 1280, label: '9:16 Story'},
};

const PALETTES: StudioPalette[] = [
  {id: 'natural', label: 'Peau & Naturel', colors: ['#F5D0B5', '#D97757', '#111827']},
  {id: 'cyan', label: 'Néon Cyan', colors: ['#00F5FF', '#6366F1', '#070B19']},
  {id: 'emerald', label: 'Émeraude', colors: ['#10B981', '#06B6D4', '#051513']},
  {id: 'rose', label: 'Rose Pulse', colors: ['#F43F5E', '#A855F7', '#14081A']},
  {id: 'amber', label: 'Golden Hour', colors: ['#F59E0B', '#EF4444', '#160D06']},
];

const STYLES: StudioStyle[] = [
  'Photo Réaliste',
  'Portrait Studio',
  'Illustration IA',
  'Dark Neon',
  'Aurore Cosmique',
  'Synthwave Rétro',
];

const LIGHTING_PRESETS: LightingPreset[] = [
  'Lumière naturelle',
  'Studio cinéma',
  'Golden Hour',
  'Nuit urbaine',
];

const PROMPT_SUGGESTIONS = [
  "Portrait réaliste d'une jeune femme souriante à Paris au coucher du soleil, lumière dorée, bokeh naturel",
  "Portrait studio d'un jeune homme confiant en veste sombre, éclairage cinématique doux",
  'Deux amis qui rient sur une terrasse parisienne en fin d’après-midi, photo prise sur le vif',
  'Portrait urbain de nuit sous les néons bleus, reflets réalistes sur le visage',
];

function isAiStyle(style: StudioStyle): boolean {
  return (
    style === 'Photo Réaliste' ||
    style === 'Portrait Studio' ||
    style === 'Illustration IA'
  );
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number) {
  let s = seed || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10000) / 10000;
  };
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const testLine = line ? `${line} ${w}` : w;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = testLine;
    }
  }
  if (line) lines.push(line);

  const startY = y - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, idx) => {
    ctx.fillText(l, x, startY + idx * lineHeight);
  });
}

function renderProceduralArtwork(params: {
  canvas: HTMLCanvasElement;
  prompt: string;
  style: StudioStyle;
  ratio: AspectRatio;
  palette: [string, string, string];
  lighting: LightingPreset;
  seedNonce: number;
  bgImage: HTMLImageElement | null;
}): string {
  const dims = RATIO_DIMENSIONS[params.ratio];
  const {canvas} = params;
  canvas.width = dims.w;
  canvas.height = dims.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const [c1, c2, cBg] = params.palette;
  const rng = createRng(
    hashSeed(`${params.prompt}:${params.style}:${params.lighting}:${params.seedNonce}`),
  );

  // Si l'utilisateur importe une vraie photo, la conserver nette en pleine définition
  if (params.bgImage) {
    const img = params.bgImage;
    const scale = Math.max(dims.w / img.width, dims.h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (dims.w - dw) / 2, (dims.h - dh) / 2, dw, dh);

    if (params.style !== 'Photo Réaliste' && params.style !== 'Portrait Studio') {
      const tint = ctx.createLinearGradient(0, 0, dims.w, dims.h);
      tint.addColorStop(0, `${c1}2A`);
      tint.addColorStop(1, `${c2}30`);
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, dims.w, dims.h);
    }
    return canvas.toDataURL('image/png');
  }

  const baseGrad = ctx.createLinearGradient(0, 0, dims.w, dims.h);
  baseGrad.addColorStop(0, cBg);
  baseGrad.addColorStop(0.55, '#111827');
  baseGrad.addColorStop(1, cBg);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, dims.w, dims.h);

  if (params.style === 'Photo Réaliste' || params.style === 'Portrait Studio') {
    // Arrière-plan studio bokeh doux pour fallback hors ligne
    for (let i = 0; i < 14; i++) {
      const bx = rng() * dims.w;
      const by = rng() * dims.h;
      const br = Math.min(dims.w, dims.h) * (0.06 + rng() * 0.22);
      const rad = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      const col = i % 2 === 0 ? c1 : c2;
      rad.addColorStop(0, `${col}38`);
      rad.addColorStop(0.65, `${col}12`);
      rad.addColorStop(1, 'transparent');
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, dims.w, dims.h);
    }

    // Silhouette portrait douce éclairée au centre (mode hors ligne)
    const cx = dims.w * 0.5;
    const headY = dims.h * 0.36;
    const headR = Math.min(dims.w, dims.h) * 0.145;
    const keyGlow = ctx.createRadialGradient(
      cx - headR * 0.35,
      headY - headR * 0.3,
      headR * 0.1,
      cx,
      headY,
      headR * 1.9,
    );
    keyGlow.addColorStop(0, `${c1}CC`);
    keyGlow.addColorStop(0.55, `${c2}66`);
    keyGlow.addColorStop(1, 'transparent');
    ctx.fillStyle = keyGlow;
    ctx.beginPath();
    ctx.arc(cx, headY, headR * 1.9, 0, Math.PI * 2);
    ctx.fill();

    // Épaules et buste ombrés
    const bodyGrad = ctx.createLinearGradient(cx, headY + headR, cx, dims.h);
    bodyGrad.addColorStop(0, `${c2}99`);
    bodyGrad.addColorStop(1, '#090D16');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(cx, dims.h * 0.86, headR * 2.25, dims.h * 0.38, 0, Math.PI, 0, false);
    ctx.lineTo(cx + headR * 2.25, dims.h);
    ctx.lineTo(cx - headR * 2.25, dims.h);
    ctx.closePath();
    ctx.fill();

    // Tête modelée en dégradé
    const headGrad = ctx.createRadialGradient(
      cx - headR * 0.28,
      headY - headR * 0.25,
      headR * 0.08,
      cx,
      headY,
      headR * 1.15,
    );
    headGrad.addColorStop(0, c1);
    headGrad.addColorStop(0.7, c2);
    headGrad.addColorStop(1, '#1E293B');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(cx, headY, headR * 0.84, headR * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL('image/png');
  }

  for (let i = 0; i < 4; i++) {
    const gx = rng() * dims.w;
    const gy = rng() * dims.h;
    const gr = Math.min(dims.w, dims.h) * (0.28 + rng() * 0.35);
    const rad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
    const color = i % 2 === 0 ? c1 : c2;
    rad.addColorStop(0, `${color}55`);
    rad.addColorStop(1, 'transparent');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, dims.w, dims.h);
  }

  if (params.style === 'Synthwave Rétro') {
    const horizon = dims.h * 0.56;
    const sunRadius = Math.min(dims.w, dims.h) * 0.22;
    const sunGrad = ctx.createLinearGradient(
      dims.w / 2,
      horizon - sunRadius,
      dims.w / 2,
      horizon + sunRadius * 0.3,
    );
    sunGrad.addColorStop(0, c1);
    sunGrad.addColorStop(1, c2);
    ctx.save();
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(dims.w / 2, horizon - sunRadius * 0.15, sunRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = cBg;
    for (let s = 0; s < 5; s++) {
      const sy = horizon - sunRadius * 0.1 + s * (sunRadius * 0.19);
      ctx.fillRect(
        dims.w / 2 - sunRadius - 4,
        sy,
        sunRadius * 2 + 8,
        4 + s * 2.5,
      );
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = `${c1}66`;
    ctx.lineWidth = 2;
    for (let y = horizon; y <= dims.h; y += Math.max(18, (y - horizon + 18) * 0.24)) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dims.w, y);
      ctx.stroke();
    }
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(dims.w / 2 + i * 28, horizon);
      ctx.lineTo(dims.w / 2 + i * 190, dims.h);
      ctx.stroke();
    }
    ctx.restore();
  } else if (params.style === 'Aurore Cosmique') {
    for (let w = 0; w < 6; w++) {
      ctx.save();
      ctx.beginPath();
      const baseY = dims.h * (0.25 + w * 0.11);
      ctx.moveTo(0, baseY);
      for (let x = 0; x <= dims.w; x += dims.w / 6) {
        const yOff = (rng() - 0.5) * dims.h * 0.25;
        ctx.lineTo(x, baseY + yOff);
      }
      ctx.strokeStyle = w % 2 === 0 ? `${c1}88` : `${c2}88`;
      ctx.lineWidth = 14 + rng() * 26;
      ctx.shadowBlur = 35;
      ctx.shadowColor = w % 2 === 0 ? c1 : c2;
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#FFFFFF';
    for (let st = 0; st < 85; st++) {
      ctx.globalAlpha = 0.25 + rng() * 0.75;
      ctx.beginPath();
      ctx.arc(rng() * dims.w, rng() * dims.h, 0.8 + rng() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.save();
    ctx.strokeStyle = `${c1}22`;
    ctx.lineWidth = 1;
    const step = 64;
    for (let x = 0; x < dims.w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, dims.h);
      ctx.stroke();
    }
    for (let y = 0; y < dims.h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dims.w, y);
      ctx.stroke();
    }
    ctx.restore();

    for (let c = 0; c < 5; c++) {
      ctx.save();
      ctx.strokeStyle = c % 2 === 0 ? c1 : c2;
      ctx.lineWidth = 3 + rng() * 6;
      ctx.shadowBlur = 28;
      ctx.shadowColor = c % 2 === 0 ? c1 : c2;
      ctx.beginPath();
      ctx.moveTo(0, rng() * dims.h);
      ctx.bezierCurveTo(
        dims.w * 0.3,
        rng() * dims.h,
        dims.w * 0.7,
        rng() * dims.h,
        dims.w,
        rng() * dims.h,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  return canvas.toDataURL('image/png');
}

async function applyPhotoFinishingToDataUrl(params: {
  sourceUrl: string;
  width: number;
  height: number;
  overlayText: string;
  textPosition: TextPosition;
  textColor: string;
  frameStyle: FrameStyle;
  accentColor: string;
  filters: PhotoFilters;
}): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Image load failed'));
    image.src = params.sourceUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = params.width;
  canvas.height = params.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return params.sourceUrl;

  if (params.frameStyle === 'polaroid') {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, params.width, params.height);
    const padX = Math.round(params.width * 0.05);
    const padTop = Math.round(params.height * 0.05);
    const padBottom = Math.round(params.height * 0.14);
    ctx.save();
    ctx.filter = `brightness(${params.filters.brightness}%) contrast(${params.filters.contrast}%) saturate(${params.filters.saturation}%)`;
    ctx.drawImage(
      img,
      padX,
      padTop,
      params.width - padX * 2,
      params.height - padTop - padBottom,
    );
    ctx.restore();
  } else {
    ctx.save();
    ctx.filter = `brightness(${params.filters.brightness}%) contrast(${params.filters.contrast}%) saturate(${params.filters.saturation}%)`;
    ctx.drawImage(img, 0, 0, params.width, params.height);
    ctx.restore();
  }

  if (params.filters.vignette > 0 && params.frameStyle !== 'polaroid') {
    const vAlpha = Math.min(0.75, params.filters.vignette / 100);
    const vig = ctx.createRadialGradient(
      params.width / 2,
      params.height / 2,
      Math.min(params.width, params.height) * 0.32,
      params.width / 2,
      params.height / 2,
      Math.max(params.width, params.height) * 0.75,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(4,8,16,${vAlpha.toFixed(2)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, params.width, params.height);
  }

  if (params.frameStyle === 'cinema') {
    const barH = Math.round(params.height * 0.085);
    ctx.fillStyle = '#030712';
    ctx.fillRect(0, 0, params.width, barH);
    ctx.fillRect(0, params.height - barH, params.width, barH);
  } else if (params.frameStyle === 'neon') {
    ctx.save();
    ctx.strokeStyle = params.accentColor || '#00F5FF';
    ctx.lineWidth = Math.max(8, Math.round(Math.min(params.width, params.height) * 0.014));
    ctx.shadowBlur = 24;
    ctx.shadowColor = params.accentColor || '#00F5FF';
    ctx.strokeRect(
      ctx.lineWidth / 2,
      ctx.lineWidth / 2,
      params.width - ctx.lineWidth,
      params.height - ctx.lineWidth,
    );
    ctx.restore();
  }

  if (params.overlayText.trim()) {
    ctx.save();
    const fontSize = Math.round(Math.min(params.width, params.height) * 0.056);
    ctx.font = `700 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const isPolaroidBottom =
      params.frameStyle === 'polaroid' && params.textPosition === 'bottom';
    ctx.shadowBlur = isPolaroidBottom ? 0 : 18;
    ctx.shadowColor = 'rgba(0,0,0,0.8)';
    ctx.fillStyle = isPolaroidBottom ? '#0F172A' : params.textColor || '#FFFFFF';
    const yPos =
      params.textPosition === 'top'
        ? params.height * 0.14
        : params.textPosition === 'center'
          ? params.height * 0.5
          : params.frameStyle === 'polaroid'
            ? params.height * 0.93
            : params.height * 0.87;
    drawWrappedText(
      ctx,
      params.overlayText.trim().slice(0, 90),
      params.width / 2,
      yPos,
      params.width * 0.82,
      fontSize * 1.2,
    );
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

async function rasterizeSvgToRawPng(
  svgMarkup: string,
  width: number,
  height: number,
): Promise<string> {
  const blob = new Blob([svgMarkup], {type: 'image/svg+xml;charset=utf-8'});
  const blobUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG rasterization failed'));
      image.src = blobUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export const ImageStudioView: React.FC<ImageStudioViewProps> = ({
  currentUser,
  albums,
  conversations = [],
  isOnline,
  serverReachable,
  onPostPublished,
  onProfileUpdated,
  onSendToConversation,
  onRefresh,
}) => {
  const [prompt, setPrompt] = useState(
    "Portrait réaliste d'une jeune femme souriante à Paris au coucher du soleil, lumière dorée, bokeh naturel",
  );
  const [overlayText, setOverlayText] = useState('');
  const [textPosition, setTextPosition] = useState<TextPosition>('bottom');
  const [textColor, setTextColor] = useState<string>('#FFFFFF');
  const [frameStyle, setFrameStyle] = useState<FrameStyle>('none');
  const [showOriginalPreview, setShowOriginalPreview] = useState(false);

  const [style, setStyle] = useState<StudioStyle>('Photo Réaliste');
  const [lighting, setLighting] = useState<LightingPreset>('Lumière naturelle');
  const [ratio, setRatio] = useState<AspectRatio>('1:1');
  const [paletteId, setPaletteId] = useState<string>('natural');
  const [seedNonce, setSeedNonce] = useState(1);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [filters, setFilters] = useState<PhotoFilters>(DEFAULT_FILTERS);

  const [generating, setGenerating] = useState(false);
  const [baseDataUrl, setBaseDataUrl] = useState<string>('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('');
  const [engineUsed, setEngineUsed] = useState<string>(
    'Mode Portrait & Scène Réaliste',
  );
  const [statusNote, setStatusNote] = useState('');
  const [postCaption, setPostCaption] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState<number | ''>('');
  const [selectedConvId, setSelectedConvId] = useState<number | ''>(
    () => conversations[0]?.id || '',
  );
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState('');

  // Passerelle navigateur Perchance.org (avec barres de lien sélectionnables anti-blocage presse-papiers)
  const [perchanceGenerator, setPerchanceGenerator] = useState<
    'natsevknzt' | 'text-to-image' | 'photo' | 'custom'
  >('natsevknzt');
  const [customPerchanceUrl, setCustomPerchanceUrl] = useState<string>(() => {
    try {
      return (
        localStorage.getItem(PERCHANCE_CUSTOM_URL_KEY) ||
        DEFAULT_USER_PERCHANCE_URL
      );
    } catch {
      return DEFAULT_USER_PERCHANCE_URL;
    }
  });
  const [showPerchanceFrame, setShowPerchanceFrame] = useState(false);
  const [perchancePromptCopied, setPerchancePromptCopied] = useState(false);
  const [perchanceLinkCopied, setPerchanceLinkCopied] = useState(false);
  const [perchanceBarHint, setPerchanceBarHint] = useState('');
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [importingExternal, setImportingExternal] = useState(false);
  const [isDraggingImport, setIsDraggingImport] = useState(false);

  const perchanceLinkInputRef = useRef<HTMLInputElement | null>(null);
  const promptBarInputRef = useRef<HTMLInputElement | null>(null);

  const [history, setHistory] = useState<SavedStudioCreation[]>(() => {
    try {
      const raw = localStorage.getItem(STUDIO_HISTORY_KEY);
      return raw ? (JSON.parse(raw) as SavedStudioCreation[]) : [];
    } catch {
      return [];
    }
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePalette =
    PALETTES.find((p) => p.id === paletteId) || PALETTES[0];
  const isGuestOffline = currentUser.id <= 0;

  const saveToHistory = (entry: SavedStudioCreation) => {
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 6);
      try {
        localStorage.setItem(STUDIO_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignorer si quota localStorage saturé
      }
      return next;
    });
  };

  const renderFinalWithFilters = useCallback(
    async (
      sourceUrl: string,
      targetRatio: AspectRatio,
      text: string,
      accent: string,
      activeFilters: PhotoFilters,
      pos: TextPosition = textPosition,
      color: string = textColor,
      frame: FrameStyle = frameStyle,
    ) => {
      if (!sourceUrl) return '';
      const dims = RATIO_DIMENSIONS[targetRatio];
      try {
        const finalUrl = await applyPhotoFinishingToDataUrl({
          sourceUrl,
          width: dims.w,
          height: dims.h,
          overlayText: text,
          textPosition: pos,
          textColor: color,
          frameStyle: frame,
          accentColor: accent,
          filters: activeFilters,
        });
        setPreviewDataUrl(finalUrl);
        return finalUrl;
      } catch {
        setPreviewDataUrl(sourceUrl);
        return sourceUrl;
      }
    },
    [textPosition, textColor, frameStyle],
  );

  const generateInstantLocal = (note?: string, customBg?: HTMLImageElement | null) => {
    const canvas = canvasRef.current || document.createElement('canvas');
    const url = renderProceduralArtwork({
      canvas,
      prompt,
      style,
      ratio,
      palette: activePalette.colors,
      lighting,
      seedNonce,
      bgImage: customBg !== undefined ? customBg : bgImage,
    });
    if (url) {
      setBaseDataUrl(url);
      setEngineUsed(
        (customBg !== undefined ? customBg : bgImage)
          ? 'Photo réelle retouchée · Studio HD'
          : `Rendu local illimité · ${style}`,
      );
      setStatusNote(note || '');
    }
    return url;
  };

  useEffect(() => {
    generateInstantLocal();
  }, []);

  useEffect(() => {
    if (!baseDataUrl) return;
    void renderFinalWithFilters(
      baseDataUrl,
      ratio,
      overlayText,
      activePalette.colors[0],
      filters,
      textPosition,
      textColor,
      frameStyle,
    );
  }, [
    baseDataUrl,
    ratio,
    overlayText,
    activePalette.colors,
    filters,
    textPosition,
    textColor,
    frameStyle,
    renderFinalWithFilters,
  ]);

  const handleGenerate = async (forceRandomSeed = false) => {
    const nextSeed = forceRandomSeed ? seedNonce + 1 : seedNonce;
    if (forceRandomSeed) setSeedNonce(nextSeed);
    setActionSuccess('');
    setStatusNote('');

    if (bgImage || !isAiStyle(style) || !isOnline || !serverReachable) {
      const localUrl = renderProceduralArtwork({
        canvas: canvasRef.current || document.createElement('canvas'),
        prompt,
        style,
        ratio,
        palette: activePalette.colors,
        lighting,
        seedNonce: nextSeed,
        bgImage,
      });
      setBaseDataUrl(localUrl);
      const finalUrl = await renderFinalWithFilters(
        localUrl,
        ratio,
        overlayText,
        activePalette.colors[0],
        filters,
      );
      setEngineUsed(
        bgImage
          ? 'Photo réelle retouchée · Studio HD'
          : `Générateur local illimité · ${style}`,
      );
      if (isAiStyle(style) && !bgImage && (!isOnline || !serverReachable)) {
        setStatusNote(
          'Mode hors ligne / serveur indisponible : composition générée localement sans restriction.',
        );
      }
      saveToHistory({
        id: `${Date.now()}`,
        prompt,
        style,
        ratio,
        dataUrl: finalUrl || localUrl,
        engineLabel: bgImage ? 'Photo Studio' : 'Local illimité',
        createdAt: new Date().toISOString(),
      });
      return;
    }

    setGenerating(true);
    const res = await safeApiFetch<{
      available: boolean;
      svg?: string;
      width?: number;
      height?: number;
      model?: string;
      reason?: string;
    }>('/api/studio/generate-svg', {
      method: 'POST',
      requireToken: false,
      timeoutMs: 30000,
      body: JSON.stringify({
        prompt: prompt.trim() || 'Portrait réaliste lumineux Weshbien2',
        style,
        aspectRatio: ratio,
        palette: activePalette.colors,
        lighting,
        seed: nextSeed,
      }),
    });
    setGenerating(false);

    if (res.ok && res.data?.available && res.data.svg) {
      try {
        const rawPng = await rasterizeSvgToRawPng(
          res.data.svg,
          res.data.width || RATIO_DIMENSIONS[ratio].w,
          res.data.height || RATIO_DIMENSIONS[ratio].h,
        );
        setBaseDataUrl(rawPng);
        const finalUrl = await renderFinalWithFilters(
          rawPng,
          ratio,
          overlayText,
          activePalette.colors[0],
          filters,
        );
        setEngineUsed(`IA ${style} · ${lighting} (gratuit & illimité)`);
        saveToHistory({
          id: `${Date.now()}`,
          prompt,
          style,
          ratio,
          dataUrl: finalUrl || rawPng,
          engineLabel: style,
          createdAt: new Date().toISOString(),
        });
        return;
      } catch {
        // Bascule propre vers le rendu local ci-dessous
      }
    }

    const fallbackUrl = generateInstantLocal(
      res.data?.reason ||
        'Bascule automatique vers le générateur local illimité.',
    );
    if (fallbackUrl) {
      saveToHistory({
        id: `${Date.now()}`,
        prompt,
        style,
        ratio,
        dataUrl: fallbackUrl,
        engineLabel: 'Local illimité',
        createdAt: new Date().toISOString(),
      });
    }
  };

  const applyImportedDataUrl = useCallback(
    (dataUrl: string, sourceLabel: string) => {
      const img = new Image();
      img.onload = () => {
        setBgImage(img);
        const canvas = canvasRef.current || document.createElement('canvas');
        const url = renderProceduralArtwork({
          canvas,
          prompt,
          style,
          ratio,
          palette: activePalette.colors,
          lighting,
          seedNonce,
          bgImage: img,
        });
        if (url) {
          setBaseDataUrl(url);
          setEngineUsed(`${sourceLabel} · Studio HD`);
          setStatusNote(
            `${sourceLabel} prête : retouchez, envoyez en conversation ou publiez sans rien télécharger.`,
          );
          setActionSuccess('');
        }
      };
      img.src = dataUrl;
    },
    [prompt, style, ratio, activePalette.colors, lighting, seedNonce],
  );

  const loadImportedImageFile = useCallback(
    (file: File, sourceLabel = 'Photo réelle importée') => {
      const reader = new FileReader();
      reader.onload = () => {
        applyImportedDataUrl(String(reader.result), sourceLabel);
      };
      reader.readAsDataURL(file);
    },
    [applyImportedDataUrl],
  );

  const importRemoteOrDataImageUrl = useCallback(
    async (rawUrl: string, sourceLabel = 'Image Perchance importée') => {
      const cleaned = rawUrl.trim();
      if (cleaned.startsWith('data:image/')) {
        applyImportedDataUrl(cleaned, sourceLabel);
        return true;
      }
      if (!cleaned.startsWith('https://')) {
        return false;
      }
      if (isGuestOffline || !isOnline || !serverReachable) {
        setStatusNote(
          'Connectez-vous à votre compte en ligne pour importer une image distante par URL.',
        );
        return false;
      }
      setImportingExternal(true);
      const res = await safeApiFetch<{dataUrl: string}>('/api/studio/import-url', {
        method: 'POST',
        body: JSON.stringify({url: cleaned}),
      });
      setImportingExternal(false);
      if (res.ok && res.data?.dataUrl) {
        applyImportedDataUrl(res.data.dataUrl, sourceLabel);
        return true;
      }
      setStatusNote(
        res.error ||
          'Impossible de récupérer cette image distante (utilisez le glisser-déposer direct de l’image ou Ctrl+V).',
      );
      return false;
    },
    [applyImportedDataUrl, isGuestOffline, isOnline, serverReachable],
  );

  const handleClipboardQuickImport = async () => {
    setActionSuccess('');
    try {
      if (navigator.clipboard && 'read' in navigator.clipboard) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const file = new File([blob], 'perchance-import.png', {
              type: imgType,
            });
            loadImportedImageFile(file, 'Image importée en 1 clic (Perchance)');
            return;
          }
          if (item.types.includes('text/plain')) {
            const txtBlob = await item.getType('text/plain');
            const text = (await txtBlob.text()).trim();
            if (text.startsWith('https://') || text.startsWith('data:image/')) {
              const ok = await importRemoteOrDataImageUrl(
                text,
                'Image importée depuis le lien copié',
              );
              if (ok) return;
            }
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const txt = (await navigator.clipboard.readText()).trim();
        if (txt.startsWith('https://') || txt.startsWith('data:image/')) {
          const ok = await importRemoteOrDataImageUrl(
            txt,
            'Image importée depuis le lien copié',
          );
          if (ok) return;
        }
      }
      setStatusNote(
        'Aucune image détectée dans le presse-papiers. Faites clic droit « Copier l’image » ou glissez-la directement ici.',
      );
    } catch {
      setStatusNote(
        'Lecture presse-papiers bloquée par le navigateur : appuyez simplement sur Ctrl+V ou glissez l’image ici.',
      );
    }
  };

  // Prise en charge Ctrl+V global dans le Studio pour coller instantanément une image ou un lien d'image
  useEffect(() => {
    const onGlobalPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            loadImportedImageFile(file, 'Image collée depuis Perchance.org');
            return;
          }
        }
      }
      const textData = e.clipboardData?.getData('text/plain')?.trim() || '';
      if (textData.startsWith('data:image/')) {
        e.preventDefault();
        applyImportedDataUrl(textData, 'Image collée depuis Perchance.org');
      }
    };
    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  }, [loadImportedImageFile, applyImportedDataUrl]);

  const normalizedCustomPerchance =
    normalizePerchanceUrl(customPerchanceUrl) || DEFAULT_USER_PERCHANCE_URL;

  const perchanceTargetUrl =
    perchanceGenerator === 'natsevknzt'
      ? DEFAULT_USER_PERCHANCE_URL
      : perchanceGenerator === 'photo'
        ? 'https://perchance.org/ai-photo-generator'
        : perchanceGenerator === 'text-to-image'
          ? 'https://perchance.org/ai-text-to-image-generator'
          : normalizedCustomPerchance;

  const copyPromptForPerchance = async () => {
    const textToCopy = prompt.trim() || 'photorealistic portrait';
    const result = await copyWithFallback(textToCopy, promptBarInputRef.current);
    setPerchancePromptCopied(true);
    setPerchanceBarHint(
      result === 'copied'
        ? 'Prompt copié !'
        : 'Prompt sélectionné dans la barre — appuyez sur Ctrl+C.',
    );
    setTimeout(() => setPerchancePromptCopied(false), 2500);
  };

  const copyPerchanceLinkBar = async () => {
    const result = await copyWithFallback(
      perchanceTargetUrl,
      perchanceLinkInputRef.current,
    );
    setPerchanceLinkCopied(true);
    setPerchanceBarHint(
      result === 'copied'
        ? 'Lien Perchance copié !'
        : 'Lien sélectionné dans la barre — appuyez sur Ctrl+C (ou maintenez pour copier).',
    );
    setTimeout(() => setPerchanceLinkCopied(false), 2500);
  };

  const handleUrlBarImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageUrlInput.trim()) return;
    const ok = await importRemoteOrDataImageUrl(
      imageUrlInput.trim(),
      'Image importée via la barre de lien',
    );
    if (ok) {
      setImageUrlInput('');
    }
  };

  const handleImportBackground = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    loadImportedImageFile(file, 'Photo importée');
    e.target.value = '';
  };

  const handleDownloadPng = () => {
    if (!previewDataUrl) return;
    const a = document.createElement('a');
    a.href = previewDataUrl;
    a.download = `weshbien2-studio-${Date.now()}.png`;
    a.click();
  };

  const uploadCurrentImage = async (): Promise<string | null> => {
    if (!previewDataUrl || isGuestOffline || !isOnline || !serverReachable) {
      return null;
    }
    const uploadRes = await safeApiFetch<{url: string}>('/api/upload', {
      method: 'POST',
      body: JSON.stringify({dataUrl: previewDataUrl}),
    });
    if (!uploadRes.ok || !uploadRes.data?.url) {
      setStatusNote(uploadRes.error || 'Téléversement serveur impossible.');
      return null;
    }
    return uploadRes.data.url;
  };

  const handlePublishToFeed = async () => {
    if (isGuestOffline) {
      setStatusNote('Connectez-vous à votre compte pour publier sur le fil.');
      return;
    }
    setActionBusy('post');
    setActionSuccess('');
    const uploadedUrl = await uploadCurrentImage();
    if (!uploadedUrl) {
      setActionBusy(null);
      return;
    }
    const res = await safeApiFetch<{post: PostItem}>('/api/posts', {
      method: 'POST',
      body: JSON.stringify({
        content: postCaption.trim() || `Création Studio Images : ${prompt}`,
        imageUrl: uploadedUrl,
        visibility: 'public',
      }),
    });
    setActionBusy(null);
    if (res.ok) {
      setActionSuccess('Image publiée sur le fil d’actualité.');
      setPostCaption('');
      onPostPublished(res.data?.post);
    } else {
      setStatusNote(res.error || 'Publication impossible.');
    }
  };

  const handleSaveToAlbum = async () => {
    if (isGuestOffline) {
      setStatusNote('Connectez-vous pour enregistrer dans vos albums.');
      return;
    }
    setActionBusy('album');
    setActionSuccess('');
    const uploadedUrl = await uploadCurrentImage();
    if (!uploadedUrl) {
      setActionBusy(null);
      return;
    }
    const res = await safeApiFetch('/api/photos', {
      method: 'POST',
      body: JSON.stringify({
        albumId: selectedAlbumId === '' ? null : Number(selectedAlbumId),
        url: uploadedUrl,
        caption: prompt.slice(0, 280),
        mimeType: 'image/png',
        visibility: 'public',
      }),
    });
    setActionBusy(null);
    if (res.ok) {
      setActionSuccess('Image ajoutée à votre galerie photo.');
      await onRefresh();
    } else {
      setStatusNote(res.error || 'Ajout à l’album impossible.');
    }
  };

  const handleSetAsProfileImage = async (target: 'avatarUrl' | 'coverUrl') => {
    if (isGuestOffline) {
      setStatusNote('Connectez-vous pour mettre à jour votre profil.');
      return;
    }
    setActionBusy(target);
    setActionSuccess('');
    const uploadedUrl = await uploadCurrentImage();
    if (!uploadedUrl) {
      setActionBusy(null);
      return;
    }
    const res = await safeApiFetch<{profile: Profile}>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify({[target]: uploadedUrl}),
    });
    setActionBusy(null);
    if (res.ok && res.data?.profile) {
      onProfileUpdated(res.data.profile);
      setActionSuccess(
        target === 'avatarUrl'
          ? 'Photo de profil mise à jour.'
          : 'Photo de couverture mise à jour.',
      );
    } else {
      setStatusNote(res.error || 'Mise à jour du profil impossible.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
            <Wand2 className="h-5 w-5 wb-accent-text" />
            <span>Studio Images & Portraits</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Portraits réalistes ombrés, scènes IA sans quota et retouche de vos
            vraies photos avec export PNG HD.
          </p>
        </div>
        <span className="text-xs font-semibold wb-accent-text">
          100% Gratuit · Sans quota
        </span>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-4 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
        <Camera className="h-4 w-4 wb-accent-text shrink-0 mt-0.5" />
        <span>
          Le générateur local produit des portraits et scènes stylisés/ombrés
          sans limite. Pour générer des images IA photoréalistes non censurées
          via votre navigateur, utilisez la passerelle{' '}
          <strong>Perchance.org</strong> ci-dessous puis collez (Ctrl+V) ou
          déposez l’image directement dans le studio.
        </span>
      </div>

      {/* Passerelle Navigateur Perchance.org (avec natsevknzt + import direct par glisser-déposer / 1 clic sans téléchargement) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingImport(true);
        }}
        onDragLeave={() => setIsDraggingImport(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setIsDraggingImport(false);
          const file = e.dataTransfer?.files?.[0];
          if (file && file.type.startsWith('image/')) {
            loadImportedImageFile(file, 'Image glissée depuis Perchance.org');
            return;
          }
          const html = e.dataTransfer?.getData('text/html') || '';
          const uriList = e.dataTransfer?.getData('text/uri-list') || '';
          const plain = e.dataTransfer?.getData('text/plain') || '';
          const candidateUrl =
            extractImageUrlFromHtml(html) ||
            uriList.split(/\r?\n/).find((l) => l && !l.startsWith('#')) ||
            (plain.startsWith('data:image/') || plain.startsWith('https://')
              ? plain
              : '');
          if (candidateUrl) {
            await importRemoteOrDataImageUrl(
              candidateUrl,
              'Image glissée directement dans Weshbien2',
            );
          }
        }}
        className={`wb-card rounded-2xl border p-4 space-y-3 transition ${
          isDraggingImport
            ? 'border-cyan-400 bg-cyan-500/10'
            : 'bg-white dark:bg-[#0E1422] border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Globe className="h-4 w-4 wb-accent-text" />
              <span>Passerelle Perchance.org (natsevknzt &amp; Import sans téléchargement)</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Glissez directement une image générée sur Perchance dans ce cadre
              (ou cliquez sur « Coller en 1 clic ») : aucun téléchargement ni
              fichier à enregistrer.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={perchanceGenerator}
              onChange={(e) =>
                setPerchanceGenerator(
                  e.target.value as
                    | 'natsevknzt'
                    | 'text-to-image'
                    | 'photo'
                    | 'custom',
                )
              }
              className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
            >
              <option value="natsevknzt">Mon générateur · natsevknzt</option>
              <option value="text-to-image">Perchance · AI Text-to-Image</option>
              <option value="photo">Perchance · AI Photo Generator</option>
              <option value="custom">Lien Perchance personnalisé</option>
            </select>

            <button
              type="button"
              onClick={copyPromptForPerchance}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {perchancePromptCopied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5 wb-accent-text" />
              )}
              <span>
                {perchancePromptCopied ? 'Prompt copié !' : 'Copier le prompt'}
              </span>
            </button>

            <button
              type="button"
              disabled={importingExternal}
              onClick={handleClipboardQuickImport}
              className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Clipboard className="h-3.5 w-3.5" />
              <span>
                {importingExternal ? 'Import...' : 'Coller image en 1 clic'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowPerchanceFrame((v) => !v)}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {showPerchanceFrame
                ? 'Masquer le cadre Perchance'
                : 'Ouvrir dans ce cadre'}
            </button>

            <a
              href={perchanceTargetUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => void copyPromptForPerchance()}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5 wb-accent-text" />
              <span>Fenêtre externe</span>
            </a>
          </div>
        </div>

        {perchanceGenerator === 'custom' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              value={customPerchanceUrl}
              onChange={(e) => {
                const val = e.target.value;
                setCustomPerchanceUrl(val);
                const clean = normalizePerchanceUrl(val);
                if (clean) {
                  try {
                    localStorage.setItem(PERCHANCE_CUSTOM_URL_KEY, clean);
                  } catch {
                    // ignore
                  }
                }
              }}
              placeholder="https://perchance.org/natsevknzt"
              className="flex-1 min-w-[220px] min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <span className="text-[11px] text-slate-500">
              Cible nettoyée : {normalizedCustomPerchance}
            </span>
          </div>
        )}

        {/* Barres de liens visibles & sélectionnables (anti-blocage presse-papiers) */}
        <div className="grid sm:grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
              <Link2 className="h-3 w-3 wb-accent-text" />
              <span>Barre du lien Perchance (sélectionnable)</span>
            </label>
            <div className="flex items-center gap-1.5">
              <input
                ref={perchanceLinkInputRef}
                type="text"
                readOnly
                value={perchanceTargetUrl}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 font-mono text-[11px] text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void copyPerchanceLinkBar()}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {perchanceLinkCopied ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3 wb-accent-text" />
                )}
                <span>{perchanceLinkCopied ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Barre du prompt prêt à copier
            </label>
            <div className="flex items-center gap-1.5">
              <input
                ref={promptBarInputRef}
                type="text"
                readOnly
                value={prompt.trim() || 'photorealistic portrait'}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="flex-1 min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-[11px] text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void copyPromptForPerchance()}
                className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Copy className="h-3 w-3 wb-accent-text" />
                <span>Copier</span>
              </button>
            </div>
          </div>
        </div>

        <form onSubmit={handleUrlBarImport} className="flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={imageUrlInput}
            onChange={(e) => setImageUrlInput(e.target.value)}
            placeholder="Collez ici le lien direct d’une image (https://...) — fonctionne même si le presse-papiers est bloqué"
            className="flex-1 min-w-[220px] min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
          />
          <button
            type="submit"
            disabled={importingExternal || !imageUrlInput.trim()}
            className="min-h-[36px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold disabled:opacity-40"
          >
            {importingExternal ? 'Import...' : 'Importer ce lien'}
          </button>
        </form>

        {perchanceBarHint && (
          <p className="text-[11px] wb-accent-text font-medium">{perchanceBarHint}</p>
        )}

        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Clipboard className="h-4 w-4 wb-accent-text shrink-0" />
            <span>
              Déposez directement une image glissée depuis Perchance ici (aucun
              téléchargement requis), utilisez la barre de lien ci-dessus ou appuyez
              sur <strong>Ctrl+V</strong>.
            </span>
          </span>
          <label className="text-xs font-semibold wb-accent-text cursor-pointer hover:underline">
            Importer un fichier local
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImportBackground}
              className="hidden"
            />
          </label>
        </div>

        {showPerchanceFrame && (
          <div className="space-y-2">
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <iframe
                src={perchanceTargetUrl}
                title="Perchance.org Générateur IA"
                className="w-full h-[460px] border-0"
                referrerPolicy="no-referrer"
              />
            </div>
            <p className="text-[11px] text-amber-600 dark:text-amber-300">
              Limitation technique du navigateur : Perchance.org envoie les en-têtes
              de sécurité <code className="font-mono">X-Frame-Options: SAMEORIGIN</code>{' '}
              et une protection Cloudflare. Si ce cadre reste bloqué par votre navigateur,
              ouvrez « Fenêtre externe » côte à côte puis glissez simplement l’image
              générée dans le studio (sans la télécharger).
            </p>
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Panneau de création */}
        <div className="lg:col-span-5 wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Description détaillée (sujet, expression, décor, lumière)
            </label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex : Portrait réaliste d'une jeune femme souriante, lumière dorée, arrière-plan flouté..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-cyan-400"
            />
            <div className="flex flex-wrap gap-1.5">
              {PROMPT_SUGGESTIONS.slice(0, 3).map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setPrompt(sug)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 hover:border-cyan-400/50 text-left"
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Style de rendu
            </label>
            <div className="grid grid-cols-2 gap-2">
              {STYLES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStyle(st)}
                  className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-medium text-left transition ${
                    style === st
                      ? 'wb-accent-soft wb-accent-text border-cyan-400/50 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Lumière
              </label>
              <select
                value={lighting}
                onChange={(e) => setLighting(e.target.value as LightingPreset)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {LIGHTING_PRESETS.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Format
              </label>
              <select
                value={ratio}
                onChange={(e) => setRatio(e.target.value as AspectRatio)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {(Object.keys(RATIO_DIMENSIONS) as AspectRatio[]).map((r) => (
                  <option key={r} value={r}>
                    {RATIO_DIMENSIONS[r].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Palette
              </label>
              <select
                value={paletteId}
                onChange={(e) => setPaletteId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {PALETTES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Texte ou légende sur l’image (optionnel)
            </label>
            <input
              type="text"
              value={overlayText}
              onChange={(e) => setOverlayText(e.target.value)}
              placeholder="Titre, pseudo, lieu..."
              className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 text-[11px]">
                {(
                  [
                    {id: 'top', label: 'Haut'},
                    {id: 'center', label: 'Centre'},
                    {id: 'bottom', label: 'Bas'},
                  ] as const
                ).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => setTextPosition(pos.id)}
                    className={`px-2 py-1 rounded-lg border ${
                      textPosition === pos.id
                        ? 'wb-accent-soft wb-accent-text wb-accent-border font-semibold'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {pos.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                {TEXT_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setTextColor(swatch)}
                    aria-label={`Couleur ${swatch}`}
                    className={`h-5 w-5 rounded-full border-2 ${
                      textColor === swatch
                        ? 'border-cyan-400 scale-110'
                        : 'border-slate-400/50'
                    }`}
                    style={{backgroundColor: swatch}}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
              <Frame className="h-3.5 w-3.5 wb-accent-text" />
              <span>Cadre photo</span>
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  {id: 'none', label: 'Aucun'},
                  {id: 'polaroid', label: 'Polaroid'},
                  {id: 'neon', label: 'Néon'},
                  {id: 'cinema', label: 'Cinéma'},
                ] as const
              ).map((fr) => (
                <button
                  key={fr.id}
                  type="button"
                  onClick={() => setFrameStyle(fr.id)}
                  className={`min-h-[34px] rounded-xl border text-[11px] font-medium ${
                    frameStyle === fr.id
                      ? 'wb-accent-soft wb-accent-text wb-accent-border font-semibold'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {fr.label}
                </button>
              ))}
            </div>
          </div>

          {/* Retouche photo temps réel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 wb-accent-text" />
                Retouche photo en direct
              </span>
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_FILTERS)}
                className="text-[11px] wb-accent-text hover:underline"
              >
                Réinitialiser
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              <label className="space-y-1">
                <span>Luminosité ({filters.brightness}%)</span>
                <input
                  type="range"
                  min={70}
                  max={135}
                  value={filters.brightness}
                  onChange={(e) =>
                    setFilters((f) => ({...f, brightness: Number(e.target.value)}))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="space-y-1">
                <span>Contraste ({filters.contrast}%)</span>
                <input
                  type="range"
                  min={75}
                  max={140}
                  value={filters.contrast}
                  onChange={(e) =>
                    setFilters((f) => ({...f, contrast: Number(e.target.value)}))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="space-y-1">
                <span>Couleurs ({filters.saturation}%)</span>
                <input
                  type="range"
                  min={40}
                  max={150}
                  value={filters.saturation}
                  onChange={(e) =>
                    setFilters((f) => ({...f, saturation: Number(e.target.value)}))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
              <label className="space-y-1">
                <span>Vignette ciné ({filters.vignette}%)</span>
                <input
                  type="range"
                  min={0}
                  max={70}
                  value={filters.vignette}
                  onChange={(e) =>
                    setFilters((f) => ({...f, vignette: Number(e.target.value)}))
                  }
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60">
              <ImagePlus className="h-4 w-4 wb-accent-text" />
              <span>{bgImage ? 'Changer ma photo' : 'Importer une vraie photo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleImportBackground}
                className="hidden"
              />
            </label>
            {bgImage && (
              <button
                type="button"
                onClick={() => {
                  setBgImage(null);
                  generateInstantLocal('', null);
                }}
                className="text-xs text-rose-500 hover:underline inline-flex items-center gap-1"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Retirer</span>
              </button>
            )}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={generating}
              onClick={() => handleGenerate(false)}
              className="flex-1 min-h-[44px] px-4 rounded-xl wb-accent-bg text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {generating ? 'Création en cours...' : 'Créer l’image'}
              </span>
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => handleGenerate(true)}
              title="Générer une autre variante"
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-semibold"
            >
              <RefreshCw
                className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`}
              />
              <span>Variante</span>
            </button>
          </div>
        </div>

        {/* Aperçu & Actions directes */}
        <div className="lg:col-span-7 space-y-4">
          <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>{engineUsed}</span>
              <div className="flex items-center gap-2">
                {baseDataUrl && previewDataUrl && (
                  <button
                    type="button"
                    onClick={() => setShowOriginalPreview((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                      showOriginalPreview
                        ? 'wb-accent-soft wb-accent-text wb-accent-border'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Columns2 className="h-3 w-3" />
                    <span>
                      {showOriginalPreview ? 'Original affiché' : 'Voir l’original'}
                    </span>
                  </button>
                )}
                <span>{RATIO_DIMENSIONS[ratio].label}</span>
              </div>
            </div>

            <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center min-h-[300px] max-h-[520px]">
              {previewDataUrl ? (
                <img
                  src={
                    showOriginalPreview && baseDataUrl
                      ? baseDataUrl
                      : previewDataUrl
                  }
                  alt={prompt}
                  className="max-h-[500px] w-auto object-contain"
                />
              ) : (
                <span className="text-xs text-slate-500">
                  Aperçu en préparation...
                </span>
              )}
              <canvas ref={canvasRef} className="hidden" />
            </div>

            {statusNote && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-600 dark:text-amber-300">
                {statusNote}
              </div>
            )}

            {actionSuccess && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-500 inline-flex items-center gap-2 w-full">
                <Check className="h-4 w-4 shrink-0" />
                <span>{actionSuccess}</span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="min-h-[40px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="h-4 w-4" />
                <span>Télécharger PNG</span>
              </button>

              <button
                type="button"
                disabled={Boolean(actionBusy)}
                onClick={() => handleSetAsProfileImage('avatarUrl')}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <UserCircle2 className="h-4 w-4 wb-accent-text" />
                <span>
                  {actionBusy === 'avatarUrl'
                    ? 'Application...'
                    : 'Définir en avatar'}
                </span>
              </button>

              <button
                type="button"
                disabled={Boolean(actionBusy)}
                onClick={() => handleSetAsProfileImage('coverUrl')}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Images className="h-4 w-4 wb-accent-text" />
                <span>
                  {actionBusy === 'coverUrl'
                    ? 'Application...'
                    : 'Définir en couverture'}
                </span>
              </button>
            </div>

            {/* Publication rapide sur le fil, dans un album ou en message privé */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <input
                  type="text"
                  value={postCaption}
                  onChange={(e) => setPostCaption(e.target.value)}
                  placeholder="Légende pour le fil d'actualité..."
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  disabled={Boolean(actionBusy)}
                  onClick={handlePublishToFeed}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-cyan-500/40 wb-accent-soft wb-accent-text text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {actionBusy === 'post'
                      ? 'Publication...'
                      : 'Publier sur le fil'}
                  </span>
                </button>
              </div>

              <div className="space-y-2">
                <select
                  value={selectedAlbumId}
                  onChange={(e) =>
                    setSelectedAlbumId(
                      e.target.value === '' ? '' : Number(e.target.value),
                    )
                  }
                  className="w-full min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="">Galerie générale</option>
                  {albums
                    .filter((a) => a.ownerId === currentUser.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        Album : {a.title}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={Boolean(actionBusy)}
                  onClick={handleSaveToAlbum}
                  className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Images className="h-3.5 w-3.5" />
                  <span>
                    {actionBusy === 'album'
                      ? 'Enregistrement...'
                      : 'Ajouter à un album'}
                  </span>
                </button>
              </div>
            </div>

            {onSendToConversation && conversations.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                <select
                  value={selectedConvId || conversations[0]?.id || ''}
                  onChange={(e) => setSelectedConvId(Number(e.target.value))}
                  className="flex-1 min-w-[180px] min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  {conversations.map((conv) => {
                    const peer = conv.members.find(
                      (m) => m.profileId !== currentUser.id,
                    )?.profile;
                    return (
                      <option key={conv.id} value={conv.id}>
                        Conversation avec {peer?.displayName || conv.title || `#${conv.id}`}
                      </option>
                    );
                  })}
                </select>
                <button
                  type="button"
                  disabled={!previewDataUrl || isGuestOffline}
                  onClick={() => {
                    const targetId =
                      Number(selectedConvId) || conversations[0]?.id;
                    if (!targetId || !previewDataUrl) return;
                    onSendToConversation(
                      targetId,
                      previewDataUrl,
                      postCaption.trim() || undefined,
                    );
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl wb-accent-bg text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>Envoyer dans la conversation</span>
                </button>
              </div>
            )}
          </div>

          {/* Historique récent */}
          {history.length > 0 && (
            <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                <span>Créations récentes ({history.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setHistory([]);
                    localStorage.removeItem(STUDIO_HISTORY_KEY);
                  }}
                  className="text-slate-400 hover:text-rose-500"
                >
                  Vider
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setBaseDataUrl(item.dataUrl);
                      setPreviewDataUrl(item.dataUrl);
                      setPrompt(item.prompt);
                      setStyle(item.style);
                      setRatio(item.ratio);
                      setEngineUsed(item.engineLabel);
                    }}
                    className="group relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 hover:border-cyan-400 transition"
                    title={item.prompt}
                  >
                    <img
                      src={item.dataUrl}
                      alt={item.prompt}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
