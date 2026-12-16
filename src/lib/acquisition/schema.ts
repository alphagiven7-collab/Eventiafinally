import { z } from 'zod';
import { weddingDisplayNames, weddingScheduleSchema } from '../guest-planning/model';
import { MAX_ACQUISITION_INVITATIONS } from './pricing';

const boundedText = (max: number) => z.string().trim().max(max);
const invitationCount = z.number().int().min(1).max(MAX_ACQUISITION_INVITATIONS);

export const eventTypes = [
  'wedding',
  'birthday',
  'conference',
  'baptism',
  'baby_shower',
  'graduation',
  'engagement',
  'religious',
  'other',
] as const;

const venueSchema = z.object({
  ceremony: boundedText(40),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  name: boundedText(120).optional(),
  address: boundedText(300).optional(),
  gpsUrl: z.string().url().max(500).optional().or(z.literal('')),
});

export const acquisitionAnswersSchema = z.object({
  eventType: z.enum(eventTypes).optional(),
  weddingSchedule: weddingScheduleSchema.optional(),
  planningGoal: z.enum(['organize', 'create', 'help']).optional(),
  dateMode: z.enum(['exact', 'period', 'unknown']).optional(),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  eventPeriod: boundedText(80).optional(),
  city: boundedText(100).optional(),
  cityUnknown: z.boolean().optional(),
  budgetStatus: z.enum(['defined', 'in_progress', 'not_defined']).optional(),
  venueStatus: z.enum(['reserved', 'searching', 'not_selected', 'shortlisted']).optional(),
  venueAddress: boundedText(300).optional(),
  providerStatus: z.enum(['all_reserved', 'some_reserved', 'not_reserved', 'not_needed']).optional(),
  guestListStatus: z.enum(['ready', 'in_progress', 'not_started']).optional(),
  seatingStatus: z.enum(['assigned', 'in_progress', 'not_started', 'not_needed']).optional(),
  planningInterest: z.boolean().optional(),
  invitationSendTiming: z.enum(['this_week', 'two_to_four_weeks', 'one_to_three_months', 'later', 'undecided']).optional(),
  guestListPreparation: z.enum(['not_started', 'few_names', 'almost_complete', 'complete_with_phones']).optional(),
  listFinalizationTiming: z.enum(['this_week', 'this_month', 'two_to_three_months', 'no_date']).optional(),
  guestTableOrganization: z.enum(['yes', 'later', 'no']).optional(),
  eventTiming: z.enum(['under_month', 'one_to_three_months', 'three_to_six_months', 'over_six_months']).optional(),
  quantityBand: z.enum(['under_50', '50_100', '100_150', '150_200', '200_250', '250_300', 'over_300']).optional(),
  organizer: z.enum(['self', 'family', 'planner']).optional(),
  invitationMethod: z.enum(['paper', 'whatsapp', 'not_yet', 'undecided']).optional(),
  rsvpMethod: z.enum(['notebook', 'calls', 'no_follow_up', 'whatsapp', 'undecided']).optional(),
  outOfTownGuests: z.boolean().optional(),
  biggestConcern: z.enum(['guest_list', 'confirmations', 'seating', 'budget']).optional(),
  quantityMode: z.enum(['exact', 'people', 'range', 'unknown']).optional(),
  quantity: invitationCount.optional(),
  people: invitationCount.optional(),
  couples: z.number().int().min(0).max(MAX_ACQUISITION_INVITATIONS).nullable().optional(),
  couplesUnknown: z.boolean().optional(),
  quantityMin: invitationCount.optional(),
  quantityMax: invitationCount.optional(),
  startTiming: z.enum(['now', 'soon', 'later', 'information']).optional(),
  ceremonies: z.array(z.enum(['customary', 'civil', 'religious', 'reception'])).max(4).optional(),
  venues: z.array(venueSchema).max(5).optional(),
  model: z.enum(['ecran', 'fairepart', 'photos', 'advise']).optional(),
  colors: boundedText(120).optional(),
  age: z.number().int().min(1).max(120).optional(),
  eventTheme: boundedText(160).optional(),
  organization: boundedText(160).optional(),
  speakers: boundedText(1000).optional(),
  photoNotes: boundedText(1000).optional(),
  invitationText: boundedText(3000).optional(),
  program: boundedText(3000).optional(),
  dressCode: boundedText(300).optional(),
  drinks: boundedText(1000).optional(),
  music: boundedText(300).optional(),
  rsvpDeadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  guestListPlan: z.enum(['ready', 'later', 'not_needed']).optional(),
  guestNotes: boundedText(1000).optional(),
  notes: boundedText(2000).optional(),
  displayNames: boundedText(160).optional(),
  brideFirstName: boundedText(70).optional(),
  groomFirstName: boundedText(70).optional(),
  namesOrder: z.enum(['bride_first', 'groom_first']).optional(),
  preferredContactDate: z.string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((value) => {
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    })
    .optional(),
  preferredContactTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional(),
  skippedSteps: z.array(boundedText(40)).max(40).optional(),
}).strict();

