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
const requestId = 'a3000000-0000-4000-8000-000000000001';
const reference = 'EVT-1234';
const metaEventId = `Lead:${requestId}`;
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

function fixture(options = {}) {
  const consent = Object.hasOwn(options, 'consentId') ? options.consentId : consentId;
  const { metaResult, serverResult } = options;
  const calls = [];
  const supabase = { rpc: async (...args) => {
    calls.push({ client: 'session', args });
    return serverResult ?? { data: [{
      request_id: requestId,
      request_reference: reference,
    }], error: null };
  } };
  const metaClient = { rpc: async (...args) => {
    calls.push({ client: 'service', args });
    return metaResult ?? { data: [{
      request_id: requestId,
      request_reference: reference,
      meta_event_id: consent ? metaEventId : null,
    }], error: null };
  } };
  const mocks = {
    'next/server': { NextResponse: Response },
    '@/config/supabase': { isSupabaseReady: () => true },
    '@/lib/supabase/server': { createClient: async () => ({ supabase }) },
    '@/lib/acquisition/schema': {
      activeAcquisitionAnswers: (answers) => answers,
      acquisitionSubmissionSchema: { safeParse: (data) => ({ success: true, data }) },
      quantityInputFromAnswers: () => ({ mode: 'exact', quantity: 50 }),
    },
    '@/lib/acquisition/pricing': {
      calculateAcquisitionEstimate: () => ({ quantityMin: 50, quantityMax: 50, provisional: false }),
      ACQUISITION_PRICE_VERSION: 'design-usd-0.40-tier-150-v1',
    },
    '@/lib/acquisition/phone': { normalizeAcquisitionPhone: () => '+243990000001' },
    '@/lib/acquisition/server': { requireAcquisitionAdmin: async () => ({}) },
    '@/lib/meta/server': {
      getMetaConsentId: () => consent,
      getMetaServiceClient: () => metaClient,
      metaUserFromRequest: (request, phone) => ({
        userAgent: request.headers.get('user-agent'),
        ...(phone ? { phoneHash: 'hashed-phone' } : {}),
      }),
      metaSourceUrl: (_request, path) => `https://eventia.example${path}`,
      scheduleMetaDelivery: (ids) => calls.push({ scheduled: ids }),
    },
  };
  const route = loadTs('src/app/api/acquisition/requests/route.ts', mocks);
  const request = new Request('https://eventia.example/api/acquisition/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Eventia test browser' },
    body: JSON.stringify({
      idempotencyKey: 'b1000000-0000-4000-8000-000000000001',
      mode: 'quick',
      answers: { quantityMode: 'exact', quantity: 50 },
      contact: { name: 'Prospect test', phone: '+243990000001', consent: true },
      utm: {},
      website: '',
    }),
  });
  return { calls, request, route };
}

test('a consented request uses the service-only Meta RPC and schedules the same server Lead ID', async () => {
  const f = fixture();
  const response = await f.route.POST(f.request);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    requestId,
    reference,
    priceVersion: 'design-usd-0.40-tier-150-v1',
    metaEventId,
  });
  const submission = f.calls.find(({ client }) => client === 'service').args;
  assert.equal(submission[0], 'submit_acquisition_request_with_meta');
  assert.equal(submission[1].p_consent_id, consentId);
  assert.deepEqual(submission[1].p_meta, {
    sourceUrl: 'https://eventia.example/demande',
    user: { userAgent: 'Eventia test browser', phoneHash: 'hashed-phone' },
  });
  assert.deepEqual(f.calls.find(({ scheduled }) => scheduled)?.scheduled, [metaEventId]);
});

test('requests without Meta consent are saved without attaching attribution', async () => {
  const f = fixture({ consentId: null });
  const response = await f.route.POST(f.request);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).metaEventId, null);
  const submission = f.calls.find(({ client }) => client === 'service').args;
  assert.equal(submission[1].p_consent_id, null);
  assert.deepEqual(submission[1].p_meta, {});
  assert.equal(f.calls.some(({ scheduled }) => scheduled), false);
});

test('a Meta RPC failure falls back to the original acquisition submission', async () => {
  const f = fixture({
    metaResult: { data: null, error: { code: 'PGRST202', message: 'function not found' } },
    serverResult: { data: [{
      request_id: requestId,
      request_reference: reference,
    }], error: null },
  });
  const response = await f.route.POST(f.request);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).requestId, requestId);
  assert.equal(f.calls.filter(({ client }) => client === 'service').length, 1);
  assert.deepEqual(f.calls.find(({ client }) => client === 'session').args, [
    'submit_acquisition_request',
    {
      p_idempotency_key: 'b1000000-0000-4000-8000-000000000001',
      p_full_name: 'Prospect test',
      p_phone: '+243990000001',
      p_phone_e164: '+243990000001',
      p_consent: true,
      p_mode: 'quick',
      p_brief: { quantityMode: 'exact', quantity: 50 },
      p_quantity_min: 50,
      p_quantity_max: 50,
      p_provisional: false,
      p_utm: {},
      p_website: '',
    },
  ]);
  assert.equal(f.calls.some(({ scheduled }) => scheduled), false);
});
