import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = ts.transpileModule(readFileSync(new URL('../src/lib/polyfills.ts', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

function browserWithoutModernApis() {
  let randomCalls = 0;
  const context = createContext({
    window: {},
    crypto: {
      getRandomValues(bytes) {
        randomCalls++;
        for (let index = 0; index < bytes.length; index++) bytes[index] = index;
        return bytes;
      },
    },
  });
  runInContext('Promise.any = undefined; AggregateError = undefined; Math.random = () => { throw new Error("Insecure randomness"); };', context);
  runInContext(source, context);
  return { context, randomCalls: () => randomCalls };
}

test('the UUID fallback uses cryptographic bytes and preserves UUID v4 bits', () => {
  const browser = browserWithoutModernApis();
  assert.equal(runInContext('crypto.randomUUID()', browser.context), '00010203-0405-4607-8809-0a0b0c0d0e0f');
  assert.equal(browser.randomCalls(), 1);
});

test('Promise.any waits for a pending promise when a later array entry rejects first', async () => {
  const { context } = browserWithoutModernApis();
  const outcome = runInContext('Promise.any([new Promise((resolve) => { globalThis.fulfill = resolve; }), Promise.reject("second")]).then((value) => ({ value }), (error) => ({ error }))', context);
  await Promise.resolve();
  await Promise.resolve();
  context.fulfill('available');
  assert.equal((await outcome).value, 'available');
});

test('Promise.any reports all failures in input order and rejects an empty input', async () => {
  const { context } = browserWithoutModernApis();
  const failure = await runInContext('Promise.any([Promise.reject("first"), Promise.reject("second")]).catch((error) => error)', context);
  assert.equal(failure.name, 'AggregateError');
  assert.deepEqual(Array.from(failure.errors), ['first', 'second']);
  const empty = await runInContext('Promise.any([]).catch((error) => error)', context);
  assert.equal(empty.name, 'AggregateError');
  assert.deepEqual(Array.from(empty.errors), []);
});
