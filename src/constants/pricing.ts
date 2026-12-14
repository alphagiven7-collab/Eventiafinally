/** Tarif normal par invitation ; la remise s'applique uniquement après le seuil. */
export const PRICE_PER_GUEST_USD = 0.4;
export const DISCOUNTED_PRICE_PER_GUEST_USD = 0.3;
export const GUEST_DISCOUNT_THRESHOLD = 150;
export const GUEST_DISCOUNT_PERCENT = Math.round(
  (1 - DISCOUNTED_PRICE_PER_GUEST_USD / PRICE_PER_GUEST_USD) * 100,
);
export const BASE_PRICE_PER_GUEST_CENTS = Math.round(PRICE_PER_GUEST_USD * 100);
export const DISCOUNTED_PRICE_PER_GUEST_CENTS = Math.round(DISCOUNTED_PRICE_PER_GUEST_USD * 100);

/** Invitations d'essai, en plus du forfait choisi. */
export const TRIAL_INVITATIONS = 3;

/** Nombre d'événements qu'un compte peut créer avant de demander l'admin. */
export const FREE_EVENT_LIMIT = 3;

export const GUEST_PACKS = [50, 100, 200] as const;

/** Ancien nom conservé : la limite sans forfait est l'essai de 3 invitations. */
export const FREE_GUEST_LIMIT = TRIAL_INVITATIONS;

export function formatUsd(amount: number): string {
  const formatted = amount.toFixed(2).replace('.', ',');
  return `${formatted} $`;
}

export function packTotalCents(guestCount: number): number {
  const count = Math.max(0, Math.floor(guestCount));
  const fullPriceCount = Math.min(count, GUEST_DISCOUNT_THRESHOLD);
  const discountedCount = Math.max(0, count - GUEST_DISCOUNT_THRESHOLD);
  return fullPriceCount * BASE_PRICE_PER_GUEST_CENTS
    + discountedCount * DISCOUNTED_PRICE_PER_GUEST_CENTS;
}

export function packTotalUsd(guestCount: number): number {
  return packTotalCents(guestCount) / 100;
}

export function guestCapacity(packSize?: number | null): number {
  return TRIAL_INVITATIONS + Math.max(0, Math.floor(packSize || 0));
}

export function extraGuestCount(guestCount: number): number {
  return Math.max(0, Math.floor(guestCount) - TRIAL_INVITATIONS);
}

export function invitationTotalUsd(guestCount: number): number {
  return packTotalUsd(Math.max(0, Math.floor(guestCount)));
}

export function freeGuestLimitMessage(limit = TRIAL_INVITATIONS): string {
  return `Vous avez atteint ${limit} invitation${limit > 1 ? 's' : ''}, dont ${TRIAL_INVITATIONS} d'essai. Un couple ou une famille compte pour une seule invitation. Pour en ajouter, choisissez un forfait : 50 invités (${formatUsd(packTotalUsd(50))}), 100 (${formatUsd(packTotalUsd(100))}) ou 200 (${formatUsd(packTotalUsd(200))}).`;
}
