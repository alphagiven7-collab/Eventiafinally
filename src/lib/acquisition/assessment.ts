import { calculateAcquisitionEstimate } from './pricing';
import { activeAcquisitionAnswers, quantityInputFromAnswers, type AcquisitionAnswers } from './schema';

export interface AcquisitionAssessment {
  context: string[];
  priority: string;
  details: Array<{ label: string; value: string }>;
}

const toClarify = 'À préciser';

const sendTimingLabels = {
  this_week: 'Dans la semaine',
  two_to_four_weeks: 'Dans 2 à 4 semaines',
  one_to_three_months: 'Dans 1 à 3 mois',
  later: 'Plus tard',
  undecided: 'Pas encore décidé',
} satisfies Record<NonNullable<AcquisitionAnswers['invitationSendTiming']>, string>;

const listPreparationLabels = {
  not_started: 'Pas encore commencée',
  few_names: 'Quelques noms notés',
  almost_complete: 'Presque complète',
  complete_with_phones: 'Complète avec les numéros',
} satisfies Record<NonNullable<AcquisitionAnswers['guestListPreparation']>, string>;

const listDeadlineLabels = {
  this_week: 'Cette semaine',
  this_month: 'Ce mois-ci',
  two_to_three_months: 'Dans 2 à 3 mois',
  no_date: 'Pas de date précise',
} satisfies Record<NonNullable<AcquisitionAnswers['listFinalizationTiming']>, string>;

const tableOrganizationLabels = {
  yes: 'Oui, au même endroit',
  later: 'Peut-être plus tard',
  no: 'Non',
} satisfies Record<NonNullable<AcquisitionAnswers['guestTableOrganization']>, string>;
const assessmentFields: (keyof AcquisitionAnswers)[] = [
  'invitationSendTiming', 'quantity', 'guestListPreparation', 'listFinalizationTiming', 'guestTableOrganization',
];

function quantityLabel(answers: AcquisitionAnswers): string | undefined {
  if (answers.skippedSteps?.includes('quantity')) return undefined;
  if (answers.quantityBand) {
    const labels: Record<NonNullable<AcquisitionAnswers['quantityBand']>, string> = {
      under_50: 'Moins de 50',
      '50_100': '50 à 100',
      '100_150': '100 à 150',
      '150_200': '150 à 200',
      '200_250': '200 à 250',
      '250_300': '250 à 300',
      over_300: 'Plus de 300',
    };
    return `${labels[answers.quantityBand]} invitations`;
  }
  const estimate = calculateAcquisitionEstimate(quantityInputFromAnswers(answers));
  if (estimate?.quantityMin == null || estimate.quantityMax == null) return undefined;
  if (estimate.quantityMin !== estimate.quantityMax) {
    return `${estimate.quantityMin} à ${estimate.quantityMax} invitations`;
  }
  return `${estimate.quantityMin} invitation${estimate.quantityMin === 1 ? '' : 's'}`;
}

function recommendedNextStep(answers: AcquisitionAnswers): string {
  const sendTiming = answers.invitationSendTiming;
  const listStatus = answers.guestListPreparation;
  const targetDate = answers.listFinalizationTiming;

  if (sendTiming === 'this_week' || sendTiming === 'two_to_four_weeks') {
    return 'Vous voulez envoyer bientôt. Commandez votre invitation maintenant pour lancer sa création, puis envoyez-la dès que votre liste est prête.';
  }

  if (listStatus === 'complete_with_phones') {
    return 'Votre liste est prête. Vous pouvez commander l’invitation et commencer les envois en laissant à vos invités le temps de s’organiser.';
  }

  if (targetDate === 'this_week' || listStatus === 'not_started' || listStatus === 'few_names' || listStatus === 'almost_complete') {
    return 'Rassemblez les noms et les numéros pour compléter votre liste. Vous pouvez commander l’invitation dès maintenant et la préparer pendant ce temps.';
  }

  if (!listStatus) {
    return 'Choisissez quand terminer votre liste. Vous pouvez déjà commander l’invitation pour commencer sa création.';
  }

  return 'Vous pouvez commander l’invitation dès maintenant et choisir avec notre équipe quand commencer les envois.';
}

export function getAcquisitionAssessment(answers: AcquisitionAnswers): AcquisitionAssessment {
  const active = activeAcquisitionAnswers(answers, 'quick');
  for (const field of assessmentFields) {
    if (active.skippedSteps?.includes(field)) delete active[field];
  }

  const sendTiming = active.invitationSendTiming && sendTimingLabels[active.invitationSendTiming];
  const quantity = quantityLabel(active);
  const details = [
    { label: 'Délai souhaité pour envoyer', value: sendTiming ?? toClarify },
    { label: 'Nombre d’invitations', value: quantity ?? toClarify },
    {
      label: 'État de la liste d’invités',
      value: active.guestListPreparation ? listPreparationLabels[active.guestListPreparation] : toClarify,
    },
    {
      label: 'Délai pour finaliser la liste',
      value: active.listFinalizationTiming ? listDeadlineLabels[active.listFinalizationTiming] : toClarify,
    },
    {
      label: 'Liste et tables au même endroit',
      value: active.guestTableOrganization ? tableOrganizationLabels[active.guestTableOrganization] : toClarify,
    },
  ];

  const tableAdvice = active.guestTableOrganization === 'yes'
    ? ' Regrouper les invités et les tables au même endroit aidera à garder votre organisation à jour.'
    : active.guestTableOrganization === 'later'
      ? ' Vous pourrez commencer par la liste et ajouter les tables plus tard.'
      : '';

  return {
    context: [sendTiming, quantity].filter((value): value is string => Boolean(value)),
    priority: `${recommendedNextStep(active)}${tableAdvice}`,
    details,
  };
}
