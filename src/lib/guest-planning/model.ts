import { z } from 'zod';

export const ceremonyKinds = ['customary', 'civil', 'religious'] as const;
export type CeremonyKind = (typeof ceremonyKinds)[number];
export const ceremonyLabels: Record<CeremonyKind, string> = {
  customary: 'Mariage coutumier',
  civil: 'Mariage civil',
  religious: 'Mariage religieux',
};
export const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date invalide');
export const weddingScheduleSchema = z
  .array(
    z
      .object({
        ceremony: z.enum(ceremonyKinds),
        date: calendarDate.nullable(),
      })
      .strict(),
  )
  .max(3)
  .refine(
    (items) => new Set(items.map((item) => item.ceremony)).size === items.length,
    'Cérémonie en double',
  );
export const planningGuestSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(100),
    kind: z.enum(['person', 'couple', 'family']).optional(),
    people: z.number().int().min(1).max(100),
    group: z.string().trim().max(60),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d\s().-]*$/),
    ceremonies: z
      .array(z.enum(ceremonyKinds))
      .max(3)
      .refine((items) => new Set(items).size === items.length),
  })
  .strict();
export const seatingSchema = z
  .array(
    z
      .object({
        ceremony: z.enum(['general', ...ceremonyKinds]),
        enabled: z.boolean(),
        tables: z
          .array(
            z
              .object({
                id: z.string().uuid(),
                name: z.string().trim().min(1).max(60),
                capacity: z.number().int().min(1).max(1000).nullable(),
              })
              .strict(),
          )
          .max(200),
        assignments: z
          .array(z.object({ guestId: z.string().uuid(), tableId: z.string().uuid() }).strict())
          .max(1000),
      })
      .strict(),
  )
  .max(4);
export const guestPlanSchema = z
  .object({
    schedule: weddingScheduleSchema,
    seating: seatingSchema.optional(),
    guests: z
      .array(planningGuestSchema)
      .max(1000)
      .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Invité en double'),
  })
  .strict()
  .superRefine((plan, context) => {
    const ceremonies = new Set(plan.schedule.map((item) => item.ceremony));
    const seating = plan.seating || [];
    if (new Set(seating.map((s) => s.ceremony)).size !== seating.length)
      context.addIssue({ code: 'custom', message: 'Placement en double.' });
    for (const section of seating) {
      if (section.ceremony !== 'general' && !ceremonies.has(section.ceremony))
        context.addIssue({ code: 'custom', message: 'Placement hors cérémonie.' });
      if (
        new Set(section.tables.map((t) => t.id)).size !== section.tables.length ||
        new Set(section.tables.map((t) => planningTableKey(t.name))).size !== section.tables.length
      )
        context.addIssue({ code: 'custom', message: 'Table en double.' });
      if (new Set(section.assignments.map((a) => a.guestId)).size !== section.assignments.length)
        context.addIssue({ code: 'custom', message: 'Invité placé deux fois.' });
      for (const assignment of section.assignments) {
        if (
          !section.tables.some((t) => t.id === assignment.tableId) ||
          !plan.guests.some((g) => g.id === assignment.guestId && (section.ceremony === 'general' || g.ceremonies.includes(section.ceremony)))
        )
          context.addIssue({ code: 'custom', message: 'Affectation de table invalide.' });
      }
    }

    if (plan.guests.some((guest) => guest.ceremonies.some((ceremony) => !ceremonies.has(ceremony)))) {
      context.addIssue({ code: 'custom', message: 'Une affectation vise une cérémonie non sélectionnée.' });
    }
  });
export type WeddingSchedule = z.infer<typeof weddingScheduleSchema>;
export type PlanningGuest = z.infer<typeof planningGuestSchema>;
export type GuestPlan = z.infer<typeof guestPlanSchema>;
export type SavedGuestPlan = { document: GuestPlan; version: number; request_id: string | null };
export const emptyGuestPlan: GuestPlan = { schedule: [], guests: [] };

export function summarizeGuestPlan(plan: GuestPlan) {
  return {
    people: plan.guests.reduce((total, guest) => total + guest.people, 0),
    invitations: plan.guests.length,
    missingPhones: plan.guests.filter((guest) => !guest.phone.trim()).length,
    unassigned: plan.guests.filter((guest) => !guest.ceremonies.length).length,
    ceremonies: plan.schedule.map((item) => {
      const guests = plan.guests.filter((guest) => guest.ceremonies.includes(item.ceremony));
      return {
        ...item,
        people: guests.reduce((total, guest) => total + guest.people, 0),
        invitations: guests.length,
      };
    }),
  };
}

export function assignCeremonies(plan: GuestPlan, ids: string[], ceremonies: CeremonyKind[]): GuestPlan {
  return cleanSeating({
    ...plan,
    guests: plan.guests.map((guest) =>
      ids.includes(guest.id) ? { ...guest, ceremonies: [...ceremonies] } : guest,
    ),
  });
}

export function updateSchedule(plan: GuestPlan, schedule: WeddingSchedule): GuestPlan {
  const selected = new Set(schedule.map((item) => item.ceremony));
  return cleanSeating({
    ...plan,
    schedule,
    guests: plan.guests.map((guest) => ({
      ...guest,
      ceremonies: guest.ceremonies.filter((item) => selected.has(item)),
    })),
  });
}

