import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const transpile = (filename) => ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
require.extensions['.ts'] = (module, filename) => module._compile(transpile(filename), filename);

const contract = require('../src/lib/meta/web.ts');
const browserSource = transpile(new URL('../src/lib/analytics/pixel.ts', import.meta.url));

function storage() {
  const entries = new Map();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: (key) => entries.delete(key),
  };
}

function browser({ path = '/demande', referrer = '', gpc = false, session = storage() } = {}) {
  const calls = [];
  const scripts = [];
  const cookies = new Map();
  const document = {
    referrer,
    get cookie() {
      return [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
    },
    set cookie(line) {
      const [pair, ...attributes] = line.split(';');
      const [key, value] = pair.split('=');
      if (attributes.some((attribute) => attribute.trim() === 'Max-Age=0')) cookies.delete(key);
      else cookies.set(key, value);
    },
    createElement: () => new EventTarget(),
    head: { appendChild: (script) => scripts.push(script) },
  };
  const window = {
    location: new URL(path, 'https://eventia.example'),
    crypto: { randomUUID },
    localStorage: storage(),
    sessionStorage: session,
    setTimeout,
  };
  const compiled = { exports: {} };
  runInNewContext(browserSource, {
    module: compiled, exports: compiled.exports,
    require: (specifier) => {
      assert.equal(specifier, '../meta/web');
      return contract;
    },
    URL, window, document, navigator: { globalPrivacyControl: gpc },
    fetch: async (endpoint, request) => {
      assert.equal(endpoint, '/api/meta/events');
      calls.push(JSON.parse(request.body));
      return { status: 202 };
    },
  });
  const client = compiled.exports;
  client.configureMetaPixel('1471853887824356');
  return {
    client, calls, scripts, cookies, window,
    async finishSdkLoad() {
      scripts[0].dispatchEvent(new Event('load'));
      await Promise.resolve();
    },
    pixelEvents: () => JSON.parse(JSON.stringify(window.fbq?.queue.filter(([command]) => command === 'track') ?? [])),
  };
}

test('commercial PageView and ViewContent use the same names and IDs on both channels and refresh does not count twice', async () => {
  const session = storage();
  const { client, calls, scripts, finishSdkLoad, pixelEvents } = browser({ path: '/pricing', session });
  client.trackMetaNavigation('/pricing');
  assert.equal(scripts.length, 0);
  assert.equal(calls.length, 0);
  client.setMetaConsent(true);
  client.trackMetaNavigation('/pricing');
  client.trackMetaNavigation('/pricing');
  assert.equal(scripts.length, 1);
  assert.equal(pixelEvents().length, 0);
  await finishSdkLoad();

  assert.deepEqual(calls.map(({ eventName }) => eventName), ['PageView', 'ViewContent']);
  assert.deepEqual(pixelEvents().map(([, eventName, , options]) => [eventName, options.eventID]),
    calls.map(({ eventName, eventId }) => [eventName, eventId]));

  const refreshed = browser({ path: '/pricing', session });
  refreshed.client.setMetaConsent(true);
  refreshed.client.trackMetaNavigation('/pricing');
  assert.equal(refreshed.calls.length, 0);
});

test('guest paths and GPC suppress both channels; unsafe commercial URLs use only the canonical server payload', () => {
  for (const setup of [{ path: '/e/famille?token=secret' }, { gpc: true }]) {
    const { client, scripts, calls, window } = browser(setup);
    client.setMetaConsent(true);
    client.trackMetaNavigation(window.location.pathname);
    client.trackMetaContact();
    assert.equal(scripts.length, 0);
    assert.equal(calls.length, 0);
  }

  for (const setup of [{ path: '/demande?email=personne@example.com' }, { referrer: 'https://eventia.example/e/famille?token=secret' }]) {
    const { client, scripts, calls } = browser(setup);
    client.setMetaConsent(true);
    client.trackMetaNavigation('/demande');
    assert.equal(scripts.length, 0);
    assert.equal(calls[0].path, '/demande');
    assert.deepEqual(Object.keys(calls[0]).sort(), ['eventId', 'eventName', 'path']);
  }
});

test('a Pixel event waiting for the SDK cannot read a subsequent private page', async () => {
  const { client, calls, window, finishSdkLoad, pixelEvents } = browser();
  client.setMetaConsent(true);
  client.trackMetaNavigation('/demande');
  window.location.href = 'https://eventia.example/e/famille?token=secret';
  client.trackMetaNavigation('/e/famille');
  await finishSdkLoad();
  assert.equal(calls.length, 1);
  assert.equal(pixelEvents().length, 0);
});

test('the saved Lead uses only its server ID, while refusal clears SDK cookies and blocks tracking', async () => {
  const { client, cookies, calls, finishSdkLoad, pixelEvents } = browser();
  client.setMetaConsent(true);
  await finishSdkLoad();
  client.trackPixel('Lead', {});
  client.trackPixel('Purchase', {});
  client.trackSavedMetaLead('Lead:demande-123');
  client.trackSavedMetaLead('Lead:demande-123');
  assert.deepEqual(pixelEvents().map(([, eventName, , data]) => [eventName, data.eventID]),
    [['Lead', 'Lead:demande-123']]);
  assert.equal(calls.length, 0);

  cookies.set('_fbp', 'browser');
  cookies.set('_fbc', 'campaign');
  client.writeMetaOptOut(true);
  assert.equal(cookies.get('eventia_meta_optout'), '1');
  assert.equal(cookies.has('_fbp'), false);
  assert.equal(cookies.has('_fbc'), false);
  client.trackMetaContact();
  client.trackSavedMetaLead('Lead:demande-456');
  assert.equal(pixelEvents().length, 1);
  assert.equal(calls.length, 0);
});
