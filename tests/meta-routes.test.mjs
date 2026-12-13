import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const Module = require('node:module');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const consentId = 'a1000000-0000-4000-8000-000000000001';

function loadTs(path, mocks = {}, cache = new Map()) {
  const filename = resolve(root, path);
  if (cache.has(filename)) return cache.get(filename).exports;
  const loadedModule = new Module(filename);
  loadedModule.filename = filename;
  loadedModule.paths = Module._nodeModulePaths(dirname(filename));
  cache.set(filename, loadedModule);
  loadedModule.require = (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    const candidate = name.startsWith('@/') ? resolve(root, 'src', name.slice(2))
      : name.startsWith('.') ? resolve(dirname(filename), name) : null;
    if (candidate && existsSync(`${candidate}.ts`)) return loadTs(`${candidate}.ts`, mocks, cache);
    return require(name);
  };
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  loadedModule._compile(output, filename);
  return loadedModule.exports;
}

function makeRequest(path, { method = 'POST', body, origin = 'https://eventia.example', cookie } = {}) {
  return new Request(`https://eventia.example${path}`, {
    method,
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
      'User-Agent': 'Eventia test browser',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('Meta web events accept only same-origin commercial events with server-owned context', async () => {
  const calls = [];
  const scheduled = [];
  const server = {
    isMetaEnabled: () => true,
    metaSourceUrl: (request, path) => new URL(path, request.url).toString(),
    getMetaConsentId: (request) => request.headers.get('cookie')?.includes(consentId) ? consentId : undefined,
    metaUserFromRequest: (request) => ({ userAgent: request.headers.get('user-agent') }),
    enqueueMetaWebEvent: async (...args) => { calls.push(args); return true; },
    scheduleMetaDelivery: (ids) => scheduled.push(ids),
  };
  const route = loadTs('src/app/api/meta/events/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/meta/server': server,
  });
  const request = makeRequest('/api/meta/events', {
    cookie: `eventia_meta_consent=${consentId}; _fbp=fb.1.1797030000000.123456`,
    body: { eventName: 'PageView', eventId: 'web:page-1', path: '/pricing' },
  });
  const response = await route.POST(request);
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { accepted: true });
  assert.deepEqual(calls, [[consentId, {
    eventName: 'PageView',
    eventId: 'web:page-1',
    path: '/pricing',
    actionSource: 'website',
    sourceUrl: 'https://eventia.example/pricing',
    user: { userAgent: 'Eventia test browser' },
  }]]);
  assert.deepEqual(scheduled, [['web:page-1']]);
});

test('Meta web events reject cross-origin requests, unsupported events and non-commercial paths', async () => {
  let enqueues = 0;
  const route = loadTs('src/app/api/meta/events/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/meta/server': {
      isMetaEnabled: () => true,
      getMetaConsentId: () => consentId,
      metaUserFromRequest: () => ({ userAgent: 'browser' }),
      enqueueMetaWebEvent: async () => { enqueues++; return true; },
      scheduleMetaDelivery: () => {},
    },
  });
  const foreign = await route.POST(makeRequest('/api/meta/events', {
    origin: 'https://attacker.example',
    body: { eventName: 'PageView', eventId: 'web:foreign', path: '/pricing' },
  }));
  assert.equal(foreign.status, 403);

  for (const body of [
    { eventName: 'Purchase', eventId: 'web:purchase', path: '/pricing' },
    { eventName: 'PageView', eventId: 'web:private', path: '/e/guest?token=private' },
    { eventName: 'PageView', eventId: 'web:query', path: '/demande?phone=private' },
    { eventName: 'PageView', eventId: 'web:extra', path: '/demande', user: { phone: 'private' } },
  ]) {
    assert.equal((await route.POST(makeRequest('/api/meta/events', { body }))).status, 400);
  }
  assert.equal(enqueues, 0);
});

test('Meta consent is stored in a private cookie and revocation reaches the server', async () => {
  let status = 'unknown';
  const revoked = [];
  const route = loadTs('src/app/api/meta/consent/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/meta/server': {
      META_CONSENT_COOKIE: 'eventia_meta_consent',
      isMetaEnabled: () => true,
      getMetaConsentId: (request) => request.headers.get('cookie')?.match(/eventia_meta_consent=([^;]+)/)?.[1],
      getMetaConsentStatus: async () => status,
      createMetaConsent: async () => { status = 'granted'; return consentId; },
      revokeMetaConsent: async (id) => { revoked.push(id); status = 'denied'; return true; },
    },
  });

  const accepted = await route.POST(makeRequest('/api/meta/consent', { body: { granted: true } }));
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { status: 'granted', enabled: true });
  assert.match(accepted.headers.get('set-cookie'), /HttpOnly; SameSite=Lax; Secure/);
  assert.match(accepted.headers.get('set-cookie'), new RegExp(`eventia_meta_consent=${consentId}`));

  const denied = await route.POST(makeRequest('/api/meta/consent', {
    body: { granted: false },
    cookie: `eventia_meta_consent=${consentId}`,
  }));
  assert.equal(denied.status, 200);
  assert.deepEqual(await denied.json(), { status: 'denied', enabled: true });
  assert.deepEqual(revoked, [consentId]);
  assert.match(denied.headers.get('set-cookie'), /Max-Age=0/);
});

test('Meta consent rejects cross-origin and malformed choices without changing consent', async () => {
  let creates = 0;
  const route = loadTs('src/app/api/meta/consent/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/meta/server': {
      META_CONSENT_COOKIE: 'eventia_meta_consent',
      isMetaEnabled: () => true,
      getMetaConsentId: () => undefined,
      getMetaConsentStatus: async () => 'unknown',
      createMetaConsent: async () => { creates++; return consentId; },
      revokeMetaConsent: async () => true,
    },
  });
  const foreign = await route.POST(makeRequest('/api/meta/consent', {
    origin: 'https://attacker.example',
    body: { granted: true },
  }));
  const malformed = await route.POST(makeRequest('/api/meta/consent', { body: { granted: 'yes' } }));
  assert.equal(foreign.status, 403);
  assert.equal(malformed.status, 400);
  assert.equal(creates, 0);
});

test('Meta dispatch requires the configured cron bearer token', async (t) => {
  const original = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-cron-secret';
  t.after(() => {
    if (original === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = original;
  });
  let dispatches = 0;
  const route = loadTs('src/app/api/meta/dispatch/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/meta/server': { dispatchMetaEvents: async () => { dispatches++; return { claimed: 1, sent: 1, retried: 0, rejected: 0 }; } },
  });
  assert.equal((await route.GET(new Request('https://eventia.example/api/meta/dispatch'))).status, 401);
  const response = await route.GET(new Request('https://eventia.example/api/meta/dispatch', {
    headers: { Authorization: 'Bearer test-cron-secret' },
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 1, sent: 1, retried: 0, rejected: 0 });
  assert.equal(dispatches, 1);
});
