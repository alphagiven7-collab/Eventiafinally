import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const Module = require('node:module');
require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  module._compile(output, filename);
};
const pricingPath = resolve(dirname(fileURLToPath(import.meta.url)), '../src/lib/acquisition/pricing.ts');
const transpiled = ts.transpileModule(readFileSync(pricingPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const pricingModule = new Module(pricingPath);
pricingModule.filename = pricingPath;
pricingModule.paths = Module._nodeModulePaths(dirname(pricingPath));
pricingModule._compile(transpiled, pricingPath);
const { ACQUISITION_PRICE_VERSION, calculateAcquisitionEstimate } = pricingModule.exports;

test('applies the 25 percent discount only to invitations above 150', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'people', people: 250, couples: 90 });
  assert.equal(estimate.quantityMin, 160);
  assert.equal(estimate.totalMinCents, 6_300);
  assert.equal(estimate.provisional, false);
});

test('keeps zero couples distinct and counts every person as an invitation', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'people', people: 50, couples: 0 });
  assert.equal(estimate.quantityMin, 50);
  assert.equal(estimate.totalMinCents, 2_000);
  assert.equal(estimate.provisional, false);
});

test('marks an estimate provisional when couples are unknown', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'people', people: 100, couples: null });
  assert.equal(estimate.quantityMin, 100);
  assert.equal(estimate.totalMinCents, 4_000);
  assert.equal(estimate.provisional, true);
});

test('keeps unknown quantities without inventing a total', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'unknown' });
  assert.equal(estimate.quantityMin, null);
  assert.equal(estimate.totalMinCents, null);
  assert.equal(estimate.unitPriceCents, 40);
});

test('prices an invitation range at both boundaries', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'range', min: 50, max: 100 });
  assert.equal(estimate.totalMinCents, 2_000);
  assert.equal(estimate.totalMaxCents, 4_000);
  assert.equal(estimate.provisional, true);
});

test('rejects invalid counts and couples above half the people', () => {
  assert.equal(calculateAcquisitionEstimate({ mode: 'exact', quantity: 0 }), null);
  assert.equal(calculateAcquisitionEstimate({ mode: 'range', min: 100, max: 50 }), null);
  assert.equal(calculateAcquisitionEstimate({ mode: 'people', people: 5, couples: 3 }), null);
});

test('uses the single shared price version', () => {
  assert.equal(ACQUISITION_PRICE_VERSION, 'design-usd-0.40-tier-150-v1');
});

test('marks a band-based upper amount as indicative without changing its price', () => {
  const estimate = calculateAcquisitionEstimate({ mode: 'exact', quantity: 350, provisional: true });
  assert.equal(estimate.totalMaxCents, 12_000);
  assert.equal(estimate.provisional, true);
});

test('prices the upper value of each invitation band', () => {
  for (const [quantity, totalCents] of [[49, 1_960], [100, 4_000], [150, 6_000], [151, 6_030], [200, 7_500], [250, 9_000], [300, 10_500], [350, 12_000]]) {
    const estimate = calculateAcquisitionEstimate({ mode: 'exact', quantity });
    assert.equal(estimate.totalMaxCents, totalCents);
  }
});
