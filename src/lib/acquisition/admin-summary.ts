/** A factual short next step; no invented proposal-sent or paid state. */
export function customerNextAction(status: string, payment: string, followup: string | null): string {
  if (status === 'lost') return 'Dossier clôturé';
  if (status === 'accepted')
    return payment === 'not_received' ? 'Confirmer l’acompte' : 'Poursuivre la création';
  if (followup) return `Relance prévue le ${followup.slice(0, 10)}`;
  if (status === 'new') return 'Premier contact';
  return 'Préciser la proposition';
}
