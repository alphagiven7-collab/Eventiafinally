import type { AcquisitionAnswers } from './schema';

export type PlanningPriorityId = 'budget' | 'venue' | 'providers' | 'guest_list' | 'invitations' | 'confirmations' | 'seating' | 'travel_information';
export type PlanningPriorityStatus = 'to_prepare' | 'in_progress' | 'practical';

export interface PlanningPriority {
  id: PlanningPriorityId;
  title: string;
  why: string;
  nextAction: string;
  tasks: string[];
  /** Practical advice is contextual; it does not imply that something is missing. */
  status: PlanningPriorityStatus;
}

export interface PlanningPreview {
  priorities: PlanningPriority[];
  /** Counts cover only the five preparation questions, never the whole event. */
  readinessCounts: { ready: number; inProgress: number; toPrepare: number; unknown: number };
}

type ReadinessState = keyof PlanningPreview['readinessCounts'];
type ReadinessField = 'budgetStatus' | 'venueStatus' | 'providerStatus' | 'guestListStatus' | 'seatingStatus';
type PriorityCopy = Omit<PlanningPriority, 'id' | 'status'>;

type PreparationTopic = {
  id: PlanningPriorityId;
  field: ReadinessField;
  skippedGroup: 'preparations' | 'guestPreparation';
  readyAnswer: string;
  inProgressAnswer: string;
  toPrepareAnswer: string;
  toPrepare: PriorityCopy;
  inProgress: PriorityCopy;
};

const preparationTopics: PreparationTopic[] = [
  {
    id: 'budget', field: 'budgetStatus', skippedGroup: 'preparations',
    readyAnswer: 'defined', inProgressAnswer: 'in_progress', toPrepareAnswer: 'not_defined',
    toPrepare: {
      title: 'Définir votre budget prévisionnel',
      why: 'Vous avez indiqué que le budget n’est pas encore défini. Une enveloppe de départ aide à comparer les choix possibles.',
      nextAction: 'Notez l’enveloppe que vous souhaitez consacrer à l’événement.',
      tasks: ['Lister les principaux postes de dépense.', 'Prévoir une enveloppe pour chaque poste.', 'Garder une marge pour les montants encore inconnus.'],
    },
    inProgress: {
      title: 'Finaliser votre budget prévisionnel',
      why: 'Votre budget est en cours. Préciser les montants encore incertains vous aidera à décider de la suite.',
      nextAction: 'Repérez les postes dont le montant reste à confirmer.',
      tasks: ['Rassembler les devis déjà reçus.', 'Actualiser les montants prévus pour chaque poste.', 'Distinguer les dépenses confirmées de celles encore à estimer.'],
    },
  },
  {
    id: 'venue', field: 'venueStatus', skippedGroup: 'preparations',
    readyAnswer: 'reserved', inProgressAnswer: 'searching', toPrepareAnswer: 'not_selected',
    toPrepare: {
      title: 'Choisir votre lieu de réception',
      why: 'Vous avez indiqué que le lieu n’est pas encore choisi. Sa capacité et ses conditions orientent plusieurs autres décisions.',
      nextAction: 'Écrivez vos critères essentiels pour comparer les lieux.',
      tasks: ['Préciser la capacité, la localisation et les besoins d’accès.', 'Demander les disponibilités pour la date ou la période envisagée.', 'Comparer les conditions et les éléments inclus avant de réserver.'],
    },
    inProgress: {
      title: 'Faire avancer votre recherche de lieu',
      why: 'Votre recherche de lieu est en cours. Comparer les options restantes sur les mêmes critères facilitera votre choix.',
      nextAction: 'Choisissez les lieux à comparer en priorité.',
      tasks: ['Confirmer les disponibilités des lieux retenus.', 'Comparer leur capacité, leurs tarifs et leurs conditions.', 'Vérifier les points encore ouverts avant de confirmer la réservation.'],
    },
  },
  {
    id: 'providers', field: 'providerStatus', skippedGroup: 'preparations',
    readyAnswer: 'all_reserved', inProgressAnswer: 'some_reserved', toPrepareAnswer: 'not_reserved',
    toPrepare: {
      title: 'Choisir vos prestataires principaux',
      why: 'Vous avez indiqué qu’aucun prestataire principal n’est réservé. Identifier les prestations nécessaires permet de commencer les démarches.',
      nextAction: 'Listez les prestations dont vous avez besoin pour votre événement.',
      tasks: ['Définir les besoins pour le repas, les images et l’animation.', 'Demander les disponibilités et des devis comparables.', 'Vérifier les conditions avant de confirmer chaque prestation.'],
    },
    inProgress: {
      title: 'Compléter vos réservations de prestataires',
      why: 'Certains prestataires sont déjà réservés. Faire le point sur les prestations restantes aide à concentrer vos démarches.',
      nextAction: 'Distinguez les prestataires confirmés de ceux encore à choisir.',
      tasks: ['Rassembler les confirmations des prestataires réservés.', 'Lister les prestations encore à confirmer.', 'Comparer les propositions restantes avant de vous engager.'],
    },
  },
  {
    id: 'guest_list', field: 'guestListStatus', skippedGroup: 'guestPreparation',
    readyAnswer: 'ready', inProgressAnswer: 'in_progress', toPrepareAnswer: 'not_started',
    toPrepare: {
      title: 'Commencer votre liste d’invités',
      why: 'Vous avez indiqué que la liste n’est pas encore commencée. Une liste commune donne une base pour les invitations et le suivi.',
      nextAction: 'Réunissez les premiers noms dans une seule liste.',
      tasks: ['Rassembler les noms proposés par les personnes concernées.', 'Repérer les doublons et les coordonnées à compléter.', 'Prévoir une ligne de suivi par invitation.'],
    },
    inProgress: {
      title: 'Compléter votre liste d’invités',
      why: 'Votre liste est en cours. Réunir les dernières informations dans une version commune facilitera les envois et les réponses.',
      nextAction: 'Repérez les noms et coordonnées encore à confirmer.',
      tasks: ['Réunir les différentes versions de la liste.', 'Vérifier les doublons et compléter les coordonnées utiles.', 'Valider une version commune pour préparer les envois.'],
    },
  },
  {
    id: 'seating', field: 'seatingStatus', skippedGroup: 'guestPreparation',
    readyAnswer: 'assigned', inProgressAnswer: 'in_progress', toPrepareAnswer: 'not_started',
    toPrepare: {
      title: 'Préparer une première répartition des tables',
      why: 'Vous avez indiqué que le plan de table n’est pas encore commencé. Une première répartition pourra évoluer avec les confirmations.',
      nextAction: 'Partez des invités et des confirmations déjà connus.',
      tasks: ['Vérifier la capacité et la disposition des tables avec le lieu.', 'Proposer des groupes en tenant compte des proches et des besoins particuliers.', 'Garder les places non confirmées faciles à ajuster.'],
    },
    inProgress: {
      title: 'Ajuster votre plan de table',
      why: 'Votre plan de table est en cours. Les dernières réponses permettent de vérifier les places et les ajustements utiles.',
      nextAction: 'Comparez votre répartition aux confirmations reçues.',
      tasks: ['Mettre à jour les présences connues.', 'Vérifier la capacité de chaque table et les besoins d’accès.', 'Prévoir les ajustements pour les réponses encore attendues.'],
    },
  },
];

