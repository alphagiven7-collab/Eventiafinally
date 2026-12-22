import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url),
  ts = require('typescript');
require.extensions['.ts'] = (m, f) =>
  m._compile(
    ts.transpileModule(readFileSync(f, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    f,
  );
const {
  guestPlanSchema,
  cleanSeating,
  setCeremonySeating,
  assignCeremonies,
  tableOccupancy,
  generalSeating,
  generalTableName,
  placeGuests,
  updateSchedule,
  guestPlanCsv,
} = require('../src/lib/guest-planning/model.ts');
const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const guest = {
  id: id(1),
  name: 'Famille exemple',
  people: 4,
  group: 'Famille',
  phone: '',
  ceremonies: ['civil', 'religious'],
};
const table = { id: id(2), name: 'Parents', capacity: 8 };
const plan = {
  schedule: [
    { ceremony: 'civil', date: null },
    { ceremony: 'religious', date: null },
  ],
  guests: [guest],
  seating: [
    {
      ceremony: 'civil',
      enabled: true,
      tables: [table],
      assignments: [{ guestId: guest.id, tableId: table.id }],
    },
  ],
};
test('table placement is optional, independent per ceremony, reversible and counts people', () => {
  assert.equal(guestPlanSchema.safeParse({ ...plan, seating: undefined }).success, true);
  assert.equal(tableOccupancy(plan, plan.seating[0], table.id), 4);
  const hidden = setCeremonySeating(plan, {
    ...plan.seating[0],
    enabled: false,
  });
  assert.equal(hidden.seating[0].assignments.length, 1);
  const religious = setCeremonySeating(hidden, {
    ceremony: 'religious',
    enabled: true,
    tables: [{ ...table, id: id(3) }],
    assignments: [{ guestId: guest.id, tableId: id(3) }],
  });
  assert.equal(guestPlanSchema.safeParse(religious).success, true);
  assert.equal(religious.seating.length, 2);
  assert.equal(
    assignCeremonies(religious, [guest.id], ['religious']).seating.find(
      (s) => s.ceremony === 'civil',
    ).assignments.length,
    0,
  );
  assert.equal(cleanSeating({ ...plan, guests: [] }).seating[0].assignments.length, 0);
  assert.equal(
    cleanSeating({ ...plan, seating: [{ ...plan.seating[0], tables: [] }] }).seating[0].assignments
      .length,
    0,
  );
});
test('rejects duplicate tables, duplicate placement and attendance mismatches', () => {
  for (const seating of [
    [{ ...plan.seating[0], tables: [table, table] }],
    [
      {
        ...plan.seating[0],
        assignments: [plan.seating[0].assignments[0], plan.seating[0].assignments[0]],
      },
    ],
    [
      {
        ...plan.seating[0],
        assignments: [{ guestId: id(90), tableId: table.id }],
      },
    ],
    [{ ...plan.seating[0], ceremony: 'customary' }],
  ])
    assert.equal(guestPlanSchema.safeParse({ ...plan, seating }).success, false);
});
let PGlite;
try {
  ({ PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite'));
} catch (e) {
  if (e.code !== 'MODULE_NOT_FOUND') throw e;
}
test(
  'real SQL validates seating and admin-only atomic imports without overwriting or duplicate guests',
  { skip: !PGlite && 'PGlite required' },
  async () => {
    const db = new PGlite();
    const owner = id(10),
      admin = id(11),
      other = id(12),
      event = id(20),
      event2 = id(21),
      foreign = id(22);
    const run = async (user, fn, role = 'authenticated') => {
      await db.exec(`SET ROLE ${role}`);
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user || '']);
      try {
        return await fn();
      } finally {
        await db.exec('RESET ROLE');
      }
    };
    const rpc = (confirm = false, version = 1, ev = event, ceremony = 'civil') =>
      db.query('SELECT public.admin_import_guest_plan($1,$2,$3,$4,$5) AS result', [
        owner,
        version,
        ceremony,
        ev,
        confirm,
      ]);
    const migration = (n) =>
      readFileSync(new URL(`../supabase/migrations/${n}`, import.meta.url), 'utf8');
    try {
      await db.exec(`CREATE ROLE anon NOLOGIN;CREATE ROLE authenticated NOLOGIN;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO anon,authenticated;
 CREATE TABLE public.users(id uuid PRIMARY KEY,role text,full_name text,email text);
 CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM users WHERE id=auth.uid() AND role='super_admin')$$;
 CREATE TABLE public.events(id uuid PRIMARY KEY,user_id uuid,title text,guest_limit integer,is_blocked boolean DEFAULT false,created_at timestamptz DEFAULT now());
 CREATE TABLE public.event_settings(event_id uuid PRIMARY KEY REFERENCES events(id),payload jsonb NOT NULL DEFAULT '{}');
 CREATE TABLE public.guests(id uuid PRIMARY KEY,event_id uuid REFERENCES events(id),name text,phone text,group_name text,adults integer,children integer,status text,table_number text,token text);
 `);
      for (const u of [owner, admin, other])
        await db.query('INSERT INTO auth.users VALUES($1)', [u]);
      await db.query(
        "INSERT INTO users VALUES($1,'organizer','Client','client@example.test'),($2,'super_admin','Admin','admin@example.test'),($3,'organizer','Other','other@example.test')",
        [owner, admin, other],
      );
      for (const n of [
        '022_eventia_acquisition.sql',
        '023_eventia_acquisition_updates.sql',
        '028_tiered_invitation_pricing.sql',
        '029_guest_planning.sql',
        '030_guest_planning_tables_import.sql',
      ])
        await db.exec(migration(n));
      await db.exec(migration('030_guest_planning_tables_import.sql'));
      await db.exec(migration('033_general_guest_seating.sql'));
      await db.exec(migration('010_guest_packs.sql'));
      const general = {
        schedule: [],
        guests: [{ ...guest, ceremonies: [] }],
        seating: [{ ...plan.seating[0], ceremony: 'general' }],
      };
      assert.equal(
        (await db.query('SELECT valid_guest_plan($1::jsonb) ok', [JSON.stringify(general)])).rows[0]
          .ok,
        true,
      );
      assert.equal(
        (
          await db.query('SELECT valid_guest_plan($1::jsonb) ok', [
            JSON.stringify({
              ...general,
              seating: [
                {
                  ...general.seating[0],
                  assignments: [{ guestId: id(99), tableId: table.id }],
                },
              ],
            }),
          ])
        ).rows[0].ok,
        false,
      );
      assert.equal(
        (
          await db.query('SELECT valid_guest_plan($1::jsonb) ok', [
            JSON.stringify({
              ...general,
              seating: [{ ...general.seating[0], ceremony: 'invalid' }],
            }),
          ])
        ).rows[0].ok,
        false,
      );

      await db.query(
        "INSERT INTO events(id,user_id,title,guest_limit) VALUES($1,$2,'Civil',10),($3,$2,'Religieux',10),($4,$5,'Autre',10)",
        [event, owner, event2, foreign, other],
      );
      for (const e of [event, event2, foreign])
        await db.query("INSERT INTO event_settings VALUES($1,'{}')", [e]);
      assert.equal(
        (await db.query('SELECT valid_guest_plan($1::jsonb) AS ok', [JSON.stringify(plan)])).rows[0]
          .ok,
        true,
      );
      for (const bad of [
        {
          ...plan,
          seating: [
            {
              ...plan.seating[0],
              assignments: [{ guestId: id(99), tableId: table.id }],
            },
          ],
        },
        { ...plan, seating: [{ ...plan.seating[0], tables: [table, table] }] },
      ])
        assert.equal(
          (await db.query('SELECT valid_guest_plan($1::jsonb) AS ok', [JSON.stringify(bad)]))
            .rows[0].ok,
          false,
        );
      await run(owner, () =>
        db.query('SELECT * FROM save_guest_plan($1::jsonb,0,NULL)', [JSON.stringify(plan)]),
      );
      await assert.rejects(
        run(owner, () => rpc()),
        /admin_required/,
      );
      await assert.rejects(run(null, () => rpc(), 'anon'));
      await assert.rejects(
        run(admin, () => rpc()),
        /order_not_authorized/,
      );
      // Order creation does not claim money or event permissions and is idempotent.
      const order = (
        await run(admin, () =>
          db.query("SELECT admin_order_guest_plan($1,1,'Client','+243990000001') AS id", [owner]),
        )
      ).rows[0].id;
      assert.equal(
        (
          await run(admin, () =>
            db.query("SELECT admin_order_guest_plan($1,1,'Client','+243990000001') AS id", [owner]),
          )
        ).rows[0].id,
        order,
      );
      const orderRow = (await db.query('SELECT * FROM service_requests WHERE id=$1', [order]))
        .rows[0];
      assert.equal(orderRow.payment_status, 'not_received');
      assert.equal(orderRow.commercial_status, 'discussion');
      assert.equal(
        (
          await db.query('SELECT preparation_only FROM acquisition_planning_overview WHERE id=$1', [
            order,
          ])
        ).rows[0].preparation_only,
        false,
      );
      await assert.rejects(
        run(admin, () => rpc()),
        /order_not_authorized/,
      );
      await db.query(
        "UPDATE service_requests SET commercial_status='accepted',payment_status='deposit_received' WHERE id=$1",
        [order],
      );
      await db.query('UPDATE guest_plans SET order_created_at=NULL WHERE owner_id=$1', [owner]);
      assert.equal(
        (
          await db.query('SELECT preparation_only FROM acquisition_planning_overview WHERE id=$1', [
            order,
          ])
        ).rows[0].preparation_only,
        false,
        'accepted / paid requests never disappear from existing orders',
      );
      const preview = (await run(admin, () => rpc())).rows[0].result;
      assert.equal(preview.added, 1);
      assert.equal(preview.guests[0].people, 4);
      assert.equal(preview.guests[0].table, 'Parents');
      // General seating is a fallback, not an override of an explicit ceremony plan.
      await db.exec('BEGIN');
      const generalPlan = { ...plan, seating: [{ ...plan.seating[0], ceremony: 'general' }] };
      await db.query('UPDATE guest_plans SET document=$1 WHERE owner_id=$2', [generalPlan, owner]);
      assert.equal((await run(admin, () => rpc())).rows[0].result.guests[0].table, 'Parents');
      await db.query('UPDATE guest_plans SET document=$1 WHERE owner_id=$2', [{ ...generalPlan, seating: [...generalPlan.seating, { ...plan.seating[0], enabled: false }] }, owner]);
      assert.equal((await run(admin, () => rpc())).rows[0].result.guests[0].table, null);
      await db.exec('ROLLBACK');

      assert.equal(
        (await db.query('SELECT count(*)::integer AS n FROM guests')).rows[0].n,
        0,
        'preview does not write',
      );
      await assert.rejects(
        run(admin, () => rpc(false, 1, foreign)),
        /order_not_authorized/,
      );
      await assert.rejects(
        run(admin, () => rpc(false, 2)),
        /plan_conflict/,
      );
      await db.query('UPDATE events SET guest_limit=3 WHERE id=$1', [event]);
      await assert.rejects(
        run(admin, () => rpc()),
        /order_not_authorized/,
      );
      await db.query('UPDATE events SET guest_limit=10 WHERE id=$1', [event]);
      const imported = (await run(admin, () => rpc(true))).rows[0].result;
      assert.equal(imported.added, 1);
      const target = (await db.query('SELECT * FROM guests WHERE event_id=$1', [event])).rows[0];
      assert.equal(target.adults, 4);
      assert.equal(target.table_number, 'Parents');
      assert.ok(target.token);
      assert.deepEqual(
        (await db.query('SELECT payload FROM event_settings WHERE event_id=$1', [event])).rows[0]
          .payload.tables,
        [{ name: 'Parents', seats: 8 }],
      );
      await db.query(
        "UPDATE guests SET name='Client edit',status='confirmed',table_number='New table' WHERE id=$1",
        [target.id],
      );
      assert.equal((await run(admin, () => rpc(true))).rows[0].result.added, 0);
      assert.equal(
        (await db.query('SELECT name FROM guests WHERE id=$1', [target.id])).rows[0].name,
        'Client edit',
      );
      await db.query('DELETE FROM guests WHERE id=$1', [target.id]);
      assert.equal(
        (await run(admin, () => rpc(true))).rows[0].result.added,
        0,
        'deleted imported guest must not be recreated',
      );
      await assert.rejects(
        run(admin, () => rpc(false, 1, event2, 'civil')),
        /ceremony_already_mapped/,
      );
      await run(admin, () => rpc(true, 1, event2, 'religious'));
      assert.equal(
        (await db.query('SELECT table_number FROM guests WHERE event_id=$1', [event2])).rows[0]
          .table_number,
        null,
        'no seating enabled for religious ceremony',
      );
      await assert.rejects(
        run(owner, () => db.query('SELECT admin_guest_preparations()')),
        /admin_required/,
      );
      const list = (await run(admin, () => db.query('SELECT admin_guest_preparations() AS list')))
        .rows[0].list;
      assert.equal(list.total, 1);
      assert.equal(list.items[0].people, 4);

      // A later import adds only new source IDs. Capacity or table conflicts roll back the entire operation.
      const nextPlan = {
        ...plan,
        guests: [guest, { ...guest, id: id(4), name: 'New family' }],
        seating: [
          {
            ...plan.seating[0],
            assignments: [...plan.seating[0].assignments, { guestId: id(4), tableId: table.id }],
          },
        ],
      };
      await run(owner, () =>
        db.query('SELECT * FROM save_guest_plan($1::jsonb,1,NULL)', [JSON.stringify(nextPlan)]),
      );
      await db.query('UPDATE event_settings SET payload=$2::jsonb WHERE event_id=$1', [
        event,
        JSON.stringify({ tables: [{ name: 'Table Parents', seats: 2 }] }),
      ]);
      await assert.rejects(
        run(admin, () => rpc(true, 2)),
        /table_conflict/,
      );
      assert.equal(
        (await db.query('SELECT count(*)::integer AS n FROM guests WHERE event_id=$1', [event]))
          .rows[0].n,
        0,
      );
      await db.query('UPDATE event_settings SET payload=$2::jsonb WHERE event_id=$1', [
        event,
        JSON.stringify({ tables: [{ name: 'Table Parents', seats: 8 }] }),
      ]);
      await db.query(
        "INSERT INTO guests(id,event_id,name,adults,children,table_number) VALUES($1,$2,'Existing guest',6,0,'Parents')",
        [id(70), event],
      );
      await assert.rejects(
        run(admin, () => rpc(true, 2)),
        /table_capacity_exceeded/,
      );
      await db.query('DELETE FROM guests WHERE id=$1', [id(70)]);
      const added = (await run(admin, () => rpc(true, 2))).rows[0].result;
      assert.equal(added.added, 1);
      assert.equal(added.skipped, 1);
      assert.equal(
        (await db.query('SELECT table_number FROM guests WHERE event_id=$1', [event])).rows[0]
          .table_number,
        'Table Parents',
        'preserves the exact label of an existing target table',
      );
      assert.equal(
        (await db.query('SELECT count(*)::integer AS n FROM guests WHERE event_id=$1', [event]))
          .rows[0].n,
        1,
      );
      assert.equal(
        (await db.query('SELECT document FROM guest_plans WHERE owner_id=$1', [owner])).rows[0]
          .document.guests.length,
        2,
        'import preserves preparation',
      );
      await run(admin, () =>
        db.query("SELECT admin_followup_guest_plan($1,$2,now(),'Appeler demain')", [owner, admin]),
      );
      assert.equal(
        (
          await run(admin, () =>
            db.query("SELECT admin_guest_preparations(1,'overdue','') AS list"),
          )
        ).rows[0].list.total,
        1,
      );
      assert.equal(
        (await run(other, () => db.query('SELECT * FROM guest_plan_activities'))).rows.length,
        0,
      );
    } finally {
      await db.close();
    }
  },
);

test('export includes each ceremony table only while placement is enabled', () => {
  const { guestPlanCsv } = require('../src/lib/guest-planning/model.ts');
  assert.match(guestPlanCsv(plan), /Parents/);
  const hidden = { ...plan, seating: [{ ...plan.seating[0], enabled: false }] };
  assert.equal(guestPlanCsv(hidden).includes('"Parents"'), false);
});

test('general seating places households without ceremonies and survives schedule changes', () => {
  const unscoped = { schedule: [], guests: [{ ...guest, ceremonies: [] }] };
  const section = { ...generalSeating(unscoped), tables: [table] };
  const placed = placeGuests(unscoped, section, [guest.id], table.id);
  assert.equal(guestPlanSchema.safeParse(placed).success, true);
  assert.equal(generalTableName(placed, guest.id), 'Parents');
  assert.equal(tableOccupancy(placed, generalSeating(placed), table.id), 4);
  assert.deepEqual(updateSchedule(placed, []).seating, placed.seating);
  assert.equal(generalSeating(cleanSeating({ ...placed, guests: [] })).assignments.length, 0);
  assert.equal(
    generalSeating(placeGuests(placed, generalSeating(placed), [guest.id], '')).assignments.length,
    0,
  );
  assert.equal(placeGuests(placed, generalSeating(placed), [guest.id], id(999)), placed);
  assert.match(guestPlanCsv(placed), /Table principale/);
  assert.match(guestPlanCsv(placed), /Parents/);
});

test('general bulk placement is idempotent, counts whole families, preserves ceremony tables', () => {
  const source = {
    ...plan,
    guests: [guest, { ...guest, id: id(3), people: 2, ceremonies: [] }],
  };
  const section = { ...generalSeating(source), tables: [table] };
  const placed = placeGuests(source, section, [guest.id, id(3), id(999)], table.id);
  assert.equal(guestPlanSchema.safeParse(placed).success, true);
  assert.equal(tableOccupancy(placed, generalSeating(placed), table.id), 6);
  assert.deepEqual(
    placed.seating.find((s) => s.ceremony === 'civil'),
    plan.seating[0],
  );
  assert.equal(
    generalSeating(placeGuests(placed, generalSeating(placed), [guest.id], table.id)).assignments
      .length,
    2,
  );
  const removed = updateSchedule(placed, []);
  assert.equal(removed.seating.length, 1);
  assert.equal(generalTableName(removed, guest.id), 'Parents');
  assert.equal(
    guestPlanSchema.safeParse({
      ...placed,
      seating: [...placed.seating, generalSeating(placed)],
    }).success,
    false,
  );
});
