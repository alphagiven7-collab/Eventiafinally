import { formatAcquisitionUsd } from './pricing';
import { whatsAppChatUrl } from '../whatsapp/admin-contact';

export const acquisitionBriefLabels: Record<string, string> = {
  brideFirstName: 'Prénom de la mariée', groomFirstName: 'Prénom du marié', namesOrder: 'Ordre des prénoms',
  weddingSchedule: 'Cérémonies et dates déclarées', planningGoal: 'Prochaine étape choisie',
  eventType: 'Événement', dateMode: 'Type de date', eventDate: 'Date', eventPeriod: 'Période envisagée',
  city: 'Ville', cityUnknown: 'Ville inconnue', budgetStatus: 'Budget prévisionnel',
  venueStatus: 'Réservation du lieu', venueAddress: 'Adresse du lieu', providerStatus: 'Prestataires principaux',
  guestListStatus: 'Liste d’invités', seatingStatus: 'Répartition par tables',
  planningInterest: 'Intérêt pour l’outil de planification',
  invitationSendTiming: 'Délai souhaité pour envoyer les invitations',
  guestListPreparation: 'État de la liste d’invités',
  listFinalizationTiming: 'Délai pour finaliser la liste',
  guestTableOrganization: 'Organisation des invités et des tables',
  eventTiming: 'Délai avant l’événement', quantityBand: 'Tranche d’invitations', organizer: 'Organisation assurée par',
  invitationMethod: 'Envoi des invitations', rsvpMethod: 'Suivi des confirmations',
  outOfTownGuests: 'Invités hors de la ville ou à l’étranger', biggestConcern: 'Principal souci',
  quantityMode: 'Mode de quantité', quantity: 'Invitations', people: 'Personnes', couples: 'Couples',
  couplesUnknown: 'Couples inconnus', quantityMin: 'Minimum', quantityMax: 'Maximum', startTiming: 'Démarrage souhaité',
  ceremonies: 'Cérémonies', venues: 'Lieux et horaires', ceremony: 'Cérémonie', date: 'Date', time: 'Heure',
  name: 'Nom', address: 'Adresse', gpsUrl: 'Lien GPS', model: 'Modèle souhaité', colors: 'Couleurs',
  displayNames: 'Noms à afficher', age: 'Âge', eventTheme: 'Thème', organization: 'Organisation',
  speakers: 'Intervenants', photoNotes: 'Photos', invitationText: 'Texte', program: 'Programme',
  dressCode: 'Tenue', drinks: 'Boissons', music: 'Musique', rsvpDeadline: 'Date limite RSVP',
  guestListPlan: 'Liste d’invités', guestNotes: 'Invités et tables', notes: 'Précisions',
  preferredContactDate: 'Jour souhaité pour être contacté(e)', preferredContactTime: 'Heure souhaitée pour être contacté(e)',
  commercial_status: 'Suivi commercial', production_status: 'Production', payment_status: 'Paiement',
  assigned_to: 'Responsable', follow_up_at: 'Prochaine relance',
};

const quantityBandLabels: Record<string, string> = {
  under_50: 'Moins de 50', '50_100': '50 à 100', '100_150': '100 à 150', '150_200': '150 à 200',
  '200_250': '200 à 250', '250_300': '250 à 300', over_300: 'Plus de 300',
};