export const acquisitionSubmissionSchema = z.object({
  idempotencyKey: z.string().uuid(),
  mode: z.enum(['quick', 'full']),
  answers: acquisitionAnswersSchema,
  contact: z.object({
    name: z.string().trim().min(1).max(100),
    phone: z.string().trim().min(8).max(30),
    consent: z.literal(true),
  }).strict(),
  utm: z.object({
    source: boundedText(100).optional(),
    medium: boundedText(100).optional(),
    campaign: boundedText(120).optional(),
    content: boundedText(120).optional(),
    term: boundedText(120).optional(),
  }).strict(),
  website: z.string().max(0).optional(),
}).strict();

export type AcquisitionAnswers = z.infer<typeof acquisitionAnswersSchema>;
export type AcquisitionSubmission = z.infer<typeof acquisitionSubmissionSchema>;

const QUICK_ANSWER_KEYS = [
  'eventType', 'dateMode', 'eventDate', 'eventPeriod', 'city', 'cityUnknown', 'quantityMode', 'quantity',
  'people', 'couples', 'couplesUnknown', 'quantityMin', 'quantityMax', 'startTiming',
  'preferredContactDate', 'preferredContactTime',
  'invitationSendTiming', 'guestListPreparation', 'listFinalizationTiming', 'guestTableOrganization',
  'eventTiming', 'quantityBand', 'organizer', 'invitationMethod', 'rsvpMethod', 'outOfTownGuests',
  'biggestConcern', 'budgetStatus', 'venueStatus', 'providerStatus', 'guestListStatus', 'seatingStatus',
  'planningInterest', 'weddingSchedule', 'planningGoal',
] as const;

const STEP_ANSWER_KEYS: Record<string, readonly (keyof AcquisitionAnswers)[]> = {
  event: ['eventType'],
  date: ['dateMode', 'eventDate', 'eventPeriod'],
  city: ['city', 'cityUnknown'],
  quantity: ['quantityMode', 'quantity', 'quantityBand', 'people', 'couples', 'couplesUnknown', 'quantityMin', 'quantityMax'],
  start: ['startTiming'],
  ceremonies: ['ceremonies', 'weddingSchedule'],
  venues: ['venues'],
  preparations: ['budgetStatus', 'venueStatus', 'venueAddress', 'providerStatus'],
  guestPreparation: ['guestListStatus', 'seatingStatus'],
  budgetStatus: ['budgetStatus'],
  venueStatus: ['venueStatus'],
  providerStatus: ['providerStatus'],
  guestListStatus: ['guestListStatus'],
  seatingStatus: ['seatingStatus'],
  planning: ['planningInterest'],
  timing: ['eventTiming'],
  invitationSendTiming: ['invitationSendTiming'],
  guestListPreparation: ['guestListPreparation'],
  listFinalizationTiming: ['listFinalizationTiming'],
  guestTableOrganization: ['guestTableOrganization'],
  organizer: ['organizer'],
  invitationMethod: ['invitationMethod'],
  rsvpMethod: ['rsvpMethod'],
  outOfTownGuests: ['outOfTownGuests'],
  biggestConcern: ['biggestConcern'],
  specific: ['age', 'eventTheme', 'organization', 'speakers'],
  style: ['model', 'colors', 'displayNames', 'brideFirstName', 'groomFirstName', 'namesOrder', 'invitationText'],
  eventDetails: ['program', 'dressCode', 'drinks', 'music'],
  guestDetails: ['rsvpDeadline', 'guestListPlan', 'guestNotes', 'notes'],
  photos: ['photoNotes'],
  message: ['invitationText'],
  program: ['program'],
  dress: ['dressCode'],
  drinks: ['drinks'],
  music: ['music'],
  rsvp: ['rsvpDeadline'],
  guests: ['guestListPlan', 'guestNotes'],
  notes: ['notes'],
};

