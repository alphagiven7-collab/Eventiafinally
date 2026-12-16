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

const owner = '10000000-0000-4000-8000-000000000001';
function fixture(allowed = true) {
  const calls = [];
  const supabase = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      return { data: { total: 0, items: [] }, error: null };
    },
    from: () => {
      throw Error('unauthorized query');
    },
  };
  const mocks = {
    'next/server': { NextResponse: Response },
    '@/lib/acquisition/server': {
      requireAcquisitionAdmin: async () =>
        allowed
          ? { supabase, response: null }
          : { supabase: null, response: Response.json({ error: 'Forbidden' }, { status: 403 }) },
      acquisitionMutationOriginResponse: (r) =>
        r.headers.get('origin') === 'https://other.test'
          ? Response.json({ error: 'Forbidden' }, { status: 403 })
          : null,
    },
  };
  return {
    calls,
    list: loadTs('src/app/api/admin/preparations/route.ts', mocks),
    detail: loadTs('src/app/api/admin/preparations/[owner]/route.ts', mocks),
  };
}
const request = (body, origin = 'https://eventia.test') =>
  new Request(`https://eventia.test/api/admin/preparations/${owner}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const context = { params: Promise.resolve({ owner }) };
test('preparation APIs reject non-admin reads and mutations before touching data', async () => {
  const f = fixture(false);
  assert.equal((await f.list.GET(new Request('https://eventia.test/api/admin/preparations'))).status, 403);
  assert.equal((await f.detail.GET(new Request('https://eventia.test'), context)).status, 403);
  assert.equal((await f.detail.POST(request({ action: 'import' }), context)).status, 403);
  assert.deepEqual(f.calls, []);
});
test('admin actions require same origin, confirmation and validated IDs/versions', async () => {
  const f = fixture();
  assert.equal((await f.detail.POST(request({}, 'https://other.test'), context)).status, 403);
  for (const body of [
    { action: 'import', version: 1, ceremony: 'civil', eventId: owner },
    { action: 'order', version: 1, name: 'Client', phone: '+243990000001', confirmed: false },
    { action: 'preview', version: 0, eventId: owner, ceremony: 'civil' },
    { action: 'followup', assignedTo: null, followUpAt: null, note: 'x', paymentStatus: 'paid' },
  ])
    assert.equal((await f.detail.POST(request(body), context)).status, 400);
  assert.deepEqual(f.calls, []);
});
test('preview never forwards an import confirmation and import forwards explicit confirmation only', async () => {
  const f = fixture();
  const payload = { version: 2, eventId: owner, ceremony: 'civil' };
  assert.equal((await f.detail.POST(request({ action: 'preview', ...payload }), context)).status, 200);
  assert.equal(f.calls[0].args.p_confirm, false);
  assert.equal(
    (await f.detail.POST(request({ action: 'import', ...payload, confirmed: true }), context)).status,
    200,
  );
  assert.equal(f.calls[1].args.p_confirm, true);
  assert.equal(f.calls[1].args.p_owner, owner);
});
test('preparation list filters are global RPC inputs, strictly bounded and private', async () => {
  const f = fixture();
  assert.equal(
    (await f.list.GET(new Request('https://eventia.test/api/admin/preparations?page=0'))).status,
    400,
  );
  const r = await f.list.GET(
    new Request('https://eventia.test/api/admin/preparations?page=3&filter=overdue&search=Client'),
  );
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(f.calls[0], {
    name: 'admin_guest_preparations',
    args: { p_page: 3, p_filter: 'overdue', p_search: 'Client' },
  });
});
