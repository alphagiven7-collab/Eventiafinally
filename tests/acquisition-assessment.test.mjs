import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (loadedModule, filename) => {
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  loadedModule._compile(output, filename);
};
const { getAcquisitionAssessment } = require('../src/lib/acquisition/assessment.ts');

test('a nearby wedding combines incomplete list, family, channel and travel needs in the invitation priority', () => {
  const assessment = getAcquisitionAssessment({
    eventTiming: 'one_to_three_months', quantityBand: '50_100', quantityMode: 'exact', quantity: 100,
    organizer: 'family', invitationMethod: 'whatsapp', rsvpMethod: 'undecided', outOfTownGuests: true,
    biggestConcern: 'guest_list', budgetStatus: 'defined', venueStatus: 'reserved',
    providerStatus: 'some_reserved', guestListStatus: 'in_progress', seatingStatus: 'not_started',
  });
  assert.equal(assessment.direction, 'invitation');
  assert.deepEqual(assessment.context, ['Mariage · 1 à 3 mois', '50 à 100 invitations']);
  assert.deepEqual(assessment.ready, ['Budget fixé', 'Lieu réservé']);
  assert.deepEqual(assessment.open, ['Prestataires à compléter', 'Liste d’invités à compléter', 'Plan de table à préparer']);
  assert.match(assessment.priority, /liste d’invités en famille/);
  assert.match(assessment.priority, /adresse au message WhatsApp/);
  assert.match(assessment.priority, /comment répondre/);
  assert.equal(assessment.details.length, 12);
  assert.equal(assessment.details.find(({ label }) => label === 'Suivi des réponses').value, 'À décider');
});

test('planning is suggested only when a later wedding has two actual tasks and no near-term intention', () => {
  const answers = { eventTiming: 'over_six_months', budgetStatus: 'not_defined', venueStatus: 'shortlisted', providerStatus: 'not_needed', seatingStatus: 'not_needed' };
  const assessment = getAcquisitionAssessment(answers);
  assert.equal(assessment.direction, 'planning');
  assert.deepEqual(assessment.open, ['Budget à définir', 'Lieu à réserver']);
  assert.match(assessment.priority, /enveloppe/);
  assert.equal(getAcquisitionAssessment({ ...answers, startTiming: 'soon' }).direction, 'invitation');
  assert.equal(getAcquisitionAssessment({ ...answers, venueStatus: 'reserved' }).direction, 'invitation');
  assert.equal(getAcquisitionAssessment({ ...answers, eventTiming: 'under_month' }).direction, 'invitation');
});

test('preparation statuses passed individually and as a group do not trigger planning or advice', () => {
  const assessment = getAcquisitionAssessment({
    eventTiming: 'over_six_months', budgetStatus: 'not_defined', venueStatus: 'shortlisted',
    providerStatus: 'not_needed', guestListStatus: 'not_started', seatingStatus: 'assigned',
    quantityMode: 'exact', quantity: 120, quantityBand: '100_150',
    skippedSteps: ['timing', 'preparations', 'guestListStatus', 'quantity'],
  });
  assert.equal(assessment.direction, 'neutral');
  assert.deepEqual(assessment.open, []);
  assert.deepEqual(assessment.context, []);
  assert.deepEqual(assessment.ready, ['Plan de table prêt']);
  assert.deepEqual(assessment.details.slice(0, 11).map(({ value }) => value), Array(11).fill('À préciser'));
});

test('a shortlisted venue is actionable while historic searching does not imply a venue already found', () => {
  const answers = { eventTiming: 'over_six_months', venueStatus: 'shortlisted', providerStatus: 'some_reserved' };
  const assessment = getAcquisitionAssessment(answers);
  assert.match(assessment.priority, /disponibilité du lieu repéré/);
  assert.ok(assessment.details.some(({ value }) => value === 'Lieu repéré, pas encore réservé'));
  const historic = getAcquisitionAssessment({ ...answers, venueStatus: 'searching' });
  assert.ok(historic.details.some(({ value }) => value === 'Recherche en cours'));
});

test('undecided channel and follow-up are not organization gaps, and no address is suggested before reservation', () => {
  const assessment = getAcquisitionAssessment({
    eventTiming: 'three_to_six_months', quantityMode: 'exact', quantity: 65,
    venueStatus: 'shortlisted', invitationMethod: 'undecided', rsvpMethod: 'undecided', outOfTownGuests: true,
  });
  assert.equal(assessment.direction, 'invitation');
  assert.deepEqual(assessment.context, ['Mariage · 3 à 6 mois', '65 invitations']);
  assert.deepEqual(assessment.open, ['Lieu à réserver']);
  assert.match(assessment.priority, /^Confirmez le lieu/);
});
