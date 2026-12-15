import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  module._compile(transpiled, filename);
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schema = require(resolve(root, 'src/lib/acquisition/schema.ts'));
const { normalizeAcquisitionPhone } = require(resolve(root, 'src/lib/acquisition/phone.ts'));
const { preparationPriorities, scorePreparation } = require(resolve(root, 'src/lib/acquisition/readiness.ts'));
const { acquisitionDraft, restoreAcquisitionDraft, ACQUISITION_DRAFT_LIFETIME } = require(resolve(root, 'src/lib/acquisition/draft.ts'));

test('a recovered evaluation survives repeated reloads at the contact screen', () => {
  const answers = { eventTiming: 'one_to_three_months', quantityBand: '50_100', quantityMode: 'exact', quantity: 100 };
  let draft = acquisitionDraft({ reference: 'EVT-ABCDEF12', stage: 'checklist', questionIndex: 6, answers }, 1_000);
  for (let reload = 0; reload < 3; reload += 1) {
    const restored = restoreAcquisitionDraft(JSON.stringify(draft), 7, 2_000 + reload);
    assert.equal(restored.stage, 'checklist');
    assert.deepEqual(restored.answers, answers);
    draft = acquisitionDraft(restored, 3_000 + reload);
  }
});

test('legacy contact-stage drafts retain their answers and resume position', () => {
  const draft = restoreAcquisitionDraft(JSON.stringify({
    reference: 'EVT-ABCDEF12', stage: 'contact', questionIndex: 3,
    answers: { organizer: 'family' },
  }), 7, 1_000);
  assert.equal(draft.stage, 'questions');
  assert.equal(draft.questionIndex, 3);
  assert.equal(draft.answers.organizer, 'family');
});

test('local drafts expire and reject corrupt or completed state', () => {
  const draft = acquisitionDraft({ reference: 'EVT-ABCDEF12', stage: 'questions', questionIndex: 1, answers: {} }, 1_000);
  assert.equal(restoreAcquisitionDraft(JSON.stringify(draft), 7, 1_000 + ACQUISITION_DRAFT_LIFETIME), null);
  assert.equal(restoreAcquisitionDraft('{broken', 7), null);
  assert.equal(restoreAcquisitionDraft(JSON.stringify({ ...draft, stage: 'complete' }), 7, 1_000), null);
});

test('local draft serialization strips free text and personal event details', () => {
  const draft = acquisitionDraft({ reference: 'EVT-ABCDEF12', stage: 'questions', questionIndex: 99,
    answers: {
      organizer: 'family', displayNames: 'Private names', notes: 'Private details',
      city: 'Private city', venueAddress: 'Private address', program: 'Private program',
      couplePhotosReady: 'yes', firstVersionTiming: 'within_week',
    },
  }, 1_000);
  assert.deepEqual(draft.answers, { organizer: 'family' });
  assert.equal(restoreAcquisitionDraft(JSON.stringify(draft), 7, 2_000).questionIndex, 6);
});

test('an invitation band keeps its representative amount provisional', () => {
  assert.deepEqual(schema.quantityInputFromAnswers({ quantityMode: 'exact', quantity: 350, quantityBand: 'over_300' }),
    { mode: 'exact', quantity: 350, provisional: true });
});

test('quick requests remove complete-only and skipped answers', () => {
  const brief = schema.activeAcquisitionAnswers({
    eventType: 'wedding',
    dateMode: 'exact',
    eventDate: '2027-05-01',
    city: 'Kinshasa',
    quantityMode: 'people',
    people: 250,
    couples: 90,
    model: 'photos',
    invitationText: 'Private draft text',
    skippedSteps: ['city'],
  }, 'quick');

  assert.equal(brief.city, undefined);
  assert.equal(brief.quantity, undefined);
  assert.equal(brief.model, undefined);
  assert.equal(brief.invitationText, undefined);
  assert.deepEqual(brief.skippedSteps, ['city']);
});

test('quick requests retain the focused invitation, list and table answers', () => {
  const parsed = schema.acquisitionAnswersSchema.safeParse({
    invitationSendTiming: 'two_to_four_weeks',
    quantityMode: 'exact',
    quantity: 150,
    quantityBand: '100_150',
    guestListPreparation: 'almost_complete',
    listFinalizationTiming: 'this_month',
    guestTableOrganization: 'yes',
  });
  assert.equal(parsed.success, true);

  const brief = schema.activeAcquisitionAnswers(parsed.data, 'quick');
  assert.equal(brief.invitationSendTiming, 'two_to_four_weeks');
  assert.equal(brief.guestListPreparation, 'almost_complete');
  assert.equal(brief.listFinalizationTiming, 'this_month');
  assert.equal(brief.guestTableOrganization, 'yes');
});

