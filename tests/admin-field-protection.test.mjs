import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
let PGlite;
if (process.env.PGLITE_MODULE) {
  ({ PGlite } = require(process.env.PGLITE_MODULE));
  assert.equal(typeof PGlite, 'function', 'PGLITE_MODULE must point to the PGlite package entry');
} else {
  try {
    ({ PGlite } = require('@electric-sql/pglite'));
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
  }
}

// Optional local PostgreSQL WASM runner; never connects to a hosted database.
// PGLITE_MODULE may point to an existing installation without adding a project dependency.
test('database guards preserve owner edits and reserve privileged fields to admins', {
  skip: PGlite ? false : 'Install PGlite locally or set PGLITE_MODULE to run SQL regression checks',
}, async (t) => {
  const db = new PGlite();
  const organizer = '00000000-0000-4000-8000-000000000001';
  const admin = '00000000-0000-4000-8000-000000000002';
  const newcomer = '00000000-0000-4000-8000-000000000003';
  const paidEvent = '00000000-0000-4000-8000-000000000010';
  const migration = readFileSync(new URL('../supabase/migrations/024_admin_field_protection.sql', import.meta.url), 'utf8');

  async function asRole(role, user, operation) {
    assert.ok(['authenticated', 'service_role'].includes(role));
    await db.exec(`SET ROLE ${role}`);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user || '']);
    try {
      return await operation();
    } finally {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
    }
  }

  async function denied(sql, parameters = []) {
    await assert.rejects(db.query(sql, parameters), (error) => error.code === '42501');
  }

  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      CREATE TABLE public.users (id uuid PRIMARY KEY, role text DEFAULT 'organizer', full_name text);
      CREATE TABLE public.events (
        id uuid PRIMARY KEY, user_id uuid, title text, guest_limit integer,
        is_blocked boolean DEFAULT false, payment_note text
      );
      CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE
        SECURITY DEFINER SET search_path = public SET row_security = off AS
        $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'super_admin') $$;
      REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
      ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
      ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
      -- Include legacy own-profile access: the guard must also secure future reinstalls.
      CREATE POLICY own_users ON public.users TO authenticated
        USING (id = auth.uid()) WITH CHECK (id = auth.uid());
      CREATE POLICY admin_users ON public.users TO authenticated
        USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
      CREATE POLICY own_events ON public.events TO authenticated
        USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
      CREATE POLICY admin_events ON public.events TO authenticated
        USING (public.is_super_admin()) WITH CHECK (public.is_super_admin());
      GRANT SELECT, INSERT, UPDATE ON public.users, public.events TO authenticated, service_role;
    `);
    await db.query('INSERT INTO public.users (id, role) VALUES ($1, $2), ($3, $4)', [organizer, 'organizer', admin, 'super_admin']);
    await db.query('INSERT INTO public.events (id, user_id, title, guest_limit, is_blocked, payment_note) VALUES ($1, $2, $3, $4, true, $5)', [paidEvent, organizer, 'Paid event', 53, 'Payment verified']);
    await db.exec(migration);

    await t.test('an organizer can edit a profile without changing its role', async () => {
      await asRole('authenticated', organizer, () => db.query('UPDATE public.users SET full_name = $1, role = role WHERE id = $2', ['Organizer', organizer]));
      const { rows } = await db.query('SELECT full_name, role FROM public.users WHERE id = $1', [organizer]);
      assert.deepEqual(rows[0], { full_name: 'Organizer', role: 'organizer' });
    });

    await t.test('an organizer cannot promote an existing profile or insert an admin profile', async () => {
      await asRole('authenticated', organizer, () => denied("UPDATE public.users SET role = 'super_admin' WHERE id = $1", [organizer]));
      await asRole('authenticated', newcomer, () => denied("INSERT INTO public.users (id, role) VALUES ($1, 'super_admin')", [newcomer]));
      await asRole('authenticated', newcomer, () => db.query('INSERT INTO public.users (id) VALUES ($1)', [newcomer]));
      const { rows } = await db.query('SELECT role FROM public.users WHERE id = $1', [newcomer]);
      assert.equal(rows[0].role, 'organizer');
    });

    await t.test('owner inserts keep both legacy NULL and explicit three-invitation trials', async () => {
      await asRole('authenticated', organizer, async () => {
        await db.query('INSERT INTO public.events (id, user_id, title) VALUES ($1, $2, $3)', ['00000000-0000-4000-8000-000000000011', organizer, 'Trial default']);
        await db.query('INSERT INTO public.events (id, user_id, guest_limit) VALUES ($1, $2, 3)', ['00000000-0000-4000-8000-000000000012', organizer]);
      });
      const { rows } = await db.query('SELECT guest_limit FROM public.events WHERE title = $1', ['Trial default']);
      assert.equal(rows[0].guest_limit, null);
    });

    await t.test('owners cannot insert paid limits, blocking flags or payment notes', async () => {
      await asRole('authenticated', organizer, async () => {
        await denied('INSERT INTO public.events (id, user_id, guest_limit) VALUES ($1, $2, 100)', ['00000000-0000-4000-8000-000000000013', organizer]);
        await denied('INSERT INTO public.events (id, user_id, is_blocked) VALUES ($1, $2, true)', ['00000000-0000-4000-8000-000000000013', organizer]);
        await denied("INSERT INTO public.events (id, user_id, payment_note) VALUES ($1, $2, 'Paid')", ['00000000-0000-4000-8000-000000000013', organizer]);
      });
    });

    await t.test('owner edits preserve existing paid limits and blocking information', async () => {
      await asRole('authenticated', organizer, () => db.query('UPDATE public.events SET title = $1, guest_limit = guest_limit WHERE id = $2', ['Edited event', paidEvent]));
      const { rows } = await db.query('SELECT title, guest_limit, is_blocked, payment_note FROM public.events WHERE id = $1', [paidEvent]);
      assert.deepEqual(rows[0], { title: 'Edited event', guest_limit: 53, is_blocked: true, payment_note: 'Payment verified' });
    });

    await t.test('owners cannot raise limits, unblock an event or change payment notes', async () => {
      await asRole('authenticated', organizer, async () => {
        await denied('UPDATE public.events SET guest_limit = 100 WHERE id = $1', [paidEvent]);
        await denied('UPDATE public.events SET is_blocked = false WHERE id = $1', [paidEvent]);
        await denied('UPDATE public.events SET payment_note = NULL WHERE id = $1', [paidEvent]);
      });
    });

    await t.test('a super admin can manage roles and event fields', async () => {
      await asRole('authenticated', admin, async () => {
        await db.query("UPDATE public.users SET role = 'staff' WHERE id = $1", [newcomer]);
        await db.query("UPDATE public.events SET guest_limit = 103, is_blocked = false, payment_note = 'Admin verified' WHERE id = $1", [paidEvent]);
        await db.query('INSERT INTO public.events (id, user_id, guest_limit, is_blocked, payment_note) VALUES ($1, $2, 203, true, $3)', ['00000000-0000-4000-8000-000000000014', organizer, 'Admin-created']);
      });
      assert.equal((await db.query('SELECT role FROM public.users WHERE id = $1', [newcomer])).rows[0].role, 'staff');
      assert.equal((await db.query('SELECT guest_limit FROM public.events WHERE id = $1', [paidEvent])).rows[0].guest_limit, 103);
    });

    await t.test('trusted SQL and server service-role maintenance remain available', async () => {
      await asRole('service_role', null, () => db.query('UPDATE public.events SET guest_limit = 153 WHERE id = $1', [paidEvent]));
      await db.query("UPDATE public.users SET role = 'organizer' WHERE id = $1", [newcomer]);
      assert.equal((await db.query('SELECT guest_limit FROM public.events WHERE id = $1', [paidEvent])).rows[0].guest_limit, 153);
    });

    await t.test('reapplying the additive migration preserves data', async () => {
      await db.exec(migration);
      assert.equal((await db.query('SELECT guest_limit FROM public.events WHERE id = $1', [paidEvent])).rows[0].guest_limit, 153);
    });
  } finally {
    await db.close();
  }
});
