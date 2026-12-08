import type { AcquisitionAnswers } from './schema';

type ReadinessAnswers = Pick<
  AcquisitionAnswers,
  'budgetStatus' | 'venueStatus' | 'providerStatus' | 'guestListStatus' | 'seatingStatus'
>;

export function scorePreparation(answers: ReadinessAnswers): number {
  const points = [
    answers.budgetStatus === 'defined' ? 1 : answers.budgetStatus === 'in_progress' ? 0.5 : 0,
    answers.venueStatus === 'reserved' ? 1 : answers.venueStatus === 'searching' ? 0.5 : 0,
    answers.providerStatus === 'all_reserved' ? 1 : answers.providerStatus === 'some_reserved' ? 0.5 : 0,
    answers.guestListStatus === 'ready' ? 1 : answers.guestListStatus === 'in_progress' ? 0.5 : 0,
    answers.seatingStatus === 'assigned' ? 1 : answers.seatingStatus === 'in_progress' ? 0.5 : 0,
  ];
  return Math.round(points.reduce((total, point) => total + point, 0) / points.length * 100);
}

export function preparationPriorities(answers: AcquisitionAnswers): string[] {
  const priorities: string[] = [];
  if (answers.invitationMethod === 'not_yet') priorities.push('Préparer et envoyer les invitations.');
  if (answers.rsvpMethod === 'no_follow_up') priorities.push('Mettre en place le suivi des confirmations.');
  if (answers.budgetStatus === 'not_defined') priorities.push('Définir un budget prévisionnel.');
  if (answers.venueStatus === 'not_selected') priorities.push('Choisir et réserver le lieu.');
  if (answers.providerStatus === 'not_reserved') priorities.push('Réserver les prestataires principaux.');
  if (answers.guestListStatus === 'not_started') priorities.push('Commencer la liste des invités.');
  if (answers.seatingStatus === 'not_started') priorities.push('Prévoir la répartition des tables.');
  return priorities.slice(0, 3);
}
