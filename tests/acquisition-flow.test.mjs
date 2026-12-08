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
