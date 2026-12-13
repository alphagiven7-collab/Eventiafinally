import { getPlanningPreview } from './planning';
import { calculateAcquisitionEstimate } from './pricing';
import { activeAcquisitionAnswers, quantityInputFromAnswers, type AcquisitionAnswers } from './schema';

export type AcquisitionDirection = 'invitation' | 'planning' | 'neutral';

export interface AcquisitionAssessment {
  direction: AcquisitionDirection;
  context: string[];
  ready: string[];
  open: string[];
  priority: string;
  details: Array<{ label: string; value: string }>;
}

type PreparationField = 'budgetStatus' | 'venueStatus' | 'providerStatus' | 'guestListStatus' | 'seatingStatus';
type PreparationValue = { state: 'ready' | 'open' | 'optional'; detail: string; summary?: string };

const toClarify = 'À préciser';

const timingLabels = {
  under_month: 'Moins d’un mois',
  one_to_three_months: '1 à 3 mois',
  three_to_six_months: '3 à 6 mois',
  over_six_months: 'Plus de 6 mois',
} satisfies Record<NonNullable<AcquisitionAnswers['eventTiming']>, string>;

const quantityBandLabels = {
  under_50: 'Moins de 50',
  '50_100': '50 à 100',
  '100_150': '100 à 150',
  '150_200': '150 à 200',
  '200_250': '200 à 250',
  '250_300': '250 à 300',
  over_300: 'Plus de 300',
} satisfies Record<NonNullable<AcquisitionAnswers['quantityBand']>, string>;

const organizerLabels = { self: 'Vous', family: 'Votre famille', planner: 'Un wedding planner' };
const invitationLabels = { paper: 'Papier', whatsapp: 'WhatsApp', not_yet: 'Pas encore envoyées', undecided: 'À décider' };
const rsvpLabels = { notebook: 'Liste ou carnet', calls: 'Appels', whatsapp: 'WhatsApp', no_follow_up: 'Pas de suivi prévu', undecided: 'À décider' };
const concernLabels = { guest_list: 'Liste d’invités', confirmations: 'Confirmations', seating: 'Plan de table', budget: 'Budget' };

const topics: ReadonlyArray<{
  field: PreparationField;
  label: string;
  values: Readonly<Record<string, PreparationValue>>;
}> = [
  {
    field: 'budgetStatus', label: 'Budget', values: {
      defined: { state: 'ready', detail: 'Montant fixé', summary: 'Budget fixé' },
      in_progress: { state: 'open', detail: 'Montant approximatif', summary: 'Budget à confirmer' },
      not_defined: { state: 'open', detail: 'Montant à définir', summary: 'Budget à définir' },
    },
  },
  {
    field: 'venueStatus', label: 'Lieu', values: {
      reserved: { state: 'ready', detail: 'Lieu réservé', summary: 'Lieu réservé' },
      searching: { state: 'open', detail: 'Recherche en cours', summary: 'Lieu en recherche' },
      shortlisted: { state: 'open', detail: 'Lieu repéré, pas encore réservé', summary: 'Lieu à réserver' },
      not_selected: { state: 'open', detail: 'Lieu à trouver', summary: 'Lieu à trouver' },
    },
  },
  {
    field: 'providerStatus', label: 'Prestataires', values: {
      all_reserved: { state: 'ready', detail: 'Tous réservés', summary: 'Prestataires réservés' },
      some_reserved: { state: 'open', detail: 'Certains réservés', summary: 'Prestataires à compléter' },
      not_reserved: { state: 'open', detail: 'Aucun réservé', summary: 'Prestataires à réserver' },
      not_needed: { state: 'optional', detail: 'Aucun prestataire prévu' },
    },
  },
  {
    field: 'guestListStatus', label: 'Liste d’invités', values: {
      ready: { state: 'ready', detail: 'Liste validée', summary: 'Liste d’invités validée' },
      in_progress: { state: 'open', detail: 'Première liste à compléter', summary: 'Liste d’invités à compléter' },
      not_started: { state: 'open', detail: 'À commencer', summary: 'Liste d’invités à commencer' },
    },
  },
  {
    field: 'seatingStatus', label: 'Plan de table', values: {
      assigned: { state: 'ready', detail: 'Répartition terminée', summary: 'Plan de table prêt' },
      in_progress: { state: 'open', detail: 'Répartition commencée', summary: 'Plan de table à compléter' },
      not_started: { state: 'open', detail: 'À commencer', summary: 'Plan de table à préparer' },
      not_needed: { state: 'optional', detail: 'Pas de plan de table prévu' },
    },
  },
];

const assessmentFields = [
  'eventTiming', 'quantityBand', 'organizer', 'invitationMethod', 'rsvpMethod', 'outOfTownGuests', 'biggestConcern',
  'budgetStatus', 'venueStatus', 'providerStatus', 'guestListStatus', 'seatingStatus', 'startTiming',
] as const;

function quantityLabel(answers: AcquisitionAnswers): string | undefined {
  if (answers.skippedSteps?.some((step) => step === 'quantity' || step === 'quantityBand')) return undefined;
  if (answers.quantityBand) return `${quantityBandLabels[answers.quantityBand]} invitations`;
  const estimate = calculateAcquisitionEstimate(quantityInputFromAnswers(answers));
  if (estimate?.quantityMin == null || estimate.quantityMax == null) return undefined;
  if (estimate.quantityMin !== estimate.quantityMax) return `${estimate.quantityMin} à ${estimate.quantityMax} invitations`;
  return `${estimate.quantityMin} invitation${estimate.quantityMin === 1 ? '' : 's'}`;
}

