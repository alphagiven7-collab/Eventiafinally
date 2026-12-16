import { weddingScheduleSchema } from './model';

export const guidanceLabels = {
  start_list: 'Liste à commencer',
  organize_list: 'Liste à organiser',
  accompany: 'Envoi proche · aide à proposer',
  prepare: 'Préparer les invitations',
  clarify: 'Projet à préciser',
} as const;
export type GuidanceCategory = keyof typeof guidanceLabels;
export type PlanningOverview = {
  invitations: number;
  people: number;
  unassigned: number;
  missingPhones: number;
  schedule: unknown;
};

export function guidanceCategory(
  brief: Record<string, unknown>,
  overview?: PlanningOverview | null,
): GuidanceCategory {
  const timing = brief.invitationSendTiming;
  const near = timing === 'this_week' || timing === 'two_to_four_weeks';
  const ready = overview
    ? overview.invitations > 0 && overview.unassigned === 0 && overview.missingPhones === 0
    : brief.guestListPreparation === 'complete_with_phones';
  if (brief.planningGoal === 'create') return 'prepare';
  if (near) return ready ? 'prepare' : 'accompany';
  if (timing !== 'later' && timing !== 'one_to_three_months') return 'clarify';
  const started = overview
    ? overview.invitations > 0
    : ['few_names', 'almost_complete', 'complete_with_phones'].includes(String(brief.guestListPreparation));
  return started ? 'organize_list' : 'start_list';
}

export function planningGuidance(brief: Record<string, unknown>, overview?: PlanningOverview | null) {
  const category = guidanceCategory(brief, overview);
  const content = {
    start_list: [
      'Commencez votre liste gratuitement',
      'Votre envoi est prévu plus tard. Préparer vos invités maintenant vous permettra d’avancer sans commander.',
      'Proposer l’espace gratuit et aider à ajouter les premières fiches invités.',
    ],
    organize_list: [
      'Continuez à organiser vos invités',
      'Votre liste est commencée et votre envoi n’est pas immédiat. Répartissez les invités entre vos cérémonies.',
      'Aider à compléter la liste et convenir d’une prochaine étape, sans pousser à l’achat.',
    ],
    accompany: [
      'Préparons votre liste ensemble',
      'Vous souhaitez envoyer vos invitations dans les quatre prochaines semaines ; la liste reste à compléter ou à vérifier.',
      'Vérifier les dates et les éléments manquants, puis proposer une aide concrète sur la liste.',
    ],
    prepare: [
      'Préparez vos invitations',
      brief.planningGoal === 'create'
        ? 'Vous souhaitez commencer la création. Vérifions ensemble les informations nécessaires.'
        : 'Votre envoi est proche et votre liste paraît prête. Les informations restent à valider avec vous.',
      'Confirmer les dates, les noms à afficher et les lieux avant de préparer une première version.',
    ],
    clarify: [
      'Avancez à votre rythme',
      'Le délai d’envoi reste à préciser. Vous pouvez déjà organiser votre liste gratuitement.',
      'Demander le délai d’envoi souhaité ; ne pas déduire une urgence d’une date de mariage seule.',
    ],
  }[category];
  const parsed = weddingScheduleSchema.safeParse(overview?.schedule ?? brief.weddingSchedule ?? []);
  const schedule = parsed.success ? parsed.data : [];
  const reasons = [
    overview
      ? `${overview.invitations} invitations prévues pour ${overview.people} personnes uniques dans la liste enregistrée.`
      : 'Avancement basé sur les réponses déclarées, pas sur une liste vérifiée.',
    schedule.length
      ? `${schedule.length} cérémonie(s), ${schedule.filter((item) => item.date === null).length} date(s) à préciser.`
      : 'Cérémonies et dates non renseignées.',
  ];
  return { category, title: content[0], explanation: content[1], action: content[2], reasons, schedule };
}

export type PlanningRow = {
  list_invitations?: number | null;
  list_people?: number | null;
  list_unassigned?: number | null;
  list_missing_phones?: number | null;
  list_ceremony_counts?: { ceremony: string; date: string | null; people: number; invitations: number }[];
  list_schedule?: unknown;
  effective_schedule?: unknown;
  guidance_category?: GuidanceCategory;
  next_ceremony_date?: string | null;
};
export function overviewFromRow(row: PlanningRow): PlanningOverview | null {
  return row.list_invitations == null
    ? null
    : {
        invitations: row.list_invitations,
        people: row.list_people ?? 0,
        unassigned: row.list_unassigned ?? 0,
        missingPhones: row.list_missing_phones ?? 0,
        schedule: row.list_schedule,
      };
}
