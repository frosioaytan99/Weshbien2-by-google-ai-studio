export interface IcebreakerTemplate {
  id: string;
  category: string;
  title: string;
  prompt: string;
}

export const ICEBREAKER_LIBRARY: IcebreakerTemplate[] = [
  {
    id: 'ib-1',
    category: 'Brise-glace',
    title: 'Votre meilleur souvenir de soirée entre amis cette année ?',
    prompt: 'Racontez un moment spontané, un lieu ou une anecdote qui vous a marqué.',
  },
  {
    id: 'ib-2',
    category: 'Culture',
    title: 'Quel album ou artiste écoutez-vous en boucle ces jours-ci ?',
    prompt: 'Partagez un titre à découvrir absolument ce soir.',
  },
  {
    id: 'ib-3',
    category: 'Créativité',
    title: 'Si vous deviez lancer un projet créatif demain, ce serait quoi ?',
    prompt: 'Photo, musique, appli, cuisine, court-métrage… tout est permis.',
  },
  {
    id: 'ib-4',
    category: 'Voyages',
    title: 'Une ville ou un coin de France qui mérite vraiment le détour ?',
    prompt: 'Donnez votre adresse secrète, votre café préféré ou une balade à faire.',
  },
  {
    id: 'ib-5',
    category: 'Quotidien',
    title: 'Plutôt café du matin calme ou sortie nocturne improvisée ?',
    prompt: 'Expliquez votre rythme idéal pour le week-end.',
  },
  {
    id: 'ib-6',
    category: 'Culture',
    title: 'Un film ou une série que vous recommandez sans hésiter ?',
    prompt: 'Sans spoiler, dites pourquoi il faut le voir.',
  },
  {
    id: 'ib-7',
    category: 'Brise-glace',
    title: 'Quelle compétence aimeriez-vous maîtriser en 6 mois ?',
    prompt: 'Une langue, un instrument, la photo argentique, le montage vidéo…',
  },
  {
    id: 'ib-8',
    category: 'Quotidien',
    title: 'Votre plat réconfortant favori quand il pleut dehors ?',
    prompt: 'Fait maison ou adresse incontournable près de chez vous.',
  },
];