// Every household is one planned invitation, regardless of how many ceremonies it attends.
// These counts never create billable invitations or grant publication / sending permissions.
export function guestPlanCsv(plan: GuestPlan): string {
  const cell = (value: string | number) =>
    `"${String(value)
      .replace(/^\s*[=+@-]|^[\t\r\n]/, "'$&")
      .replaceAll('"', '""')}"`;
  const rows = [
    [
      'Invité, couple ou famille',
      'Personnes',
      'Groupe',
      'Téléphone',
      'Table principale',
      ...ceremonyKinds.map((kind) => ceremonyLabels[kind]),
      ...ceremonyKinds.map((kind) => `Table · ${ceremonyLabels[kind]}`),
    ],
    ...plan.guests.map((guest) => [
      guest.name,
      guest.people,
      guest.group,
      guest.phone,
      generalTableName(plan, guest.id),
      ...ceremonyKinds.map((kind) => (guest.ceremonies.includes(kind) ? 'Oui' : '')),
      ...ceremonyKinds.map((kind) => {
        const section = plan.seating?.find((s) => s.ceremony === kind && s.enabled);
        const assigned = section?.assignments.find((a) => a.guestId === guest.id);
        return section?.tables.find((t) => t.id === assigned?.tableId)?.name || '';
      }),
    ]),
  ];
  return '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n');
}

export function planningHandoff(schedule: WeddingSchedule, requestKey: string, now = Date.now()) {
  return { schedule, requestKey, expiresAt: now + 24 * 60 * 60 * 1000 };
}

const estimateContextSchema = z
  .object({
    invitations: z.number().int().min(1).max(1000),
    schedule: weddingScheduleSchema,
    ready: z.boolean(),
    expiresAt: z.number(),
  })
  .strict();
export function planningEstimateContext(plan: GuestPlan, now = Date.now()) {
  const summary = summarizeGuestPlan(plan);
  return {
    invitations: summary.invitations,
    schedule: plan.schedule,
    ready: summary.invitations > 0 && summary.unassigned === 0 && summary.missingPhones === 0,
    expiresAt: now + 60 * 60 * 1000,
  };
}
export function readPlanningEstimateContext(raw: string, now = Date.now()) {
  try {
    const result = estimateContextSchema.safeParse(JSON.parse(raw));
    return result.success && result.data.expiresAt > now ? result.data : null;
  } catch {
    return null;
  }
}

export const guestKindLabels = {
  person: 'Une personne',
  couple: 'Un couple',
  family: 'Une famille',
} as const;
export type GuestKind = keyof typeof guestKindLabels;
export function guestKind(guest: PlanningGuest): GuestKind {
  return guest.kind || (guest.people === 1 ? 'person' : guest.people === 2 ? 'couple' : 'family');
}
export function weddingDisplayNames(
  bride = '',
  groom = '',
  order: 'bride_first' | 'groom_first' = 'bride_first',
) {
  return (order === 'groom_first' ? [groom, bride] : [bride, groom])
    .map((name) => name.trim())
    .filter(Boolean)
    .join(' & ');
}

export type CeremonySeating = z.infer<typeof seatingSchema>[number];
export function cleanSeating(plan: GuestPlan): GuestPlan {
  if (!plan.seating) return plan;
  return {
    ...plan,
    seating: plan.seating
      .filter((s) => s.ceremony === 'general' || plan.schedule.some((c) => c.ceremony === s.ceremony))
      .map((s) => ({
        ...s,
        assignments: s.assignments.filter(
          (a) =>
            s.tables.some((t) => t.id === a.tableId) &&
            plan.guests.some((g) => g.id === a.guestId && (s.ceremony === 'general' || g.ceremonies.includes(s.ceremony))),
        ),
      })),
  };
}
export function setCeremonySeating(plan: GuestPlan, section: CeremonySeating): GuestPlan {
  return cleanSeating({
    ...plan,
    seating: [...(plan.seating || []).filter((s) => s.ceremony !== section.ceremony), section],
  });
}
export function tableOccupancy(plan: GuestPlan, section: CeremonySeating, tableId: string): number {
  return section.assignments
    .filter((a) => a.tableId === tableId)
    .reduce((sum, a) => sum + (plan.guests.find((g) => g.id === a.guestId)?.people || 0), 0);
}

export function planningTableKey(name: string): string {
  return name
    .trim()
    .replace(/^(?:table\s+)+/i, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('fr');
}

/** General seating is independent of optional ceremony attendance. */
export function generalSeating(plan: GuestPlan): CeremonySeating {
  return (
    plan.seating?.find((s) => s.ceremony === 'general') || {
      ceremony: 'general',
      enabled: true,
      tables: [],
      assignments: [],
    }
  );
}
export function generalTableName(plan: GuestPlan, guestId: string): string {
  const section = generalSeating(plan);
  if (!section.enabled) return '';
  const assignment = section.assignments.find((a) => a.guestId === guestId);
  return section.tables.find((t) => t.id === assignment?.tableId)?.name || '';
}
export function placeGuests(
  plan: GuestPlan,
  section: CeremonySeating,
  ids: string[],
  tableId: string,
): GuestPlan {
  const eligible = new Set(
    plan.guests
      .filter(
        (g) =>
          ids.includes(g.id) &&
          (section.ceremony === 'general' || g.ceremonies.includes(section.ceremony)),
      )
      .map((g) => g.id),
  );
  if (tableId && !section.tables.some((t) => t.id === tableId)) return plan;
  return setCeremonySeating(plan, {
    ...section,
    enabled: true,
    assignments: [
      ...section.assignments.filter((a) => !eligible.has(a.guestId)),
      ...(tableId ? [...eligible].map((guestId) => ({ guestId, tableId })) : []),
    ],
  });
}
