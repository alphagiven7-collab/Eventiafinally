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
const { acquisitionScrollDelta } = require('../src/lib/acquisition/viewport.ts');

test('does not recenter a field that is already visible', () => {
  assert.equal(acquisitionScrollDelta({ top: 56, bottom: 720 }, { top: 350, bottom: 430 }), 0);
});

test('reveals the field and inline error when the keyboard reduces the form height', () => {
  const viewport = { top: 56, bottom: 320 };
  const field = { top: 290, bottom: 450 };
  const delta = acquisitionScrollDelta(viewport, field);
  assert.equal(delta, 146);
  assert.equal(acquisitionScrollDelta(viewport, { top: field.top - delta, bottom: field.bottom - delta }), 0);
});

test('scrolls back just enough when moving to an earlier field', () => {
  assert.equal(acquisitionScrollDelta({ top: 56, bottom: 320 }, { top: 30, bottom: 120 }), -42);
});

test('keeps the input at the top when its error cannot fit in a very short viewport', () => {
  assert.equal(acquisitionScrollDelta({ top: 56, bottom: 190 }, { top: 250, bottom: 450 }), 178);
});

test('does not jump again when the keyboard closes', () => {
  assert.equal(acquisitionScrollDelta({ top: 56, bottom: 720 }, { top: 144, bottom: 304 }), 0);
});