function invitationLogistics(answers: AcquisitionAnswers): string | undefined {
  const decideFollowUp = answers.rsvpMethod === 'undecided' || answers.rsvpMethod === 'no_follow_up';
  if (answers.outOfTownGuests && answers.venueStatus === 'reserved') {
    const support = answers.invitationMethod === 'whatsapp' ? 'au message WhatsApp' : 'à l’invitation';
    return decideFollowUp
      ? `Pour les invités qui viennent de loin, ajoutez l’adresse ${support} et indiquez comment répondre.`
      : `Ajoutez l’adresse ${support} pour les invités qui viennent de loin.`;
  }
  if (decideFollowUp) return 'Choisissez comment recueillir les confirmations avant d’envoyer les invitations.';
  if (answers.biggestConcern === 'confirmations' && answers.rsvpMethod) {
    return 'Prévoyez une liste commune avec une ligne par invitation pour retrouver les réponses.';
  }
  return undefined;
}

function choosePriority(answers: AcquisitionAnswers, direction: AcquisitionDirection): string {
  const previewAnswers = answers.venueStatus === 'shortlisted' ? { ...answers, venueStatus: 'searching' as const } : answers;
  const suggestions = getPlanningPreview(previewAnswers).priorities;
  const preparation = suggestions.find(({ id }) => id !== 'invitations' && id !== 'confirmations' && id !== 'travel_information');
  const preparationAction = preparation?.id === 'venue' && answers.venueStatus === 'shortlisted'
    ? 'Vérifiez la disponibilité du lieu repéré avant de confirmer la réservation.'
    : preparation?.nextAction;
  if (direction === 'planning' && preparationAction) return preparationAction;

  if (direction === 'invitation') {
    const logistics = invitationLogistics(answers);
    if (answers.guestListStatus === 'in_progress' || answers.guestListStatus === 'not_started') {
      const action = answers.guestListStatus === 'in_progress' ? 'Complétez' : 'Commencez';
      const withHelp = answers.organizer === 'family' ? ' en famille' : answers.organizer === 'planner' ? ' avec votre wedding planner' : '';
      return [`${action} la liste d’invités${withHelp}.`, logistics].filter(Boolean).join(' ');
    }
    if (answers.venueStatus === 'searching' || answers.venueStatus === 'shortlisted' || answers.venueStatus === 'not_selected') {
      return 'Confirmez le lieu avant d’indiquer l’adresse dans vos invitations.';
    }
    if (logistics) return logistics;
    if (answers.invitationMethod === 'undecided') return 'Choisissez le moyen le plus simple de faire parvenir les invitations à vos proches.';
    return preparationAction ?? 'Rassemblez les informations confirmées pour préparer votre invitation.';
  }

  return preparationAction ?? invitationLogistics(answers) ?? 'Précisez la période du mariage pour savoir quand préparer vos invitations.';
}

export function getAcquisitionAssessment(answers: AcquisitionAnswers): AcquisitionAssessment {
  const active = activeAcquisitionAnswers(answers, 'quick');
  for (const field of assessmentFields) {
    if (active.skippedSteps?.includes(field)) delete active[field];
  }

  const timing = active.eventTiming && timingLabels[active.eventTiming];
  const quantity = quantityLabel(active);
  const context = [timing && `Mariage · ${timing}`, quantity].filter((value): value is string => Boolean(value));
  const ready: string[] = [];
  const open: string[] = [];
  const details = [
    { label: 'Délai avant le mariage', value: timing ?? toClarify },
    { label: 'Nombre d’invitations', value: quantity ?? toClarify },
    { label: 'Organisation', value: active.organizer ? organizerLabels[active.organizer] : toClarify },
    { label: 'Envoi prévu', value: active.invitationMethod ? invitationLabels[active.invitationMethod] : toClarify },
    { label: 'Suivi des réponses', value: active.rsvpMethod ? rsvpLabels[active.rsvpMethod] : toClarify },
    { label: 'Invités venant de loin', value: active.outOfTownGuests === undefined ? toClarify : active.outOfTownGuests ? 'Oui' : 'Non' },
    { label: 'Aide souhaitée', value: active.biggestConcern ? concernLabels[active.biggestConcern] : toClarify },
  ];

  for (const topic of topics) {
    const answer = active[topic.field];
    const choice = answer ? topic.values[answer] : undefined;
    details.push({ label: topic.label, value: choice?.detail ?? toClarify });
    if (choice?.state === 'ready' && choice.summary) ready.push(choice.summary);
    if (choice?.state === 'open' && choice.summary) open.push(choice.summary);
  }

  const wantsInvitationSoon = active.startTiming === 'now' || active.startTiming === 'soon';
  const hasTime = active.eventTiming === 'three_to_six_months' || active.eventTiming === 'over_six_months';
  let direction: AcquisitionDirection = 'invitation';
  if (!wantsInvitationSoon) {
    if (!active.eventTiming) direction = 'neutral';
    else if (hasTime && open.length >= 2) direction = 'planning';
  }

  return { direction, context, ready, open, priority: choosePriority(active, direction), details };
}