function readinessState(answer: string | undefined, topic: PreparationTopic): ReadinessState {
  if (answer === topic.readyAnswer) return 'ready';
  if (answer === topic.inProgressAnswer) return 'inProgress';
  if (answer === topic.toPrepareAnswer) return 'toPrepare';
  return 'unknown';
}

/**
 * Produces up to three explained actions from explicit answers only.
 * The declared concern ranks an existing action first; it never creates a gap.
 * Missing/skipped answers remain unknown. No purchase readiness is inferred.
 */
export function getPlanningPreview(answers: AcquisitionAnswers): PlanningPreview {
  const skipped = new Set(answers.skippedSteps || []);
  const readinessCounts: PlanningPreview['readinessCounts'] = { ready: 0, inProgress: 0, toPrepare: 0, unknown: 0 };
  const candidates: PlanningPriority[] = [];

  for (const topic of preparationTopics) {
    const answer = skipped.has(topic.skippedGroup) || skipped.has(topic.field) ? undefined : answers[topic.field];
    const state = readinessState(answer, topic);
    readinessCounts[state] += 1;
    if (state !== 'toPrepare' && state !== 'inProgress') continue;
    const copy = state === 'toPrepare' ? topic.toPrepare : topic.inProgress;
    candidates.push({ ...copy, tasks: [...copy.tasks], id: topic.id, status: state === 'toPrepare' ? 'to_prepare' : 'in_progress' });
  }

  if (answers.invitationMethod === 'not_yet' && !skipped.has('invitationMethod')) {
    candidates.push({
      id: 'invitations', status: 'to_prepare', title: 'Préparer l’envoi de vos invitations',
      why: 'Vous avez indiqué que les invitations ne sont pas encore envoyées. Rassembler les informations confirmées permet de préparer le message.',
      nextAction: 'Réunissez les informations déjà confirmées pour votre invitation.',
      tasks: ['Rassembler les lieux et les horaires confirmés.', 'Choisir le support d’invitation et préparer le message.', 'Prévoir les destinataires et noter les envois effectués.'],
    });
  }

  if (answers.rsvpMethod === 'no_follow_up' && !skipped.has('rsvpMethod')) {
    candidates.push({
      id: 'confirmations', status: 'to_prepare', title: 'Centraliser les confirmations de présence',
      why: 'Vous avez indiqué ne pas avoir de suivi des confirmations. Un statut par invitation aide à distinguer les réponses reçues de celles encore attendues.',
      nextAction: 'Ouvrez une liste avec un statut pour chaque invitation.',
      tasks: ['Rassembler les invitations dans une liste commune.', 'Noter les réponses : confirmé, indisponible ou en attente.', 'Prévoir une relance pour les réponses encore attendues.'],
    });
  }

  if (answers.outOfTownGuests === true && !skipped.has('outOfTownGuests')) {
    candidates.push({
      id: 'travel_information', status: 'practical', title: 'Réunir les informations utiles aux invités éloignés',
      why: 'Vous avez indiqué que des invités viennent d’une autre ville ou de l’étranger. Un message commun leur permet de retrouver les informations pratiques.',
      nextAction: 'Préparez un message regroupant les lieux, les horaires et un contact utile.',
      tasks: ['Vérifier les adresses et les liens de localisation disponibles.', 'Réunir les horaires et les consignes d’accès confirmés.', 'Partager les informations connues et signaler celles encore à préciser.'],
    });
  }

  const concern = skipped.has('biggestConcern') ? undefined : answers.biggestConcern;
  const statusRank: Record<PlanningPriorityStatus, number> = { to_prepare: 0, in_progress: 1, practical: 2 };
  candidates.sort((first, second) => {
    const concernRank = Number(second.id === concern) - Number(first.id === concern);
    return concernRank || statusRank[first.status] - statusRank[second.status];
  });

  return { priorities: candidates.slice(0, 3), readinessCounts };
}
