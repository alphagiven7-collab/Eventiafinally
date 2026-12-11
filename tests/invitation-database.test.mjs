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
// PGLITE_MODULE can point to an existing installation without adding a dependency.
test('public invitation RPCs preserve household sizes and respect event availability', {
  skip: PGlite ? false : 'Install PGlite locally or set PGLITE_MODULE to run SQL regression checks',
}, async (t) => {
  const db = new PGlite();
  const migration = (name) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
  const safetyMigration = migration('026_invitation_rsvp_safety.sql');

  async function asAnonymous(operation) {
    await db.exec('SET ROLE anon');
    try {
      return await operation();
    } finally {
      await db.exec('RESET ROLE');
    }
  }

  async function household(token) {
    const { rows } = await db.query('SELECT status, adults, children FROM public.guests WHERE token = $1', [token]);
    return rows[0];
  }

  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE TABLE public.events (
        id uuid PRIMARY KEY, is_published boolean, is_blocked boolean, slug text
      );
      CREATE TABLE public.guests (
        id uuid PRIMARY KEY, event_id uuid, name text, status text,
        adults integer, children integer, token text UNIQUE, table_number text,
        message text, drink_preferences text, checked_in_at timestamptz, updated_at timestamptz
      );
      CREATE TABLE public.rsvps (
        event_id uuid, guest_id uuid, status text, adults integer, children integer, message text
      );
      INSERT INTO public.events VALUES
        ('00000000-0000-0000-0000-000000000001', true, false, 'family-event'),
        ('00000000-0000-0000-0000-000000000002', true, true, 'blocked-event'),
        ('00000000-0000-0000-0000-000000000003', false, false, 'draft-event');
      INSERT INTO public.guests (id, event_id, name, status, adults, children, token, message) VALUES
        ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Family', 'pending', 2, 3, 'family', 'Welcome'),
        ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'Blocked', 'confirmed', 2, 1, 'blocked', 'Private blocked message'),
        ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', 'Draft', 'confirmed', 2, 1, 'draft', 'Private draft message');
    `);

    // Exercise replacement of the actual previous signatures, not only a fresh install.
    for (const name of [
      '008_guestbook_and_table.sql', '009_checkin_and_rsvp.sql',
      '011_rsvp_returns_row.sql', '017_guest_drinks.sql',
    ]) await db.exec(migration(name));
    await db.exec(safetyMigration);

    await t.test('the migration can be reapplied without deleting guest data', async () => {
      await db.exec(safetyMigration);
      assert.deepEqual(await household('family'), { status: 'pending', adults: 2, children: 3 });
      assert.equal((await db.query('SELECT count(*) AS count FROM public.guests')).rows[0].count, 3);
    });

    await t.test('anonymous personal lookup excludes blocked and unpublished events', async () => {
      await asAnonymous(async () => {
        assert.equal((await db.query("SELECT * FROM public.lookup_guest_by_token('family')")).rows.length, 1);
        for (const token of ['blocked', 'draft']) {
          assert.equal((await db.query('SELECT * FROM public.lookup_guest_by_token($1)', [token])).rows.length, 0);
        }
      });
    });

    await t.test('RSVP with omitted or null counts keeps the invited couple and children', async () => {
      await asAnonymous(() => db.query("SELECT * FROM public.submit_guest_rsvp('family', 'confirmed')"));
      assert.deepEqual(await household('family'), { status: 'confirmed', adults: 2, children: 3 });
      await asAnonymous(() => db.query("SELECT * FROM public.submit_guest_rsvp('family', 'declined', NULL, NULL)"));
      assert.deepEqual(await household('family'), { status: 'declined', adults: 2, children: 3 });
    });

    await t.test('explicit zero counts remain valid and attendance history preserves submitted sizes', async () => {
      await asAnonymous(() => db.query("SELECT * FROM public.submit_guest_rsvp('family', 'confirmed', 0, 0)"));
      assert.deepEqual(await household('family'), { status: 'confirmed', adults: 0, children: 0 });
      const { rows } = await db.query('SELECT status, adults, children FROM public.rsvps ORDER BY adults DESC, status');
      assert.deepEqual(rows, [
        { status: 'confirmed', adults: 2, children: 3 },
        { status: 'declined', adults: 2, children: 3 },
        { status: 'confirmed', adults: 0, children: 0 },
      ]);
    });

    await t.test('RSVP and drinks reject blocked or unpublished guests without modifying them', async () => {
      await asAnonymous(async () => {
        for (const token of ['blocked', 'draft']) {
          await assert.rejects(
            db.query("SELECT * FROM public.submit_guest_rsvp($1, 'declined')", [token]),
            (error) => error.code === '42501' && error.message.includes('EVENT_NOT_PUBLISHED'),
          );
          await assert.rejects(
            db.query("SELECT public.save_guest_drinks($1, 'water')", [token]),
            (error) => error.code === '42501' && error.message.includes('EVENT_NOT_PUBLISHED'),
          );
        }
      });
      for (const token of ['blocked', 'draft']) {
        assert.deepEqual(await household(token), { status: 'confirmed', adults: 2, children: 1 });
        const { rows } = await db.query('SELECT drink_preferences FROM public.guests WHERE token = $1', [token]);
        assert.equal(rows[0].drink_preferences, null);
      }
    });

    await t.test('anonymous drinks remain available for an open invitation', async () => {
      await asAnonymous(() => db.query("SELECT public.save_guest_drinks('family', 'water,tea')"));
      const { rows } = await db.query("SELECT drink_preferences FROM public.guests WHERE token = 'family'");
      assert.equal(rows[0].drink_preferences, 'water,tea');
    });

    await t.test('guestbook calls with either one or two arguments hide blocked and draft names/messages', async () => {
      await asAnonymous(async () => {
        const open = await db.query("SELECT * FROM public.list_event_guestbook('family-event')");
        assert.deepEqual(open.rows, [{ guest_name: 'Family', message: 'Welcome' }]);
        for (const slug of ['blocked-event', 'draft-event']) {
          assert.equal((await db.query('SELECT * FROM public.list_event_guestbook($1)', [slug])).rows.length, 0);
          assert.equal((await db.query('SELECT * FROM public.list_event_guestbook($1, 10)', [slug])).rows.length, 0);
        }
      });
    });

    await t.test('invalid attendance status is refused', async () => {
      await asAnonymous(() => assert.rejects(
        db.query("SELECT * FROM public.submit_guest_rsvp('family', NULL)"),
        /INVALID_STATUS/,
      ));
    });
  } finally {
    await db.close();
  }
});
