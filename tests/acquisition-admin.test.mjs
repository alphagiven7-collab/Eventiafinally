import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const Module = require('node:module');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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

const requestId = '2d94d221-2a57-4e48-8106-670fe244c942';
const userId = '80678c09-b740-47c5-9dbd-83512e7a1c13';

function fixture({ role = 'super_admin', signedIn = true, missing = false, databaseError = false, throws = false } = {}) {
  const calls = [];
  let exists = !missing;
  const supabase = {
    from(table) {
      const call = { table, operation: 'read', filters: [] };
      calls.push(call);
      const result = () => {
        if (throws && table === 'service_requests') throw new Error('Connection unavailable');
        if (databaseError && table === 'service_requests') return { data: null, error: { message: 'permission denied' } };
        if (table === 'users') return { data: { role }, error: null };
        if (call.operation === 'delete') {
          const data = exists ? { id: requestId } : null;
          exists = false;
          return { data, error: null };
        }
        return { data: [], error: null, count: 143 };
      };
      const query = {
        select(...args) { call.select = args; return query; },
        delete() { call.operation = 'delete'; return query; },
        eq(...args) { call.filters.push(args); return query; },
        in(...args) { call.filters.push(args); return query; },
        contains(...args) { call.filters.push(args); return query; },
        lte(...args) { call.filters.push(args); return query; },
        not(...args) { call.filters.push(args); return query; },
        order() { return query; },
        limit() { return query; },
        range(...args) { call.range = args; return query; },
        async maybeSingle() { return result(); },
        then(resolve_, reject_) { return Promise.resolve().then(result).then(resolve_, reject_); },
      };
      return query;
    },
    async rpc(name, args) { calls.push({ rpc: name, args }); return { data: true, error: null }; },
  };
  const mocks = {
    'next/server': { NextResponse: Response },
    '@/config/supabase': { isSupabaseReady: () => true },
    '@/lib/supabase/server': { createClient: async () => ({ supabase, user: signedIn ? { id: userId } : null }) },
    '@/lib/meta/server': { scheduleMetaDelivery: () => calls.push({ scheduledMetaDelivery: true }) },
  };
  const cache = new Map();
  const detail = loadTs('src/app/api/acquisition/requests/[id]/route.ts', mocks, cache);
  const collection = loadTs('src/app/api/acquisition/requests/route.ts', mocks, cache);
  const context = { params: Promise.resolve({ id: requestId }) };
  const request = (method, { origin, body } = {}) => new Request(`https://eventia.test/api/acquisition/requests/${requestId}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { detail, collection, calls, context, request };
}

test('anonymous visitors and non-super-admin roles cannot delete requests', async () => {
  for (const [options, expectedStatus] of [[{ signedIn: false }, 401], [{ role: 'staff' }, 403], [{ role: 'organizer' }, 403]]) {
    const f = fixture(options);
    const response = await f.detail.DELETE(f.request('DELETE'), f.context);
    assert.equal(response.status, expectedStatus);
    assert.equal(f.calls.some((call) => call.operation === 'delete'), false);
  }
});

test('an admin deletes only the selected request and retains the prospect', async () => {
  const f = fixture();
  const response = await f.detail.DELETE(f.request('DELETE', { origin: 'https://eventia.test' }), f.context);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const deletion = f.calls.filter((call) => call.operation === 'delete');
  assert.equal(deletion.length, 1);
  assert.equal(deletion[0].table, 'service_requests');
  assert.deepEqual(deletion[0].filters, [['id', requestId]]);
  assert.equal(f.calls.some((call) => call.table === 'acquisition_leads'), false);
  assert.equal((await f.detail.DELETE(f.request('DELETE'), f.context)).status, 404);
});

test('deletion handles malformed IDs, missing requests and database failures', async () => {
  const invalid = fixture();
  assert.equal((await invalid.detail.DELETE(invalid.request('DELETE'), { params: Promise.resolve({ id: 'invalid' }) })).status, 404);
  assert.equal(invalid.calls.length, 0);
  for (const [options, expectedStatus] of [[{ missing: true }, 404], [{ databaseError: true }, 503], [{ throws: true }, 503]]) {
    const f = fixture(options);
    assert.equal((await f.detail.DELETE(f.request('DELETE'), f.context)).status, expectedStatus);
  }
});

test('cross-origin deletion and follow-up changes are rejected before any mutation', async () => {
  const f = fixture();
  for (const method of ['DELETE', 'PATCH']) {
    const response = await f.detail[method](f.request(method, { origin: 'https://unrelated.test', body: method === 'PATCH' ? { commercialStatus: 'lost' } : undefined }), f.context);
    assert.equal(response.status, 403);
  }
  assert.equal(f.calls.length, 0);
});

test('follow-up updates still require admin authorization and validated statuses', async () => {
  const staff = fixture({ role: 'staff' });
  assert.equal((await staff.detail.PATCH(staff.request('PATCH', { body: { commercialStatus: 'lost' } }), staff.context)).status, 403);
  assert.equal(staff.calls.some((call) => call.rpc), false);
  const f = fixture();
  assert.equal((await f.detail.PATCH(f.request('PATCH', { body: { commercialStatus: 'invalid' } }), f.context)).status, 400);
  assert.equal((await f.detail.PATCH(f.request('PATCH', { body: { commercialStatus: 'lost', note: 'Demande retirée' } }), f.context)).status, 200);
  assert.deepEqual(f.calls.find((call) => call.rpc)?.args, { p_request_id: requestId, p_changes: { commercial_status: 'lost' }, p_note: 'Demande retirée' });
});

test('manual payments accept a complete settled amount pair and preserve legacy status-only updates', async () => {
  const f = fixture();
  for (const body of [
    { paymentStatus: 'paid', paymentReceivedCents: 0, paymentCurrency: 'USD' },
    { paymentStatus: 'paid', paymentReceivedCents: 100.5, paymentCurrency: 'USD' },
    { paymentStatus: 'paid', paymentReceivedCents: 2_147_483_648, paymentCurrency: 'USD' },
    { paymentStatus: 'paid', paymentReceivedCents: 1500 },
    { paymentStatus: 'paid', paymentCurrency: 'USD' },
    { paymentStatus: 'paid', paymentReceivedCents: 1500, paymentCurrency: 'US' },
    { paymentStatus: 'deposit_received', paymentReceivedCents: 1500, paymentCurrency: 'USD' },
  ]) {
    assert.equal((await f.detail.PATCH(f.request('PATCH', { body }), f.context)).status, 400);
  }
  assert.deepEqual(f.calls, []);

  for (const body of [
    { paymentStatus: 'paid', paymentReceivedCents: 3050, paymentCurrency: 'CDF' },
    { paymentStatus: 'paid' },
    { paymentStatus: 'paid', paymentReceivedCents: null, paymentCurrency: null },
  ]) {
    assert.equal((await f.detail.PATCH(f.request('PATCH', { body }), f.context)).status, 200);
  }
  assert.deepEqual(f.calls.filter((call) => call.rpc).map((call) => call.args.p_changes), [
    { payment_status: 'paid', payment_received_cents: 3050, payment_currency: 'CDF' },
    { payment_status: 'paid' },
    { payment_status: 'paid', payment_received_cents: null, payment_currency: null },
  ]);
  assert.deepEqual(f.calls.filter((call) => call.rpc || call.scheduledMetaDelivery).map((call) => call.rpc ?? 'delivery'), [
    'update_acquisition_request', 'delivery', 'update_acquisition_request', 'delivery', 'update_acquisition_request', 'delivery',
  ]);
});

test('server pagination reaches requests beyond the first hundred', async () => {
  const f = fixture();
  const response = await f.collection.GET(new Request('https://eventia.test/api/acquisition/requests?page=6&pageSize=20&status=new'));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.total, 143);
  assert.equal(body.page, 6);
  const query = f.calls.find((call) => call.table === 'acquisition_planning_overview');
  assert.deepEqual(query.range, [100, 119]);
  assert.deepEqual(query.filters, [['preparation_only', false], ['commercial_status', 'new']]);
  assert.deepEqual(query.select[1], { count: 'exact' });
  assert.equal((await f.collection.GET(new Request('https://eventia.test/api/acquisition/requests?page=0'))).status, 400);
  assert.equal((await f.collection.GET(new Request('https://eventia.test/api/acquisition/requests?pageSize=1000'))).status, 400);
});

const presentation = loadTs('src/lib/acquisition/admin-presentation.ts');

test('the admin WhatsApp conversation addresses the prospect and includes the request reference', () => {
  const url = new URL(presentation.acquisitionLeadWhatsAppUrl({ full_name: 'Aline', phone_e164: '+243812345678' }, requestId));
  assert.equal(url.pathname, '/243812345678');
  assert.match(url.searchParams.get('text'), /Bonjour Aline/);
  assert.match(url.searchParams.get('text'), /EVT-2D94D221/);
  assert.equal(presentation.acquisitionLeadWhatsAppUrl(null, requestId), null);
});

test('new assessment responses and invitation bands have readable admin labels', () => {
  for (const [key, value, expected] of [
    ['eventTiming', 'one_to_three_months', '1 à 3 mois'],
    ['quantityBand', 'over_300', 'Plus de 300'],
    ['organizer', 'family', 'La famille'],
    ['invitationMethod', 'whatsapp', 'WhatsApp'],
    ['rsvpMethod', 'no_follow_up', 'Pas de suivi'],
    ['outOfTownGuests', false, 'Non'],
    ['biggestConcern', 'guest_list', 'Liste d’invités'],
    ['invitationSendTiming', 'two_to_four_weeks', 'Dans 2 à 4 semaines'],
    ['guestListPreparation', 'complete_with_phones', 'Complète avec les numéros'],
    ['listFinalizationTiming', 'two_to_three_months', 'Dans 2 à 3 mois'],
    ['guestTableOrganization', 'yes', 'Oui, au même endroit'],
  ]) {
    assert.ok(presentation.acquisitionBriefLabels[key]);
    assert.equal(presentation.formatAcquisitionBriefValue(value, key), expected);
  }
  const request = { brief: { quantityBand: 'over_300' }, quantity_min: 350, quantity_max: 350, estimate_min_cents: 10500, estimate_max_cents: 10500, provisional: false };
  assert.match(presentation.acquisitionAmountLabel(request), /indicative/);
  assert.equal(presentation.acquisitionQuantityLabel(request), 'Plus de 300 invitations · base de calcul : 350');
});


test('planning filters and ceremony allocation are applied to the complete admin query before pagination', async () => {
  const f = fixture();
  const response = await f.collection.GET(new Request('https://eventia.test/api/acquisition/requests?guidance=accompany&ceremony=civil&overdue=1&page=2'));
  assert.equal(response.status, 200);
  const query = f.calls.find((call) => call.table === 'acquisition_planning_overview');
  assert.deepEqual(query.range, [20,39]);
  assert.ok(query.filters.some(([key,value]) => key === 'guidance_category' && value === 'accompany'));
  assert.ok(query.filters.some(([key,value]) => key === 'effective_schedule' && value[0].ceremony === 'civil'));
  assert.ok(query.filters.some(([key]) => key === 'follow_up_at'));
  assert.equal((await f.collection.GET(new Request('https://eventia.test/api/acquisition/requests?guidance=unknown'))).status,400);
  for (const options of [{ signedIn:false },{role:'organizer'},{role:'staff'}]) {
    const restricted = fixture(options);
    assert.ok([401,403].includes((await restricted.collection.GET(new Request('https://eventia.test/api/acquisition/requests'))).status));
    assert.equal(restricted.calls.some((call) => call.table === 'acquisition_planning_overview'),false);
  }
});
