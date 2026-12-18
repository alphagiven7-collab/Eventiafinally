import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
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
    const p = n.startsWith('@/')
      ? resolve(root, 'src', n.slice(2))
      : n.startsWith('.')
        ? resolve(dirname(f), n)
        : null;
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
const guest = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Aline',
  adults: 1,
  table_number: 'Parents',
};
const { previewTableCsv, tableCsvTemplate } = load('src/lib/guests/table-csv.ts');
const tables = [
  { name: 'Parents', seats: 4 },
  { name: 'Amis', seats: 4 },
];
test('table CSV only proposes existing guests and preserves empty tables', () => {
  assert.equal(previewTableCsv('nom,table\nAline,Amis', [guest], tables).changes[0].after, 'Amis');
  assert.equal(previewTableCsv('nom,table\nAline,', [guest], tables).changes.length, 0);
  assert.equal(previewTableCsv('nom,table\nInconnu,Amis', [guest], tables).issues.length, 1);
  assert.equal(previewTableCsv(tableCsvTemplate([guest]), [guest], tables).changes.length, 0);
});
test('table CSV blocks homonyms, duplicate targets, mismatched ids; capacity only warns', () => {
  const other = { ...guest, id: '20000000-0000-4000-8000-000000000001' };
  assert.equal(previewTableCsv('nom,table\nAline,Amis', [guest, other], tables).issues.length, 1);
  assert.equal(previewTableCsv('nom,table\nAline,Amis\nAline,Parents', [guest], tables).issues.length, 1);
  assert.equal(previewTableCsv(`id,nom,table\n${guest.id},Patrick,Amis`, [guest], tables).issues.length, 1);
  assert.equal(
    previewTableCsv('nom,table\nAline,Amis', [{ ...guest, adults: 5 }], tables).warnings.length,
    1,
  );
});
test('deletion API checks admin, same-origin, selected ids and explicit acknowledgement', async () => {
  let calls = 0;
  const api = load('src/app/api/admin/records/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/acquisition/server': {
      acquisitionMutationOriginResponse: (r) =>
        r.headers.get('origin') === 'https://bad.test'
          ? Response.json({ error: 'no' }, { status: 403 })
          : null,
      requireAcquisitionAdmin: async () => ({
        supabase: {
          rpc: async () => {
            calls++;
            return { data: { ok: true }, error: null };
          },
        },
      }),
    },
  });
  const req = (body, origin = 'https://test.test') =>
    new Request('https://test.test/api/admin/records', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify(body),
    });
  const b = { kind: 'preparations', ids: [guest.id], clients: true, confirmed: true };
  assert.equal((await api.POST(req(b))).status, 400);
  assert.equal((await api.POST(req({ ...b, acknowledgement: 'SUPPRIMER' }, 'https://bad.test'))).status, 403);
  assert.equal(calls, 0);
  assert.equal((await api.POST(req({ ...b, acknowledgement: 'SUPPRIMER' }))).status, 200);
  assert.equal(calls, 1);
});
const { ownedStorageObject } = load('src/lib/events/retention.ts', {
  'server-only': {},
  '@/lib/meta/server': {},
});
test('media deletion accepts only owned safe Storage paths', () => {
  assert.equal(
    ownedStorageObject('https://evil.test/storage/v1/object/public/a/b', 'https://project.test'),
    null,
  );
  assert.equal(
    ownedStorageObject('https://project.test/storage/v1/object/public/a/%2e%2e%2fb', 'https://project.test'),
    null,
  );
  assert.deepEqual(
    ownedStorageObject(
      'https://project.test/storage/v1/object/public/photos/image.jpg',
      'https://project.test',
    ),
    { bucket: 'photos', path: 'image.jpg', reference: '/photos/image.jpg' },
  );
});

