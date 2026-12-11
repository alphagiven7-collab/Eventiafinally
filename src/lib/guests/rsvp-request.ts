export type GuestRsvpInput = {
  token: string;
  status: 'confirmed' | 'declined';
  adults?: number;
  children?: number;
  message?: string;
};

/** A reply changes the attendance status, not the size of the invited household. */
export function guestRsvpParameters(
  input: GuestRsvpInput,
  household?: { adults: number; children: number } | null,
) {
  return {
    p_token: input.token,
    p_status: input.status,
    p_adults: input.adults ?? household?.adults ?? null,
    p_children: input.children ?? household?.children ?? null,
    p_message: input.message ?? null,
  };
}
