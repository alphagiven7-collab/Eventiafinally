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
    const candidate = name.startsWith('@/')
      ? resolve(root, 'src', name.slice(2))
      : name.startsWith('.')
        ? resolve(dirname(filename), name)
        : null;
    if (candidate && existsSync(`${candidate}.ts`)) return loadTs(`${candidate}.ts`, mocks, cache);
    return require(name);
  };
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  loadedModule._compile(output, filename);
  return loadedModule.exports;
}

function fixture({
  user = { id: '10000000-0000-4000-8000-000000000001' },
  rpcError = null,
  readError = null,
  available = true,
} = {}) {
  const calls = [];
  const document = { schedule: [{ ceremony: 'civil', date: null }], guests: [] };
  const supabase = {
    from(table) {
      const call = { table };
      calls.push(call);
      const query = {
        select() {
          return query;
        },
        eq(key, value) {
          call.filter = [key, value];
          return query;
        },
        async maybeSingle() {
          return { data: null, error: readError };
        },
      };
      return query;
    },
    async rpc(name, args) {
      calls.push({ name, args });
      return {
        data: rpcError
          ? null
          : [{ document: args.p_document, version: 2, request_id: null, owner_id: user.id }],
        error: rpcError,
      };
    },
  };
  const route = loadTs('src/app/api/guest-planning/route.ts', {
    'next/server': { NextResponse: Response },
    '@/config/supabase': { isSupabaseReady: () => available },
    '@/lib/supabase/server': { createClient: async () => ({ user, supabase }) },
  });
  const request = (body, origin = 'https://eventia.test') =>
    new Request('https://eventia.test/api/guest-planning', {
      method: 'PUT',
      headers: { origin, 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  return { route, calls, document, request };
}

test('planning API requires login and same origin before invoking a write', async () => {
  const anon = fixture({ user: null });
  assert.equal((await anon.route.GET()).status, 401);
  assert.equal(
    (await anon.route.PUT(anon.request({ document: anon.document, expectedVersion: 0 }))).status,
    401,
  );
  assert.deepEqual(anon.calls, []);
  const f = fixture();
  assert.equal((await f.route.PUT(f.request({}, 'https://other.test'))).status, 403);
  assert.deepEqual(f.calls, []);
});
test('planning read is scoped to the authenticated owner and never cached publicly', async () => {
  const f = fixture();
  const response = await f.route.GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(f.calls[0].filter, ['owner_id', '10000000-0000-4000-8000-000000000001']);
});
test('planning writes reject malformed, oversized and send-capable payloads', async () => {
  const f = fixture();
  for (const body of [
    '{broken',
    { document: { ...f.document, send: true }, expectedVersion: 0 },
    { document: f.document, expectedVersion: -1 },
  ]) {
    assert.equal((await f.route.PUT(f.request(body))).status, 400);
  }
  assert.equal((await f.route.PUT(f.request(' '.repeat(1024 * 1024 + 1)))).status, 413);
  assert.deepEqual(f.calls, []);
});
test('planning save forwards only validated document and expected version, never ownership or send flags', async () => {
  const f = fixture();
  const response = await f.route.PUT(f.request({ document: f.document, expectedVersion: 1 }));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plan.version, 2);
  assert.equal(body.plan.owner_id, undefined);
  assert.deepEqual(f.calls[0], {
    name: 'save_guest_plan',
    args: { p_document: f.document, p_expected_version: 1, p_request_key: null },
  });
});
test('planning save distinguishes conflicts, expired claims and database failures', async () => {
  for (const [code, status] of [
    ['40001', 409],
    ['42501', 403],
    ['XX000', 503],
  ]) {
    const f = fixture({ rpcError: { code } });
    assert.equal((await f.route.PUT(f.request({ document: f.document, expectedVersion: 1 }))).status, status);
  }
});

test('missing schema is distinguished from network/permission failures, never returned as an empty plan', async () => {
  for (const code of ['42P01', 'PGRST205']) {
    const f = fixture({ readError: { code } });
    const r = await f.route.GET();
    assert.equal(r.status, 503);
    const body = await r.json();
    assert.equal(body.code, 'planning_setup_required');
    assert.equal(body.plan, undefined);
  }
  for (const code of ['42501', 'XX000']) {
    const f = fixture({ readError: { code } });
    const r = await f.route.GET();
    assert.equal(r.status, 503);
    assert.equal((await r.json()).code, 'planning_load_failed');
  }
  const f = fixture({ rpcError: { code: 'PGRST202' } });
  const r = await f.route.PUT(f.request({ document: f.document, expectedVersion: 0 }));
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, 'planning_setup_required');
});

test('planning save accepts and returns general table assignments without any ceremony', async () => {
  const f = fixture();
  const guestId = '10000000-0000-4000-8000-000000000010';
  const tableId = '10000000-0000-4000-8000-000000000020';
  const document = {
    schedule: [],
    guests: [{ id: guestId, name: 'Famille', people: 4, group: '', phone: '', ceremonies: [] }],
    seating: [{ ceremony: 'general', enabled: true, tables: [{ id: tableId, name: 'Amis', capacity: 8 }], assignments: [{ guestId, tableId }] }],
  };
  const response = await f.route.PUT(f.request({ document, expectedVersion: 0 }));
  assert.equal(response.status, 200);
  assert.deepEqual(f.calls[0].args.p_document, document);
  assert.deepEqual((await response.json()).plan.document, document);
});