test('media worker retains shared files and never deletes foreign storage objects', async () => {
  const old = process.env.NEXT_PUBLIC_SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.test';
  const removed = [],
    states = [];
  const client = {
    rpc: async (name) =>
      name === 'run_event_retention' ? { data: { purged: 1 }, error: null } : { data: true, error: null },
    from() {
      const q = {
        select() {
          return q;
        },
        eq() {
          return q;
        },
        order() {
          return q;
        },
        limit: async () => ({
          data: [
            { url: 'https://project.test/storage/v1/object/public/photos/shared.jpg' },
            { url: 'https://foreign.test/storage/v1/object/public/photos/other.jpg' },
          ],
          error: null,
        }),
        update(v) {
          states.push(v);
          return q;
        },
        then(resolve) {
          return Promise.resolve({ error: null }).then(resolve);
        },
      };
      return q;
    },
    storage: {
      from: () => ({
        remove: async (paths) => {
          removed.push(paths);
          return { error: null };
        },
      }),
    },
  };
  try {
    const { runMediaRetention } = load('src/lib/events/retention.ts', {
      'server-only': {},
      '@/lib/meta/server': { getMetaServiceClient: () => client },
    });
    const result = await runMediaRetention();
    assert.equal(result.shared, 1);
    assert.equal(result.external, 1);
    assert.equal(removed.length, 0);
    assert.ok(states.some((v) => v.state === 'external'));
  } finally {
    if (old === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = old;
  }
});
test('media worker fails closed before a migration is installed', async () => {
  const { runMediaRetention } = load('src/lib/events/retention.ts', {
    'server-only': {},
    '@/lib/meta/server': {
      getMetaServiceClient: () => ({
        rpc: async () => ({ error: { code: 'PGRST202' } }),
        from: () => {
          throw Error('must not query media');
        },
      }),
    },
  });
  assert.deepEqual(await runMediaRetention(), { enabled: false, reason: 'migration_031_required' });
});

test('table CSV accepts partial files, normalizes tables and suggests new tables with projected capacity', () => {
  const result = previewTableCsv('nom;table\nAline;  TABLE amis  \nInconnu;Parents', [guest], tables);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].after, 'Amis');
  assert.equal(result.issues.length, 1);
  assert.equal(result.fatal, false);
  const created = previewTableCsv('nom,table\nAline,Nouvelle', [{ ...guest, adults: 3 }], tables);
  assert.deepEqual(created.newTables, [{ name: 'Nouvelle', seats: 3 }]);
  assert.equal(created.issues.length, 0);
  const duplicate = previewTableCsv('nom,table\nAline,Nouvelle\nAline,Autre', [guest], tables);
  assert.equal(duplicate.changes.length, 0);
  assert.equal(duplicate.newTables.length, 0);
  assert.equal(previewTableCsv('nom,autre\nAline,x', [guest], tables).fatal, true);
});

const { previewTableCleanup } = load('src/lib/guests/table-cleanup.ts');
test('cleanup clears only assigned missing names in the selected side', () => {
  const list = [
    { ...guest, family_side: 'groom', name: 'Present' },
    { ...guest, id: 'missing', family_side: 'groom', name: 'Missing' },
    { ...guest, id: 'bride', family_side: 'bride', name: 'Bride' },
    { ...guest, id: 'unknown', name: 'Unclassified' },
    { ...guest, id: 'unseated', family_side: 'groom', name: 'Unseated', table_number: '' },
  ];
  const result = previewTableCleanup('nom,table\nPresent,Other', list, 'groom');
  assert.deepEqual(result.changes, [{ id: 'missing', name: 'Missing', table: 'Parents' }]);
  assert.equal(result.matched, 1);
  assert.equal(result.fatal, false);
  assert.equal(list[0].table_number, 'Parents');
});
test('cleanup fails closed for empty/wrong files and protects uncertain homonyms', () => {
  const list = [
    { ...guest, family_side: 'bride' },
    { ...guest, id: 'other', family_side: 'bride' },
  ];
  assert.equal(previewTableCleanup('nom\nNobody', list, 'bride').fatal, true);
  assert.equal(previewTableCleanup('nom', list, 'bride').fatal, true);
  assert.equal(previewTableCleanup('telephone\n123', list, 'bride').fatal, true);
  const ambiguous = previewTableCleanup('nom\nAline', list, 'bride');
  assert.equal(ambiguous.issues.length, 1);
  assert.equal(ambiguous.changes.length, 0);
  const wrongId = previewTableCleanup('id,nom\nwrong,Aline', list, 'bride');
  assert.equal(wrongId.changes.length, 0);
  assert.equal(wrongId.fatal, true);
});
test('cleanup reference may contain id only and a CSV blank table still preserves its guest', () => {
  const list = [
    { ...guest, family_side: 'groom' },
    { ...guest, id: 'other', name: 'Other', family_side: 'groom' },
  ];
  assert.equal(previewTableCleanup('id\n' + guest.id, list, 'groom').changes[0].id, 'other');
  assert.equal(previewTableCleanup('nom,table\nAline,', list, 'groom').changes.length, 1);
});

