import {GoogleGenAI, Type} from '@google/genai';
import fs from 'fs';
import path from 'path';

export interface LiaAnalysisOutput {
  analysisStatus: 'available' | 'unavailable';
  visualDescription: string;
  visibleElements: string[];
  elementsToVerify: string[];
  confidenceNote: string;
  recommendedAction: string;
}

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

function readLocalImageBase64(imageUrl: string): {
  mimeType: string;
  data: string;
} | null {
  if (!imageUrl) return null;

  if (imageUrl.startsWith('data:image/')) {
    const match = imageUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (match) {
      return {mimeType: match[1], data: match[2]};
    }
    return null;
  }

  let resolved: string | null = null;
  if (imageUrl.startsWith('/uploads/')) {
    const uploadsDir = path.resolve(process.cwd(), 'uploads');
    const candidate = path.resolve(uploadsDir, imageUrl.slice('/uploads/'.length));
    if (candidate.startsWith(uploadsDir + path.sep) && fs.existsSync(candidate)) {
      resolved = candidate;
    }
  } else if (imageUrl.startsWith('/src/assets/images/')) {
    const assetsDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    const candidate = path.resolve(
      assetsDir,
      imageUrl.slice('/src/assets/images/'.length),
    );
    if (candidate.startsWith(assetsDir + path.sep) && fs.existsSync(candidate)) {
      resolved = candidate;
    }
  }

  if (!resolved) return null;

  const ext = path.extname(resolved).toLowerCase();
  const mimeType =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';

  const buffer = fs.readFileSync(resolved);
  return {mimeType, data: buffer.toString('base64')};
}

export async function analyzeWithLia(params: {
  targetType: string;
  reason: string;
  details: string;
  textContent?: string;
  imageUrl?: string;
}): Promise<LiaAnalysisOutput> {
  if (!ai) {
    return {
      analysisStatus: 'unavailable',
      visualDescription:
        "Analyse automatique indisponible : le service d'analyse Lia n'est pas configuré sur cet environnement.",
      visibleElements: [],
      elementsToVerify: [
        'Contenu signalé à examiner manuellement par un modérateur humain.',
      ],
      confidenceNote:
        "Indisponible — aucune interprétation n'a été générée afin d'éviter toute information fabriquée.",
      recommendedAction: 'Examen manuel requis par un modérateur humain',
    };
  }

  const imageData = params.imageUrl
    ? readLocalImageBase64(params.imageUrl)
    : null;

  if (params.targetType === 'photo' && !imageData) {
    return {
      analysisStatus: 'unavailable',
      visualDescription:
        "Description visuelle indisponible : le fichier image associé est inaccessible ou dans un format non lisible localement.",
      visibleElements: [],
      elementsToVerify: [
        "Vérifier l'accessibilité de la photo originale avant toute décision.",
      ],
      confidenceNote:
        "Aucune description visuelle n'a été inventée car l'image n'a pas pu être lue.",
      recommendedAction: 'Vérification humaine obligatoire',
    };
  }

  const systemInstruction = `Tu es Lia, l'assistante de modération francophone de Weshbien2.
Règles strictes :
1. Ne jamais inventer ou supposer un détail qui n'est pas directement visible dans l'image ou écrit dans le texte fourni.
2. Si une information ou une zone visuelle est ambiguë ou floue, le signaler explicitement dans "elementsToVerify" et "confidenceNote".
3. Ne jamais présenter une hypothèse comme une certitude.
4. Rappeler que toute décision importante (suppression, avertissement, suspension) doit être validée par un modérateur humain.
5. Répondre exclusivement en français clair et factuel.`;

  const promptText = `Analyse ce signalement pour la file de modération Weshbien2 :
- Type de contenu : ${params.targetType}
- Motif du signalement : ${params.reason}
- Précisions du membre : ${params.details || 'Aucune'}
- Contenu textuel associé : ${params.textContent || 'Aucun texte associé'}
- Image jointe : ${imageData ? 'Oui, fournie ci-joint.' : 'Aucune image fournie.'}

Fournis une description factuelle de ce qui est réellement visible/écrit, la liste des éléments factuels observables, les points nécessitant une vérification humaine, une note de prudence/incertitude et une recommandation pour le modérateur humain.`;

  try {
    const parts: Array<{text: string} | {inlineData: {mimeType: string; data: string}}> = [];
    if (imageData) {
      parts.push({inlineData: imageData});
    }
    parts.push({text: promptText});

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {parts},
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visualDescription: {
              type: Type.STRING,
              description:
                "Description factuelle de l'image ou du contenu textuel réellement observable.",
            },
            visibleElements: {
              type: Type.ARRAY,
              items: {type: Type.STRING},
              description: 'Éléments concrets et observables sans extrapolation.',
            },
            elementsToVerify: {
              type: Type.ARRAY,
              items: {type: Type.STRING},
              description:
                'Points ambigus ou contextuels nécessitant une vérification par un modérateur humain.',
            },
            confidenceNote: {
              type: Type.STRING,
              description:
                "Niveau de certitude et limites de l'analyse automatique.",
            },
            recommendedAction: {
              type: Type.STRING,
              description:
                'Proposition prudente pour le modérateur humain (jamais exécutée automatiquement).',
            },
          },
          required: [
            'visualDescription',
            'visibleElements',
            'elementsToVerify',
            'confidenceNote',
            'recommendedAction',
          ],
        },
      },
    });

    const raw = (response.text ?? '').trim();
    if (!raw) {
      throw new Error('Réponse vide de Lia.');
    }
    const parsed = JSON.parse(raw) as Partial<LiaAnalysisOutput>;
    return {
      analysisStatus: 'available',
      visualDescription:
        parsed.visualDescription || 'Description indisponible.',
      visibleElements: Array.isArray(parsed.visibleElements)
        ? parsed.visibleElements
        : [],
      elementsToVerify: Array.isArray(parsed.elementsToVerify)
        ? parsed.elementsToVerify
        : ['Validation finale par un modérateur humain requise.'],
      confidenceNote:
        parsed.confidenceNote ||
        'Analyse assistée par Lia — à valider par un modérateur humain.',
      recommendedAction:
        parsed.recommendedAction || 'Vérification humaine requise',
    };
  } catch (error) {
    console.error('Erreur analyse Lia:', error);
    return {
      analysisStatus: 'unavailable',
      visualDescription:
        "Description indisponible suite à une erreur technique lors de l'analyse.",
      visibleElements: [],
      elementsToVerify: [
        'Examiner manuellement le contenu signalé (analyse automatique indisponible).',
      ],
      confidenceNote:
        "Analyse indisponible — aucun résultat n'a été fabriqué.",
      recommendedAction: 'Examen manuel requis',
    };
  }
}
