import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
let PGlite;
try {
  ({ PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite'));
} catch {}
const id = (n) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
test(
  'owner sync requires an unlocked owned invitation, previews then imports once and preserves existing links/responses',
  { skip: !PGlite },
  async () => {
    const db = new PGlite(),
      owner = id(1),
      other = id(2),
      admin = id(3),
      event = id(10),
      foreign = id(11),
      trial = id(12),
      blocked = id(13);
    const migration = (n) => readFileSync(new URL('../supabase/migrations/' + n, import.meta.url), 'utf8');
    const run = async (user, fn, role = 'authenticated') => {
      await db.exec('SET ROLE ' + role);
      await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user || '']);
      try {
        return await fn();
      } finally {
        await db.exec('RESET ROLE');
      }
    };
    const sync = async (confirm = false, ev = event, version = 1, ceremony = 'civil') => {
      let expected = null;
      if (confirm)
        expected = (
          await db.query('SELECT sync_own_guest_plan($1,$2,$3,false,NULL) result', [version, ceremony, ev])
        ).rows[0].result.signature;
      return db.query('SELECT sync_own_guest_plan($1,$2,$3,$4,$5) result', [
        version,
        ceremony,
        ev,
        confirm,
        expected,
      ]);
    };
    const guest = {
      id: id(20),
      name: 'Famille Test',
      people: 2,
      phone: '+243990000001',
      group: 'Parents',
      ceremonies: ['civil'],
    };
    const plan = { schedule: [{ ceremony: 'civil', date: '2027-06-10' }], guests: [guest], seating: [{ ceremony: 'general', enabled: true, tables: [{ id: id(30), name: 'Parents', capacity: 8 }], assignments: [{ guestId: guest.id, tableId: id(30) }] }] };
    try {
      await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;GRANT USAGE ON SCHEMA auth TO anon,authenticated;
 CREATE TABLE users(id uuid PRIMARY KEY,role text,full_name text,email text);CREATE FUNCTION is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$SELECT EXISTS(SELECT 1 FROM users WHERE id=auth.uid() AND role='super_admin')$$;
 CREATE TABLE events(id uuid PRIMARY KEY,user_id uuid,title text,guest_limit integer,is_blocked boolean DEFAULT false,created_at timestamptz DEFAULT now());
 CREATE TABLE event_settings(event_id uuid PRIMARY KEY REFERENCES events(id),payload jsonb NOT NULL DEFAULT '{}');
 CREATE TABLE guests(id uuid PRIMARY KEY,event_id uuid REFERENCES events(id),name text,phone text,group_name text,adults integer,children integer,status text,table_number text,token text);
 ALTER TABLE guests ENABLE ROW LEVEL SECURITY;CREATE POLICY owner_manages ON guests FOR ALL TO authenticated USING(is_super_admin() OR EXISTS(SELECT 1 FROM events WHERE id=guests.event_id AND user_id=auth.uid()));GRANT SELECT ON users,events TO authenticated;GRANT ALL ON guests TO authenticated;`);
      for (const [u, role] of [
        [owner, 'organizer'],
        [other, 'organizer'],
        [admin, 'super_admin'],
      ]) {
        await db.query('INSERT INTO auth.users VALUES($1)', [u]);
        await db.query('INSERT INTO users VALUES($1,$2,$3,$4)', [u, role, role, role + '@example.test']);
      }
      for (const n of [
        '022_eventia_acquisition.sql',
        '023_eventia_acquisition_updates.sql',
        '028_tiered_invitation_pricing.sql',
        '029_guest_planning.sql',
        '030_guest_planning_tables_import.sql',
        '010_guest_packs.sql',
        '032_owner_guest_sync.sql',
      ])
        await db.exec(migration(n));
      await db.exec(migration('032_owner_guest_sync.sql'));
      await db.exec(migration('033_general_guest_seating.sql'));
      for (const [e, u, limit, block] of [
        [event, owner, 10, false],
        [foreign, other, 10, false],
        [trial, owner, 3, false],
        [blocked, owner, 10, true],
      ]) {
        await db.query('INSERT INTO events(id,user_id,title,guest_limit,is_blocked) VALUES($1,$2,$3,$4,$5)', [
          e,
          u,
          'Invitation',
          limit,
          block,
        ]);
        await db.query("INSERT INTO event_settings VALUES($1,'{}')", [e]);
      }
      await run(owner, () => db.query('SELECT * FROM save_guest_plan($1,0,NULL)', [plan]));
      await assert.rejects(
        run(null, () => sync(), 'anon'),
        /permission denied/,
      );
      for (const e of [foreign, trial, blocked])
        await assert.rejects(
          run(owner, () => sync(false, e)),
          /order_not_authorized/,
        );
      await assert.rejects(
        run(other, () => sync()),
        /plan_conflict/,
      );
      await assert.rejects(
        run(owner, () => sync(false, event, 2)),
        /plan_conflict/,
      );
      const preview = (await run(owner, () => sync())).rows[0].result;
      assert.equal(preview.guests[0].table, 'Parents');
      assert.equal(preview.added, 1);
      assert.equal((await db.query('SELECT count(*)::int n FROM guests')).rows[0].n, 0);
      await assert.rejects(
        run(owner, () => db.query("SELECT sync_own_guest_plan(1,'civil',$1,true,NULL)", [event])),
        /sync_preview_changed/,
      );
      await db.query('UPDATE events SET guest_limit=11 WHERE id=$1', [event]);
      await assert.rejects(
        run(owner, () =>
          db.query('SELECT sync_own_guest_plan($1,$2,$3,true,$4)', [1, 'civil', event, preview.signature]),
        ),
        /sync_preview_changed/,
      );
      await db.query('UPDATE events SET guest_limit=10 WHERE id=$1', [event]);
      await run(owner, () => sync(true));
      const saved = (await db.query('SELECT * FROM guests')).rows[0];
      assert.ok(saved.token);
      assert.equal(saved.table_number, 'Parents');
      assert.equal(saved.event_id, event);
      await db.query(
        "UPDATE guests SET name='Target edit',status='confirmed',phone='target-phone' WHERE id=$1",
        [saved.id],
      );
      const repeat = (await run(owner, () => sync(true))).rows[0].result;
      assert.equal(repeat.added, 0);
      assert.equal(repeat.skipped, 1);
      const again = (await db.query('SELECT * FROM guests')).rows[0];
      assert.equal(again.token, saved.token);
      assert.equal(again.status, 'confirmed');
      assert.equal(again.name, 'Target edit');
      assert.equal(again.phone, 'target-phone');
      await db.query('DELETE FROM guests WHERE id=$1', [saved.id]);
      assert.equal(
        (await run(owner, () => sync(true))).rows[0].result.added,
        0,
        'deleted target never silently recreated',
      );
      const next = { ...plan, guests: [guest, { ...guest, id: id(21), name: 'New guest' }] };
      await run(owner, () => db.query('SELECT * FROM save_guest_plan($1,1,NULL)', [next]));
      assert.equal((await run(owner, () => sync(true, event, 2))).rows[0].result.added, 1);
      const latestPlan = {
        ...next,
        guests: [...next.guests, { ...guest, id: id(25), name: 'Existing target' }],
      };
      await db.query(
        "INSERT INTO guests(id,event_id,name,status,token,adults,children)VALUES($1,$2,'Existing target','confirmed','keep-existing-token',1,0)",
        [id(26), event],
      );
      await run(owner, () => db.query('SELECT * FROM save_guest_plan($1,2,NULL)', [latestPlan]));
      const matchPreview = (await run(owner, () => sync(false, event, 3))).rows[0].result;
      assert.equal(matchPreview.matched, 1);
      assert.equal(matchPreview.added, 0);
      await run(owner, () => sync(true, event, 3));
      assert.equal(
        (await db.query('SELECT token FROM guests WHERE id=$1', [id(26)])).rows[0].token,
        'keep-existing-token',
      );
      await db.query('UPDATE events SET is_blocked=true WHERE id=$1', [event]);
      assert.equal((await run(owner, () => db.query('SELECT * FROM guests'))).rows.length, 0);
      await assert.rejects(
        run(owner, () => sync(true, event, 3)),
        /order_not_authorized/,
      );
      await assert.rejects(
        run(owner, () =>
          db.query("INSERT INTO guests(id,event_id,name) VALUES($1,$2,'Forbidden')", [id(99), event]),
        ),
        /row-level security/,
      );
      assert.equal(
        (await run(admin, () => db.query('SELECT * FROM guests'))).rows.length,
        2,
        'admin access retained',
      );
      await db.query('UPDATE events SET is_blocked=false WHERE id=$1', [event]);
      assert.equal((await run(owner, () => db.query('SELECT * FROM guests'))).rows.length, 2);
      assert.equal(
        (await db.query('SELECT document FROM guest_plans WHERE owner_id=$1', [owner])).rows[0].document
          .guests.length,
        3,
      );
    } finally {
      await db.close();
    }
  },
);