const { consolidateTables, saveConsolidatedTables } = load('src/lib/guests/duplicate-tables.ts');
test('duplicate tables share one key without guessing spelling or summing capacities', () => {
  const input = [
    { name: 'Éphésien', seats: 10 },
    { name: ' table EPHESIEN ', seats: 14 },
    { name: 'Éphésien', seats: 8 },
    { name: 'Parents A', seats: 12 },
    { name: 'Parents B', seats: 6 },
  ];
  const before = JSON.stringify(input);
  const preview = consolidateTables(input);
  assert.deepEqual(preview.tables, [input[1], input[3], input[4]]);
  assert.equal(preview.groups.length, 1);
  assert.equal(preview.removed, 2);
  assert.equal(JSON.stringify(input), before);
  assert.equal(consolidateTables(preview.tables).removed, 0);
});
test('table CSV accepts every original placement after explicit consolidation', () => {
  const guests = ['Éphésien', 'EPHESIEN', 'table éphésien'].map((name, i) => ({
    ...guest,
    id: String(i),
    name: `Invité ${i}`,
    table_number: name,
  }));
  const tables = [
    { name: 'Éphésien', seats: 10 },
    { name: 'EPHESIEN', seats: 12 },
  ];
  const text = 'id,nom,table\n0,Invité 0,Éphésien\n1,Invité 1,Éphésien\n2,Invité 2,Éphésien';
  assert.equal(previewTableCsv(text, guests, tables).issues.length, 3);
  const result = previewTableCsv(text, guests, consolidateTables(tables).tables);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.newTables, []);
  assert.equal(guests.length, 3);
});
function settingsClient(payload, { conflict = false, error = null } = {}) {
  const calls = [],
    filters = [];
  let writing = false;
  const client = {
    from(table) {
      calls.push(table);
      const q = {
        select() {
          return q;
        },
        eq(k, v) {
          filters.push([k, v]);
          return q;
        },
        maybeSingle: async () => ({ data: { payload, updated_at: '2026-12-18T15:00:00Z' }, error: null }),
        update(v) {
          writing = true;
          calls.push(v);
          return q;
        },
        then(resolve) {
          return Promise.resolve({
            data: conflict ? [] : [{ event_id: 'event' }],
            error,
          }).then(resolve);
        },
      };
      return q;
    },
  };
  return { client, calls, filters, writing: () => writing };
}
test('table consolidation writes only settings, preserves payload and rejects stale settings', async () => {
  const tables = [
    { name: 'Amis', seats: 4 },
    { name: 'AMIS', seats: 8 },
  ];
  const payload = { tables, drinks: [{ name: 'Eau' }], custom: 'conserver' };
  const fixture = settingsClient(payload);
  const result = await saveConsolidatedTables(fixture.client, 'event', tables);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.tables, [tables[1]]);
  assert.deepEqual(fixture.calls, [
    'event_settings',
    'event_settings',
    { payload: { ...payload, tables: [tables[1]] } },
  ]);
  assert.deepEqual(fixture.filters, [
    ['event_id', 'event'],
    ['event_id', 'event'],
    ['updated_at', '2026-12-18T15:00:00Z'],
  ]);
  const stale = settingsClient({ tables: [{ name: 'Autre', seats: 8 }] });
  assert.match((await saveConsolidatedTables(stale.client, 'event', tables)).error, /changé/);
  assert.equal(stale.writing(), false);
  const conflict = settingsClient(payload, { conflict: true });
  assert.match((await saveConsolidatedTables(conflict.client, 'event', tables)).error, /changé/);
  const denied = settingsClient(payload, { error: { message: 'refusé' } });
  assert.equal((await saveConsolidatedTables(denied.client, 'event', tables)).error, 'refusé');
});