test('quick order requests retain order details but remove wedding-only answers for other events', () => {
  const parsed = schema.acquisitionAnswersSchema.safeParse({
    eventType: 'wedding',
    dateMode: 'exact',
    eventDate: '2027-05-01',
    venueAddress: 'Kinshasa',
    ceremonies: ['civil', 'religious'],
    displayNames: 'Aline et David',
    program: 'Cérémonie à 14 h',
    firstVersionTiming: 'within_week',
    couplePhotosReady: 'not_yet',
  });
  assert.equal(parsed.success, true);
  const brief = schema.activeAcquisitionAnswers(parsed.data, 'quick');
  assert.equal(brief.eventDate, '2027-05-01');
  assert.deepEqual(brief.ceremonies, ['civil', 'religious']);
  assert.equal(brief.displayNames, 'Aline et David');
  assert.equal(brief.program, 'Cérémonie à 14 h');
  assert.equal(brief.firstVersionTiming, 'within_week');
  assert.equal(brief.couplePhotosReady, 'not_yet');

  const otherEvent = schema.activeAcquisitionAnswers({
    eventType: 'birthday',
    couplePhotosReady: 'yes',
  }, 'quick');
  assert.equal(otherEvent.couplePhotosReady, undefined);
});

test('current quantity mode filters stale values from earlier selections', () => {
  const brief = schema.activeAcquisitionAnswers({
    quantityMode: 'people',
    quantity: 100,
    people: 250,
    couples: 90,
    quantityMin: 50,
    quantityMax: 300,
  }, 'full');

  assert.equal(brief.people, 250);
  assert.equal(brief.couples, 90);
  assert.equal(brief.quantity, undefined);
  assert.equal(brief.quantityMin, undefined);
  assert.equal(brief.quantityMax, undefined);
});

test('skipping grouped design and event detail sections removes their answers', () => {
  const brief = schema.activeAcquisitionAnswers({
    model: 'fairepart',
    colors: 'mauve et crème',
    displayNames: 'Aline et Marc',
    invitationText: 'Bienvenue à notre mariage',
    program: 'Cérémonie à 15 h',
    dressCode: 'Tenue élégante',
    drinks: 'Jus et eau',
    music: 'Jazz',
    rsvpDeadline: '2027-05-01',
    guestListPlan: 'later',
    guestNotes: 'Tables à prévoir',
    notes: 'Accès PMR',
    skippedSteps: ['style', 'eventDetails', 'guestDetails'],
  }, 'full');

  for (const key of [
    'model', 'colors', 'displayNames', 'invitationText',
    'program', 'dressCode', 'drinks', 'music',
    'rsvpDeadline', 'guestListPlan', 'guestNotes', 'notes',
  ]) {
    assert.equal(brief[key], undefined, `${key} should be removed when its section is skipped`);
  }
});

test('full requests accept the preparation-readiness answers', () => {
  const parsed = schema.acquisitionAnswersSchema.safeParse({
    budgetStatus: 'in_progress',
    venueStatus: 'reserved',
    venueAddress: '12 avenue de la Paix, Kinshasa',
    providerStatus: 'some_reserved',
    guestListStatus: 'ready',
    seatingStatus: 'in_progress',
  });

  assert.equal(parsed.success, true);
  const brief = schema.activeAcquisitionAnswers(parsed.data, 'full');
  assert.equal(brief.budgetStatus, 'in_progress');
  assert.equal(brief.venueStatus, 'reserved');
  assert.equal(brief.venueAddress, '12 avenue de la Paix, Kinshasa');
  assert.equal(brief.providerStatus, 'some_reserved');
  assert.equal(brief.guestListStatus, 'ready');
  assert.equal(brief.seatingStatus, 'in_progress');
});

test('skipping preparation sections removes every answer in those sections', () => {
  const brief = schema.activeAcquisitionAnswers({
    budgetStatus: 'defined',
    venueStatus: 'reserved',
    venueAddress: '12 avenue de la Paix, Kinshasa',
    providerStatus: 'all_reserved',
    guestListStatus: 'ready',
    seatingStatus: 'assigned',
    skippedSteps: ['preparations', 'guestPreparation'],
  }, 'full');

  for (const key of [
    'budgetStatus', 'venueStatus', 'venueAddress', 'providerStatus',
    'guestListStatus', 'seatingStatus',
  ]) {
    assert.equal(brief[key], undefined, `${key} should be removed when its section is skipped`);
  }
});