const valueLabels: Record<string, Record<string, string>> = {
  namesOrder: { bride_first: 'Mariée puis marié', groom_first: 'Marié puis mariée' },
  planningGoal: { organize: 'Organiser gratuitement la liste', create: 'Préparer les invitations', help: 'Être accompagné sur WhatsApp' },
  eventType: { wedding: 'Mariage', birthday: 'Anniversaire', conference: 'Conférence', baptism: 'Baptême', baby_shower: 'Baby shower', graduation: 'Diplôme', engagement: 'Fiançailles', religious: 'Événement religieux', other: 'Autre événement' },
  dateMode: { exact: 'Date précise', period: 'Période envisagée', unknown: 'À préciser' },
  budgetStatus: { defined: 'Déjà défini', in_progress: 'En cours', not_defined: 'Pas encore' },
  venueStatus: { reserved: 'Réservé', searching: 'En recherche', not_selected: 'Pas encore choisi', shortlisted: 'Lieu repéré, pas encore réservé' },
  providerStatus: { all_reserved: 'Tous réservés', some_reserved: 'Certains réservés', not_reserved: 'Aucun réservé', not_needed: 'Aucun prestataire prévu' },
  guestListStatus: { ready: 'Prête', in_progress: 'En cours', not_started: 'À préparer' },
  seatingStatus: { assigned: 'Déjà répartis', in_progress: 'En cours', not_started: 'Pas encore', not_needed: 'Pas de plan de table prévu' },
  eventTiming: { under_month: 'Moins d’un mois', one_to_three_months: '1 à 3 mois', three_to_six_months: '3 à 6 mois', over_six_months: 'Plus de 6 mois' },
  quantityBand: quantityBandLabels,
  organizer: { self: 'La personne elle-même', family: 'La famille', planner: 'Un wedding planner' },
  invitationMethod: { paper: 'Papier', whatsapp: 'WhatsApp', not_yet: 'Pas encore envoyées', undecided: 'Pas encore choisi' },
  rsvpMethod: { notebook: 'Carnet', calls: 'Appels', no_follow_up: 'Pas de suivi', whatsapp: 'WhatsApp', undecided: 'Pas encore choisi' },
  biggestConcern: { guest_list: 'Liste d’invités', confirmations: 'Confirmations', seating: 'Plan de table', budget: 'Budget' },
  invitationSendTiming: {
    this_week: 'Dans la semaine', two_to_four_weeks: 'Dans 2 à 4 semaines',
    one_to_three_months: 'Dans 1 à 3 mois', later: 'Plus tard', undecided: 'Pas encore décidé',
  },
  guestListPreparation: {
    not_started: 'Pas encore commencée', few_names: 'Quelques noms notés',
    almost_complete: 'Presque complète', complete_with_phones: 'Complète avec les numéros',
  },
  listFinalizationTiming: {
    this_week: 'Cette semaine', this_month: 'Ce mois-ci',
    two_to_three_months: 'Dans 2 à 3 mois', no_date: 'Pas de date précise',
  },
  guestTableOrganization: { yes: 'Oui, au même endroit', later: 'Peut-être plus tard', no: 'Non' },
  quantityMode: { exact: 'Nombre indiqué', people: 'Nombre de personnes', range: 'Fourchette', unknown: 'À préciser' },
  startTiming: { now: 'Maintenant', soon: 'Bientôt', later: 'Plus tard', information: 'Demande d’informations' },
  ceremonies: { customary: 'Coutumier', civil: 'Civil', religious: 'Religieux', reception: 'Réception', principal: 'Événement principal' },
  model: { ecran: 'Écran', fairepart: 'Faire-part', photos: 'Photos', advise: 'Conseil souhaité' },
  guestListPlan: { ready: 'Prête', later: 'Plus tard', not_needed: 'Pas nécessaire' },
  commercial_status: { new: 'Nouveau', contacted: 'Contacté', discussion: 'En discussion', accepted: 'Accepté', lost: 'Perdu' },
  production_status: { not_started: 'Pas commencé', draft_presented: 'Premier brouillon présenté', in_design: 'En conception', finalized: 'Finalisé' },
  payment_status: { not_received: 'Non reçu', deposit_received: 'Acompte reçu', paid: 'Soldé' },
};

export function acquisitionReference(id: string): string {
  return `EVT-${id.replaceAll('-', '').slice(0, 8).toUpperCase()}`;
}

export function acquisitionLeadWhatsAppUrl(lead: { full_name: string; phone_e164: string } | null, requestId: string): string | null {
  if (!lead?.phone_e164) return null;
  return whatsAppChatUrl(lead.phone_e164, [
    `Bonjour ${lead.full_name},`,
    'Je vous contacte au sujet de votre demande de conception Eventia.',
    `Référence : ${acquisitionReference(requestId)}`,
  ].join('\n'));
}

export function formatAcquisitionBriefValue(value: unknown, field?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (Array.isArray(value)) return value.map((item) => formatAcquisitionBriefValue(item, field)).join('\n');
  if (typeof value === 'object') {
    return Object.entries(value).map(([key, child]) => `${acquisitionBriefLabels[key] || key} : ${formatAcquisitionBriefValue(child, key)}`).join(' · ');
  }
  if (typeof value === 'string' && field) return valueLabels[field === 'ceremony' ? 'ceremonies' : field]?.[value] || value;
  return String(value);
}

type EstimateRequest = {
  brief: Record<string, unknown>;
  quantity_min: number | null;
  quantity_max: number | null;
  estimate_min_cents: number | null;
  estimate_max_cents: number | null;
  provisional: boolean;
};

export function acquisitionAmountLabel(request: EstimateRequest): string {
  if (request.estimate_min_cents === null || request.estimate_max_cents === null) return 'À préciser';
  const amount = request.estimate_min_cents === request.estimate_max_cents
    ? formatAcquisitionUsd(request.estimate_max_cents)
    : `${formatAcquisitionUsd(request.estimate_min_cents)} – ${formatAcquisitionUsd(request.estimate_max_cents)}`;
  return `${amount}${request.brief.quantityBand || request.provisional ? ' · indicative' : ''}`;
}

export function acquisitionQuantityLabel(request: EstimateRequest): string {
  const band = typeof request.brief.quantityBand === 'string' ? quantityBandLabels[request.brief.quantityBand] : undefined;
  if (band) return `${band} invitations${request.quantity_max === null ? '' : ` · base de calcul : ${request.quantity_max}`}`;
  if (request.quantity_min === null || request.quantity_max === null) return 'Quantité à préciser';
  return request.quantity_min === request.quantity_max
    ? `${request.quantity_min} invitation${request.quantity_min > 1 ? 's' : ''}`
    : `${request.quantity_min} à ${request.quantity_max} invitations`;
}
