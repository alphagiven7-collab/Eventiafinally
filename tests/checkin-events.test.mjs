import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url),
  ts = require('typescript'),
  Module = require('module');
function fixture(role, { roleError = false, eventsError = false, count = 1, ownerError = false } = {}) {
  const calls = [];
  const m = new Module('checkin-events');
  m.require = () => ({
    fromDatabase: (r) => r,
    listInvitations: async (_, id) => {
      calls.push(['owned', id]);
      return [{ id: 'owned' }];
    },
  });
  m._compile(
    ts.transpileModule(
      readFileSync(new URL('../src/lib/guests/checkin-events.ts', import.meta.url), 'utf8'),
      { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
    ).outputText,
    'checkin-events',
  );
  const client = {
    from(table) {
      calls.push(table);
      let ids = [];
      let start = 0,
        end = 0;
      const q = {
        select() {
          return q;
        },
        eq(k, v) {
          calls.push([k, v]);
          return q;
        },
        in(k, v) {
          ids = v;
          calls.push(['owners', ...v]);
          return q;
        },
        order() {
          return q;
        },
        range(a, b) {
          start = a;
          end = b;
          calls.push(['range', a, b]);
          return q;
        },
        maybeSingle: async () => ({ data: { role }, error: roleError ? {} : null }),
        then(resolve) {
          return Promise.resolve({
            error: (table === 'users' ? ownerError : eventsError) ? {} : null,
            data:
              table === 'users'
                ? ids.map((id) => ({ id, full_name: id === 'owner-0' ? 'Compte Alpha' : '' }))
                : Array.from({ length: Math.max(0, Math.min(count, end + 1) - start) }, (_, i) => ({
                    id: String(start + i),
                    user_id: 'owner-' + ((start + i) % 2),
                  })),
          }).then(resolve);
        },
      };
      return q;
    },
  };
  return { run: () => m.exports.listCheckinEvents(client, 'current-user'), calls };
}
test('ordinary organizers keep their owner-filtered event list', async () => {
  const f = fixture('organizer');
  assert.deepEqual(await f.run(), [{ id: 'owned' }]);
  assert.ok(!f.calls.includes('events'));
  assert.deepEqual(f.calls.at(-1), ['owned', 'current-user']);
});
test('super admin can load events from other owners with pagination', async () => {
  const f = fixture('super_admin', { count: 501 });
  const rows = await f.run();
  assert.equal(rows.length, 501);
  assert.deepEqual(
    f.calls.filter((c) => Array.isArray(c) && c[0] === 'range'),
    [
      ['range', 0, 499],
      ['range', 500, 999],
    ],
  );
  assert.ok(!f.calls.some((c) => Array.isArray(c) && c[0] === 'owned'));
});
test('role errors fail closed and event failures are not disguised as empty lists', async () => {
  const f = fixture('super_admin', { roleError: true });
  await assert.rejects(f.run(), /droits/);
  assert.ok(!f.calls.includes('events'));
  await assert.rejects(fixture('super_admin', { eventsError: true }).run(), /charger/);
});

test('super admin labels distinguish owners and missing names without exposing email', async () => {
  const f = fixture('super_admin', { count: 2 });
  const rows = await f.run();
  assert.equal(rows[0].ownerName, 'Compte Alpha');
  assert.equal(rows[1].ownerName, 'Compte sans nom');
  assert.ok(!('email' in rows[0]));
  await assert.rejects(fixture('super_admin', { ownerError: true }).run(), /noms des comptes/);
});