test('quick requests keep valid preferred contact date and time', () => {
  const parsed = schema.acquisitionAnswersSchema.safeParse({
    preferredContactDate: '2027-06-12',
    preferredContactTime: '16:30',
  });
  assert.equal(parsed.success, true);

  const brief = schema.activeAcquisitionAnswers(parsed.data, 'quick');
  assert.equal(brief.preferredContactDate, '2027-06-12');
  assert.equal(brief.preferredContactTime, '16:30');
});

test('preferred contact date and time reject invalid values', () => {
  assert.equal(schema.acquisitionAnswersSchema.safeParse({
    preferredContactDate: '2027-02-31',
    preferredContactTime: '25:70',
  }).success, false);
});

test('answers for unrelated event types are excluded from the active brief', () => {
  const brief = schema.activeAcquisitionAnswers({
    eventType: 'birthday',
    ceremonies: ['civil'],
    venues: [
      { ceremony: 'civil', name: 'Old venue' },
      { ceremony: 'principal', name: 'Birthday venue' },
    ],
    organization: 'Old conference',
    age: 30,
  }, 'full');

  assert.equal(brief.ceremonies, undefined);
  assert.equal(brief.organization, undefined);
  assert.equal(brief.age, 30);
  assert.deepEqual(brief.venues, [{ ceremony: 'principal', name: 'Birthday venue' }]);
});

test('local recovery keeps only the non-sensitive allowlist', () => {
  const draft = schema.answersForLocalDraft({
    eventType: 'wedding',
    eventDate: '2027-05-01',
    city: 'Kinshasa',
    quantityMode: 'exact',
    quantity: 100,
    displayNames: 'Names to print',
    invitationText: 'Private free text',
    skippedSteps: ['city'],
  });

  assert.deepEqual(Object.keys(draft).sort(), ['eventDate', 'eventType', 'quantity', 'quantityMode', 'skippedSteps']);
  assert.equal('city' in draft, false);
  assert.equal('displayNames' in draft, false);
  assert.equal('invitationText' in draft, false);
});

test('normalizes common DRC phone formats without accepting ambiguous values', () => {
  assert.equal(normalizeAcquisitionPhone('+243 845 370 370'), '+243845370370');
  assert.equal(normalizeAcquisitionPhone('0845 370 370'), '+243845370370');
  assert.equal(normalizeAcquisitionPhone('845370370'), '+243845370370');
  assert.equal(normalizeAcquisitionPhone('+33 6 12 34 56 78'), '+33612345678');
  assert.equal(normalizeAcquisitionPhone('0845'), null);
});

test('scores preparation states with half credit for work in progress', () => {
  assert.equal(scorePreparation({
    budgetStatus: 'defined',
    venueStatus: 'searching',
    providerStatus: 'some_reserved',
    guestListStatus: 'in_progress',
    seatingStatus: 'not_started',
  }), 50);
  assert.equal(scorePreparation({
    budgetStatus: 'defined',
    venueStatus: 'reserved',
    providerStatus: 'all_reserved',
    guestListStatus: 'ready',
    seatingStatus: 'assigned',
  }), 100);
  assert.equal(scorePreparation({}), 0);
});

test('shows at most three unanswered organization priorities', () => {
  assert.deepEqual(preparationPriorities({
    invitationMethod: 'not_yet',
    rsvpMethod: 'no_follow_up',
    budgetStatus: 'not_defined',
    venueStatus: 'not_selected',
    providerStatus: 'not_reserved',
  }), [
    'Préparer et envoyer les invitations.',
    'Mettre en place le suivi des confirmations.',
    'Définir un budget prévisionnel.',
  ]);
});

test('accepts and retains the new assessment answers in quick submissions', () => {
  const parsed = schema.acquisitionAnswersSchema.safeParse({
    eventTiming: 'one_to_three_months',
    quantityBand: 'over_300',
    quantityMode: 'exact',
    quantity: 350,
    organizer: 'planner',
    invitationMethod: 'not_yet',
    rsvpMethod: 'no_follow_up',
    outOfTownGuests: true,
    biggestConcern: 'confirmations',
  });
  assert.equal(parsed.success, true);
  const brief = schema.activeAcquisitionAnswers(parsed.data, 'quick');
  assert.equal(brief.quantity, 350);
  assert.equal(brief.invitationMethod, 'not_yet');
  assert.equal(brief.outOfTownGuests, true);
});