export function activeAcquisitionAnswers(
  answers: AcquisitionAnswers,
  mode: 'quick' | 'full',
): AcquisitionAnswers {
  const active = { ...answers };
  const allowed = new Set<keyof AcquisitionAnswers>(mode === 'quick'
    ? QUICK_ANSWER_KEYS
    : Object.keys(active) as (keyof AcquisitionAnswers)[]);

  for (const [step, keys] of Object.entries(STEP_ANSWER_KEYS)) {
    if (answers.skippedSteps?.includes(step)) {
      keys.forEach((key) => delete active[key]);
    }
  }

  for (const key of Object.keys(active) as (keyof AcquisitionAnswers)[]) {
    if (key !== 'skippedSteps' && !allowed.has(key)) delete active[key];
  }

  if (active.dateMode === 'exact') delete active.eventPeriod;
  else if (active.dateMode === 'period') delete active.eventDate;
  else if (active.dateMode === 'unknown') {
    delete active.eventDate;
    delete active.eventPeriod;
  } else {
    delete active.eventDate;
    delete active.eventPeriod;
  }
  if (active.cityUnknown) delete active.city;

  switch (active.quantityMode) {
    case 'exact':
      delete active.people;
      delete active.couples;
      delete active.couplesUnknown;
      delete active.quantityMin;
      delete active.quantityMax;
      break;
    case 'people':
      delete active.quantity;
      delete active.quantityMin;
      delete active.quantityMax;
      break;
    case 'range':
      delete active.quantity;
      delete active.people;
      delete active.couples;
      delete active.couplesUnknown;
      break;
    default:
      delete active.quantity;
      delete active.people;
      delete active.couples;
      delete active.couplesUnknown;
      delete active.quantityMin;
      delete active.quantityMax;
  }

  if (active.weddingSchedule && active.venues) {
    active.venues = active.venues.flatMap((venue) => {
      const ceremony = active.weddingSchedule?.find((item) => item.ceremony === venue.ceremony);
      if (!ceremony) return [];
      const { date: _date, ...details } = venue;
      void _date;
      return [{ ...details, ...(ceremony.date ? { date: ceremony.date } : {}) }];
    });
  }
  if (mode === 'quick') return active;
  if (active.brideFirstName !== undefined || active.groomFirstName !== undefined) {
    active.displayNames = weddingDisplayNames(active.brideFirstName, active.groomFirstName, active.namesOrder);
  }
  if (active.eventType !== 'wedding') delete active.ceremonies;
  if (active.eventType !== 'birthday') {
    delete active.age;
    delete active.eventTheme;
  }
  if (active.eventType !== 'conference') {
    delete active.organization;
    delete active.speakers;
  }
  const allowedCeremonies = new Set(
    active.eventType === 'wedding' && (active.weddingSchedule?.length || active.ceremonies?.length)
      ? active.weddingSchedule?.map((item) => item.ceremony) || active.ceremonies!
      : ['principal'],
  );
  if (active.venues) active.venues = active.venues.filter((venue) => allowedCeremonies.has(venue.ceremony));
  return active;
}

export function quantityInputFromAnswers(answers: AcquisitionAnswers) {
  if (answers.skippedSteps?.includes('quantity')) return { mode: 'unknown' as const };
  switch (answers.quantityMode) {
    case 'exact':
      return answers.quantity === undefined
        ? { mode: 'unknown' as const }
        : { mode: 'exact' as const, quantity: answers.quantity, ...(answers.quantityBand ? { provisional: true } : {}) };
    case 'people':
      return answers.people === undefined
        ? { mode: 'unknown' as const }
        : {
            mode: 'people' as const,
            people: answers.people,
            couples: answers.couplesUnknown ? null : answers.couples,
          };
    case 'range':
      return answers.quantityMin === undefined || answers.quantityMax === undefined
        ? { mode: 'unknown' as const }
        : { mode: 'range' as const, min: answers.quantityMin, max: answers.quantityMax };
    default:
      return { mode: 'unknown' as const };
  }
}

const LOCAL_DRAFT_KEYS = [
  'eventType', 'dateMode', 'eventDate', 'quantityMode', 'quantity', 'people',
  'couples', 'couplesUnknown', 'quantityMin', 'quantityMax', 'skippedSteps',
  'eventTiming', 'quantityBand', 'organizer', 'invitationMethod', 'rsvpMethod',
  'outOfTownGuests', 'biggestConcern', 'budgetStatus', 'venueStatus', 'providerStatus',
  'guestListStatus', 'seatingStatus', 'invitationSendTiming', 'guestListPreparation',
  'listFinalizationTiming', 'guestTableOrganization',
  'planningInterest', 'weddingSchedule', 'planningGoal',
] as const;

export function answersForLocalDraft(answers: AcquisitionAnswers): Partial<AcquisitionAnswers> {
  return Object.fromEntries(
    LOCAL_DRAFT_KEYS.flatMap((key) => answers[key] === undefined ? [] : [[key, answers[key]]]),
  ) as Partial<AcquisitionAnswers>;
}
