import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url),
  ts = require('typescript'),
  Module = require('node:module');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cache = new Map();
function load(path) {
  const filename = resolve(root, path);
  if (cache.has(filename)) return cache.get(filename).exports;
  const m = new Module(filename);
  m.filename = filename;
  m.paths = Module._nodeModulePaths(dirname(filename));
  cache.set(filename, m);
  m.require = (name) =>
    name.startsWith('@/')
      ? load(`src/${name.slice(2)}.ts`)
      : name.startsWith('.')
        ? load(resolve(dirname(filename), `${name}.ts`))
        : require(name);
  m._compile(
    ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    filename,
  );
  return m.exports;
}
const { salesConclusion, commercialMessage, customerOrderMessage } = load('src/lib/acquisition/sales.ts');
const base = {
  id: '10000000-0000-4000-8000-000000000001',
  brief: {
    quantityBand: '200_250',
    guestListPreparation: 'few_names',
    invitationSendTiming: 'two_to_four_weeks',
    weddingSchedule: [
      { ceremony: 'civil', date: '2027-05-10' },
      { ceremony: 'religious', date: null },
    ],
  },
  quantity_min: 250,
  quantity_max: 250,
  estimate_min_cents: 9000,
  estimate_max_cents: 9000,
  provisional: true,
  commercial_status: 'new',
};
test('every readiness concludes in a commercial action without blocking on a guest list', () => {
  assert.match(salesConclusion({ guestListPreparation: 'complete_with_phones' }).title, /liste est prête/);
  assert.match(salesConclusion({ guestListPreparation: 'few_names' }).title, /liste actuelle/);
  assert.match(salesConclusion({ guestListPreparation: 'not_started' }).title, /sans liste complète/);
  assert.equal(
    salesConclusion({ guestListPreparation: 'few_names' }).listLabel,
    'Compléter ma liste d’invités',
  );
  assert.equal(salesConclusion({}).listLabel, 'Organiser ma liste d’invités');
  assert.match(salesConclusion({ invitationSendTiming: 'this_week' }).timing, /quatre semaines/);
  assert.equal(salesConclusion({ invitationSendTiming: 'later' }).timing, '');
  assert.doesNotMatch(
    salesConclusion({ guestListPreparation: 'complete_with_phones', skippedSteps: ['guestListPreparation'] })
      .title,
    /liste est prête/,
  );
});
test('contact uses the stored estimate with explicit calculation base and dates, not current price memory', () => {
  const text = commercialMessage('Aline', base);
  assert.match(text, /90 \$/);
  assert.match(text, /250 invitations/);
  assert.match(text, /haut de la tranche/);
  assert.match(text, /2027-05-10/);
  assert.match(text, /date à préciser/);
  assert.match(text, /2 à 4 semaines/);
  assert.doesNotMatch(text, /envoyée|payé|accepté/);
  assert.match(
    commercialMessage('Aline', { ...base, estimate_min_cents: 7000, estimate_max_cents: 7000 }),
    /70 \$/,
  );
});
test('follow-up never invents a sent proposal or missing price', () => {
  assert.doesNotMatch(
    commercialMessage('Aline', base, 'followup'),
    /proposition que nous vous avons envoyée/,
  );
  assert.match(commercialMessage('Aline', base, 'followup', true), /proposition que nous vous avons envoyée/);
  const missing = {
    ...base,
    brief: {},
    quantity_min: null,
    quantity_max: null,
    estimate_min_cents: null,
    estimate_max_cents: null,
  };
  const text = commercialMessage('', missing);
  assert.doesNotMatch(text, /\$/);
  assert.match(text, /Quel nombre/);
});
test('order summary includes customer intent, estimate, reference, dates, no guest personal data', () => {
  const text = customerOrderMessage('EVT-1234ABCD', { ...base.brief, quantityMode: 'exact', quantity: 250 });
  assert.match(text, /commencer ma commande/);
  assert.match(text, /90 \$/);
  assert.match(text, /EVT-1234ABCD/);
  assert.match(text, /Quelques noms notés/);
  assert.match(customerOrderMessage('EVT-1234ABCD', {}), /quantité et recevoir une estimation/);
});
