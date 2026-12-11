import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const originalRequire = module.require.bind(module);
  module.require = (name) => originalRequire(name.startsWith('@/') ? resolve(root, 'src', name.slice(2)) : name);
  const source = readFileSync(filename, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  module._compile(transpiled, filename);
};
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const schema = require(resolve(root, 'src/lib/acquisition/schema.ts'));
const { acquisitionDraft, restoreAcquisitionDraft } = require(resolve(root, 'src/lib/acquisition/draft.ts'));
const { acquisitionBriefLabels, formatAcquisitionBriefValue } = require(resolve(root, 'src/lib/acquisition/admin-presentation.ts'));

function submission(answers = {}) {
  return {
    idempotencyKey: '50000000-0000-4000-8000-000000000001',
    mode: 'quick',
    answers,
    contact: { name: 'Prospect test', phone: '+243990000004', consent: true },
    utm: {},
  };
}

test('both explicit planning choices survive the strict payload and active quick/full brief', () => {
  for (const planningInterest of [true, false]) {
    for (const mode of ['quick', 'full']) {
      const input = { ...submission({ planningInterest }), mode };
      const parsed = schema.acquisitionSubmissionSchema.parse(input);
      assert.equal(parsed.idempotencyKey, input.idempotencyKey);
      assert.equal(schema.activeAcquisitionAnswers(parsed.answers, mode).planningInterest, planningInterest);
    }
  }
});

test('an unanswered planning choice remains absent throughout the request and local draft', () => {
  const parsed = schema.acquisitionSubmissionSchema.parse(submission());
  const brief = schema.activeAcquisitionAnswers(parsed.answers, 'quick');
  assert.equal(Object.hasOwn(parsed.answers, 'planningInterest'), false);
  assert.equal(Object.hasOwn(brief, 'planningInterest'), false);
  assert.equal(Object.hasOwn(schema.answersForLocalDraft(brief), 'planningInterest'), false);
});

test('planning interest accepts only booleans without coercing null, strings or numbers', () => {
  for (const planningInterest of [null, 'true', 'false', 0, 1, {}, []]) {
    assert.equal(schema.acquisitionSubmissionSchema.safeParse(submission({ planningInterest })).success, false);
  }
});

test('adding planning interest leaves unknown payload fields and missing contact agreement invalid', () => {
  assert.equal(schema.acquisitionSubmissionSchema.safeParse({ ...submission({ planningInterest: true }), unexpectedField: true }).success, false);
  assert.equal(schema.acquisitionSubmissionSchema.safeParse(submission({ planningInterest: false, unexpectedField: true })).success, false);
  const input = submission({ planningInterest: true });
  assert.equal(schema.acquisitionSubmissionSchema.safeParse({ ...input, contact: { ...input.contact, consent: false } }).success, false);
});

test('the skipped planning group removes only its planning choice', () => {
  const brief = schema.activeAcquisitionAnswers({ planningInterest: true, organizer: 'family', skippedSteps: ['planning'] }, 'quick');
  assert.equal(Object.hasOwn(brief, 'planningInterest'), false);
  assert.equal(brief.organizer, 'family');
  assert.equal(schema.activeAcquisitionAnswers({ planningInterest: false, skippedSteps: ['guestPreparation'] }, 'quick').planningInterest, false);
});

test('local recovery preserves either planning choice while removing personal and free-text answers', () => {
  for (const planningInterest of [true, false]) {
    const draft = acquisitionDraft({
      reference: 'EVT-ABCDEF12', stage: 'checklist', questionIndex: 6,
      answers: { planningInterest, displayNames: 'Private names', notes: 'Private details', city: 'Private city' },
    }, 1_000);
    assert.deepEqual(draft.answers, { planningInterest });
    const restored = restoreAcquisitionDraft(JSON.stringify(draft), 7, 2_000);
    assert.equal(restored.answers.planningInterest, planningInterest);
  }
});

test('the admin label distinguishes interest, an explicit decline and an unanswered choice', () => {
  assert.equal(acquisitionBriefLabels.planningInterest, 'Intérêt pour l’outil de planification');
  assert.equal(formatAcquisitionBriefValue(true, 'planningInterest'), 'Oui');
  assert.equal(formatAcquisitionBriefValue(false, 'planningInterest'), 'Non');
  assert.equal(formatAcquisitionBriefValue(undefined, 'planningInterest'), '—');
});
