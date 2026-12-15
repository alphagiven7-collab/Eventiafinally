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

test('adapts the recommendation to invitation urgency and list readiness', () => {
  const assessment = getAcquisitionAssessment({
    invitationSendTiming: 'this_week',
    quantityBand: '150_200',
    quantityMode: 'exact',
    quantity: 200,
    guestListPreparation: 'almost_complete',
    listFinalizationTiming: 'this_week',
    guestTableOrganization: 'yes',
  });

  assert.deepEqual(assessment.context, ['Dans la semaine', '150 à 200 invitations']);
  assert.match(assessment.priority, /Vous voulez envoyer bientôt/);
  assert.match(assessment.priority, /Regrouper les invités et les tables au même endroit/);
  assert.deepEqual(assessment.details.map(({ label }) => label), [
    'Délai souhaité pour envoyer',
    'Nombre d’invitations',
    'État de la liste d’invités',
    'Délai pour finaliser la liste',
    'Liste et tables au même endroit',
  ]);
  assert.equal(assessment.details[2].value, 'Presque complète');
});

test('recommends setting a list deadline when neither sending nor finalization is planned', () => {
  const assessment = getAcquisitionAssessment({
    invitationSendTiming: 'undecided',
    guestListPreparation: 'not_started',
    listFinalizationTiming: 'no_date',
    guestTableOrganization: 'later',
  });

  assert.match(assessment.priority, /Rassemblez les noms et les numéros/);
  assert.match(assessment.priority, /ajouter les tables plus tard/);
});

test('does not present skipped questionnaire answers in the assessment', () => {
  const assessment = getAcquisitionAssessment({
    invitationSendTiming: 'this_week',
    guestListPreparation: 'few_names',
    listFinalizationTiming: 'this_month',
    guestTableOrganization: 'yes',
    skippedSteps: ['invitationSendTiming', 'guestListPreparation', 'listFinalizationTiming', 'guestTableOrganization', 'quantity'],
  });

  assert.deepEqual(assessment.context, []);
  assert.deepEqual(assessment.details.map(({ value }) => value), Array(5).fill('À préciser'));
});
