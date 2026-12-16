import { calculateAcquisitionEstimate, formatAcquisitionUsd } from './pricing';
import { activeAcquisitionAnswers, quantityInputFromAnswers, type AcquisitionAnswers } from './schema';
import { acquisitionQuantityLabel, formatAcquisitionBriefValue } from './admin-presentation';
import { ceremonyLabels, weddingScheduleSchema } from '../guest-planning/model';

/** Commercial direction follows declared answers; it never infers an accepted order. */
export function salesConclusion(answers: AcquisitionAnswers) {
  const active = activeAcquisitionAnswers(answers, 'quick');
  const ready = active.guestListPreparation === 'complete_with_phones';
  const partial =
    active.guestListPreparation === 'few_names' || active.guestListPreparation === 'almost_complete';
  const near =
    active.invitationSendTiming === 'this_week' || active.invitationSendTiming === 'two_to_four_weeks';
  return {
    title: ready
      ? 'Votre liste est prête : préparons vos invitations'
      : partial
        ? 'Commencez votre commande avec votre liste actuelle'
        : active.guestListPreparation === 'not_started'
          ? 'Parlons de vos invitations, même sans liste complète'
          : 'Préparons votre commande ensemble',
    description: ready
      ? 'Nous pouvons vérifier les informations et préciser votre commande avec vous.'
      : partial
        ? 'Vous pouvez nous présenter votre projet dès maintenant et compléter les destinataires progressivement.'
        : 'Vous pouvez demander une proposition sans créer de liste ni de compte au préalable.',
    timing: near
      ? 'Vous souhaitez envoyer sous quatre semaines : indiquez à l’équipe la date d’envoi à confirmer.'
      : '',
    listLabel: partial ? 'Compléter ma liste d’invités' : 'Organiser ma liste d’invités',
  };
}
export function ceremonySummary(brief: Record<string, unknown>): string {
  const parsed = weddingScheduleSchema.safeParse(brief.weddingSchedule);
  return parsed.success
    ? parsed.data
        .map((s) => `${ceremonyLabels[s.ceremony]}${s.date ? ` le ${s.date}` : ' (date à préciser)'}`)
        .join(' ; ')
    : '';
}
export function customerOrderMessage(reference: string, answers: AcquisitionAnswers): string {
  const active = activeAcquisitionAnswers(answers, 'quick');
  const estimate = calculateAcquisitionEstimate(quantityInputFromAnswers(active));
  return [
    'Bonjour, je souhaite commencer ma commande d’invitations Eventia.',
    `Référence : ${reference}.`,
    ceremonySummary(active) ? `Cérémonies : ${ceremonySummary(active)}.` : 'Cérémonies et dates à préciser.',
    estimate?.quantityMax != null
      ? `Quantité : ${acquisitionQuantityLabel({ brief: active, quantity_min: estimate.quantityMin, quantity_max: estimate.quantityMax, estimate_min_cents: estimate.totalMinCents, estimate_max_cents: estimate.totalMaxCents, provisional: estimate.provisional })}.`
      : 'Quantité à préciser.',
    active.guestListPreparation
      ? `Liste : ${formatAcquisitionBriefValue(active.guestListPreparation, 'guestListPreparation')}.`
      : '',
    active.invitationSendTiming
      ? `Envoi souhaité : ${formatAcquisitionBriefValue(active.invitationSendTiming, 'invitationSendTiming')}.`
      : '',
    estimate?.totalMaxCents != null
      ? `Estimation indicative : jusqu’à ${formatAcquisitionUsd(estimate.totalMaxCents)} ; prix et contenu à confirmer avec l’équipe.`
      : 'Je souhaite préciser la quantité et recevoir une estimation.',
  ]
    .filter(Boolean)
    .join('\n');
}
export type CommercialEstimate = {
  id: string;
  brief: Record<string, unknown>;
  quantity_min: number | null;
  quantity_max: number | null;
  estimate_min_cents: number | null;
  estimate_max_cents: number | null;
  provisional: boolean;
  commercial_status?: string;
};
export function commercialMessage(
  name: string,
  request: CommercialEstimate,
  mode: 'contact' | 'followup' = 'contact',
  proposalSent = false,
): string {
  const hasPrice =
    Number.isInteger(request.estimate_max_cents) &&
    request.estimate_max_cents !== null &&
    request.estimate_max_cents >= 0;
  const amount = hasPrice
    ? request.estimate_min_cents != null && request.estimate_min_cents !== request.estimate_max_cents
      ? `${formatAcquisitionUsd(request.estimate_min_cents)} à ${formatAcquisitionUsd(request.estimate_max_cents!)}`
      : formatAcquisitionUsd(request.estimate_max_cents!)
    : '';
  const quantity = acquisitionQuantityLabel(request);
  const reference = `EVT-${request.id.replaceAll('-', '').slice(0, 8).toUpperCase()}`;
  const opening =
    mode === 'followup'
      ? proposalSent
        ? 'Je reviens vers vous au sujet de la proposition que nous vous avons envoyée pour vos invitations.'
        : 'Je reviens vers vous au sujet de votre demande d’invitations.'
      : 'Merci pour votre demande d’invitations Eventia.';
  const accepted = request.commercial_status === 'accepted';
  return [
    name.trim() ? `Bonjour ${name.trim()},` : 'Bonjour,',
    opening,
    `Référence : ${reference}.`,
    request.quantity_max != null
      ? `Vous avez indiqué : ${quantity}.`
      : 'Quel nombre d’invitations envisagez-vous ?',
    hasPrice
      ? `L’estimation indicative est de ${amount}${request.brief.quantityBand && request.quantity_max != null ? `, calculée sur le haut de la tranche (${request.quantity_max} invitations)` : ''}. Ce montant reste à confirmer selon votre commande.`
      : 'Nous pourrons préciser le tarif dès que la quantité sera connue.',
    ceremonySummary(request.brief) ? `Votre projet : ${ceremonySummary(request.brief)}.` : '',
    request.brief.invitationSendTiming
      ? `Envoi souhaité : ${formatAcquisitionBriefValue(request.brief.invitationSendTiming, 'invitationSendTiming')}.`
      : '',
    request.brief.guestListPreparation
      ? `Votre liste : ${formatAcquisitionBriefValue(request.brief.guestListPreparation, 'guestListPreparation')}.`
      : '',
    accepted
      ? 'Quelles informations souhaitez-vous compléter pour la suite de votre commande ?'
      : request.quantity_max == null
        ? 'Pouvez-vous aussi nous confirmer les cérémonies et la période souhaitée pour l’envoi ?'
        : 'Avez-vous une question sur cette estimation ou souhaitez-vous préciser votre commande avec nous ?',
  ]
    .filter(Boolean)
    .join('\n\n');
}
