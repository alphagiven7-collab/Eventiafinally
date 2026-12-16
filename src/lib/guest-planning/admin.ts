export const planningAdminErrors: Record<string, string> = {
  plan_conflict: 'La préparation a changé. Rechargez-la avant de confirmer.',
  order_not_authorized:
    'Commande acceptée, acompte ou solde reçu, invitation débloquée et même propriétaire requis.',
  ceremony_already_mapped:
    'Cette cérémonie est déjà liée à une autre invitation, ou cette invitation à une autre cérémonie.',
  guest_name_conflict:
    'Un invité non issu de cet import porte déjà le même nom. Vérifiez les doublons dans l’invitation cible.',
  event_capacity_exceeded: 'Le nombre d’invitations dépasse la limite autorisée du mariage cible.',
  table_conflict:
    'Une table existante porte le même nom avec une capacité différente. Renommez-la ou harmonisez les capacités avant import.',
  table_capacity_exceeded: 'La capacité d’une table serait dépassée. Corrigez la répartition avant import.',
  missing_event_settings: 'Enregistrez d’abord les paramètres de l’invitation cible.',
  missing_ceremony: 'Cette cérémonie n’existe pas dans la préparation.',
  invalid_contact: 'Renseignez le nom et un téléphone international valide.',
};
export type ImportPreview = {
  confirmed: boolean;
  added: number;
  skipped: number;
  existing: number;
  limit: number;
  eventId: string;
  title: string;
  ceremony: string;
  version: number;
  guests: { name: string; people: number; group: string; table: string | null }[];
  newTables: { name: string; seats: number }[];
};
