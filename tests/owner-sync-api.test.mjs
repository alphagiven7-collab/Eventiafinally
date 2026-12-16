import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
const require = createRequire(import.meta.url),
  ts = require('typescript'),
  Module = require('module'),
  root = resolve(import.meta.dirname, '..');
function load(path, mocks = {}) {
  const f = resolve(root, path),
    m = new Module(f);
  m.filename = f;
  m.paths = Module._nodeModulePaths(dirname(f));
  m.require = (n) => {
    if (n in mocks) return mocks[n];
    const p = n.startsWith('@/') ? resolve(root, 'src', n.slice(2)) : null;
    return p && existsSync(p + '.ts') ? load(p + '.ts', mocks) : require(n);
  };
  m._compile(
    ts.transpileModule(readFileSync(f, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    f,
  );
  return m.exports;
}
const event = '10000000-0000-4000-8000-000000000001';
function fixture(user = true, error = null) {
  const calls = [];
  const mocks = {
    'next/server': { NextResponse: Response },
    '@/config/supabase': { isSupabaseReady: () => true },
    '@/lib/acquisition/server': {
      acquisitionMutationOriginResponse: (r) =>
        r.headers.get('origin') === 'https://evil.test'
          ? Response.json({ error: 'no' }, { status: 403 })
          : null,
    },
    '@/lib/supabase/server': {
      createClient: async () => ({
        user: user ? { id: 'owner' } : null,
        supabase: {
          rpc: async (n, a) => {
            calls.push([n, a]);
            return { data: { added: 1 }, error };
          },
        },
      }),
    },
  };
  return { calls, api: load('src/app/api/guest-planning/sync/route.ts', mocks) };
}
const req = (body, origin = 'https://site.test') =>
    new Request('https://site.test/api/guest-planning/sync', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify(body),
    }),
  body = { eventId: event, ceremony: 'civil', version: 1, confirmed: false };
test('owner sync route rejects unauthenticated, cross-origin and supplied owner identity', async () => {
  const anon = fixture(false);
  assert.equal((await anon.api.POST(req(body))).status, 401);
  assert.equal(anon.calls.length, 0);
  const f = fixture();
  assert.equal((await f.api.POST(req(body, 'https://evil.test'))).status, 403);
  assert.equal((await f.api.POST(req({ ...body, owner: 'somebody-else' }))).status, 400);
  assert.equal(f.calls.length, 0);
});
test('sync route uses caller identity inside SQL and preserves explicit confirmation', async () => {
  const f = fixture();
  assert.equal((await f.api.POST(req(body))).status, 200);
  assert.deepEqual(f.calls[0], [
    'sync_own_guest_plan',
    { p_version: 1, p_ceremony: 'civil', p_event: event, p_confirm: false, p_expected: null },
  ]);
  await f.api.POST(req({ ...body, confirmed: true, previewSignature: 'a'.repeat(32) }));
  assert.equal(f.calls[1][1].p_confirm, true);
});
test('sync route fails closed before migration and preserves rights/conflict errors', async () => {
  for (const [error, status] of [
    [{ code: 'PGRST202' }, 400],
    [{ code: '42501', message: 'order_not_authorized' }, 403],
    [{ code: '40001', message: 'plan_conflict' }, 409],
  ]) {
    const f = fixture(true, error),
      r = await f.api.POST(req(body));
    assert.equal(r.status, status);
    assert.ok((await r.json()).error);
  }
});

test('sending page server layout redirects free and blocked owners and allows unlocked owners', async () => {
  for (const mode of ['anonymous', 'free', 'blocked', 'paid', 'admin']) {
    const layout = load('src/app/dashboard/invites/layout.tsx', {
      'next/navigation': {
        redirect: (path) => {
          throw Error('redirect:' + path);
        },
      },
      '@/config/supabase': { isSupabaseReady: () => true },
      '@/lib/supabase/server': {
        createClient: async () => ({
          user: mode === 'anonymous' ? null : { id: 'owner' },
          supabase: {
            from(table) {
              const q = {
                select() {
                  return q;
                },
                eq() {
                  return q;
                },
                maybeSingle: async () => ({
                  data: { role: mode === 'admin' ? 'super_admin' : 'organizer' },
                  error: null,
                }),
                then(resolve) {
                  return Promise.resolve({
                    data: [{ guest_limit: mode === 'free' ? 3 : 50, is_blocked: mode === 'blocked' }],
                    error: null,
                  }).then(resolve);
                },
              };
              return q;
            },
          },
        }),
      },
    }).default;
    if (['paid', 'admin'].includes(mode)) assert.equal(await layout({ children: 'allowed' }), 'allowed');
    else await assert.rejects(() => layout({ children: 'no' }), /redirect:/);
  }
});