test('merged table choices show one canonical option while retaining unconfigured placements', () => {
  const { tableChoicesFor, tableChoiceValue } = load('src/lib/guests/seating.ts');
  const tables = [{ name: 'Éphésien', seats: 8 }];
  assert.deepEqual(tableChoicesFor(tables, 'EPHESIEN'), ['Éphésien']);
  assert.equal(tableChoiceValue(tables, 'EPHESIEN'), 'Éphésien');
  assert.deepEqual(tableChoicesFor(tables, 'Amis'), ['Éphésien', 'Amis']);
  assert.equal(tableChoiceValue(tables, 'Amis'), 'Amis');
  assert.equal(tableChoiceValue(tables, undefined), '');
});

test('known biblical table variants share identity but unrelated names stay distinct', () => {
  const { tableNameKey } = load('src/lib/guests/seating.ts');
  assert.equal(tableNameKey('Colossien'), tableNameKey('COLOSSIENS'));
  assert.equal(tableNameKey('Philipien'), tableNameKey('PHILIPPIEN'));
  assert.notEqual(tableNameKey('Jean'), tableNameKey('Jean 2'));
  const preview = consolidateTables([
    { name: 'Colossien', seats: 22 },
    { name: 'COLOSSIENS', seats: 7 },
    { name: 'Philipien', seats: 12 },
    { name: 'PHILIPPIEN', seats: 6 },
  ]);
  assert.equal(preview.removed, 2);
  assert.equal(preview.tables[0].seats, 22);
  assert.equal(preview.tables[1].seats, 12);
});

test('large invitation payload stays in body rather than overflowing the update URL', async () => {
  const { createClient } = require('@supabase/supabase-js');
  const tables = [
    { name: 'Amis', seats: 8 },
    { name: 'AMIS', seats: 6 },
  ];
  const payload = { tables, image: 'data:image/jpeg;base64,' + 'A'.repeat(100000) };
  const requests = [];
  const client = createClient('https://example.supabase.co', 'test-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (url, init) => {
        requests.push({ url: String(url), method: init?.method, body: init?.body });
        return new Response(
          JSON.stringify(
            init?.method === 'PATCH'
              ? [{ event_id: 'event' }]
              : { payload, updated_at: '2026-12-18T15:00:00Z' },
          ),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        );
      },
    },
  });
  assert.equal((await saveConsolidatedTables(client, 'event', tables)).error, undefined);
  const update = requests.find((r) => r.method === 'PATCH');
  assert.ok(update.url.length < 500, `Update URL was ${update.url.length} characters`);
  assert.ok(!update.url.includes('payload=eq.'));
  assert.equal(JSON.parse(update.body).payload.image, payload.image);
});

test('missing settings revision never authorizes a write', async () => {
  let writes = 0;
  const tables = [
    { name: 'Amis', seats: 8 },
    { name: 'AMIS', seats: 4 },
  ];
  const client = {
    from() {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        maybeSingle: async () => ({ data: { payload: { tables } }, error: null }),
        update() {
          writes++;
          throw Error('must not write');
        },
      };
    },
  };
  assert.match((await saveConsolidatedTables(client, 'event', tables)).error, /changé/);
  assert.equal(writes, 0);
});
