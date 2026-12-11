import { PRICE_PER_GUEST_USD } from '../../constants/pricing';

export const ACQUISITION_PRICE_VERSION = 'design-usd-0.30-v1';
export const ACQUISITION_UNIT_PRICE_CENTS = Math.round(PRICE_PER_GUEST_USD * 100);
export const MAX_ACQUISITION_INVITATIONS = 10_000;

export type AcquisitionQuantity =
  | { mode: 'exact'; quantity: number; provisional?: boolean }
  | { mode: 'range'; min: number; max: number }
  | { mode: 'people'; people: number; couples?: number | null }
  | { mode: 'unknown' };

export interface AcquisitionEstimate {
  unitPriceCents: number;
  quantityMin: number | null;
  quantityMax: number | null;
  totalMinCents: number | null;
  totalMaxCents: number | null;
  provisional: boolean;
}

function isValidQuantity(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_ACQUISITION_INVITATIONS;
}

export function calculateAcquisitionEstimate(input: AcquisitionQuantity): AcquisitionEstimate | null {
  let quantityMin: number | null = null;
  let quantityMax: number | null = null;
  let provisional = false;

  if (input.mode === 'exact') {
    if (!isValidQuantity(input.quantity)) return null;
    quantityMin = input.quantity;
    quantityMax = input.quantity;
    provisional = input.provisional === true;
  } else if (input.mode === 'range') {
    if (
      !isValidQuantity(input.min)
      || !isValidQuantity(input.max)
      || input.max < input.min
    ) return null;
    quantityMin = input.min;
    quantityMax = input.max;
    provisional = input.min !== input.max;
  } else if (input.mode === 'people') {
    if (!isValidQuantity(input.people)) return null;
    if (input.couples == null) {
      quantityMin = input.people;
      quantityMax = input.people;
      provisional = true;
    } else {
      if (
        !Number.isSafeInteger(input.couples)
        || input.couples < 0
        || input.couples > Math.floor(input.people / 2)
      ) return null;
      const invitations = input.people - input.couples;
      if (!isValidQuantity(invitations)) return null;
      quantityMin = invitations;
      quantityMax = invitations;
    }
  }

  return {
    unitPriceCents: ACQUISITION_UNIT_PRICE_CENTS,
    quantityMin,
    quantityMax,
    totalMinCents: quantityMin === null ? null : quantityMin * ACQUISITION_UNIT_PRICE_CENTS,
    totalMaxCents: quantityMax === null ? null : quantityMax * ACQUISITION_UNIT_PRICE_CENTS,
    provisional,
  };
}

export function formatAcquisitionUsd(cents: number): string {
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(cents / 100)} $`;
}
