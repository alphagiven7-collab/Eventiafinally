import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const readMigration = (name) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const sourceNames = ['024_admin_field_protection.sql', '025_request_deletion.sql', '026_invitation_rsvp_safety.sql'];
const bundle = readFileSync(new URL('../supabase/releases/2026-12-11-production.sql', import.meta.url), 'utf8');

test('the production release embeds exactly migrations 024–026 in one transaction', () => {
  let envelope = bundle;
  let previousOffset = -1;
  for (const name of sourceNames) {
    const block = `-- BEGIN SOURCE: ${name}\n${readMigration(name)}-- END SOURCE: ${name}\n`;
    const offset = bundle.indexOf(block);
    assert.ok(offset > previousOffset, `${name} must be included byte-for-byte in migration order`);
    assert.equal(bundle.indexOf(block, offset + block.length), -1, `${name} must appear only once`);
    envelope = envelope.replace(block, '');
    previousOffset = offset;
  }
  const transaction = envelope.split('\n').filter((line) => !line.startsWith('--')).join('\n').trim();
  assert.match(transaction, /^BEGIN;\s+COMMIT;$/);
});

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

test('the full production transaction applies to the existing schema and retains its data', {
  skip: PGlite ? false : 'Install PGlite locally or set PGLITE_MODULE to run SQL regression checks',
}, async (t) => {
  const db = new PGlite();
  const organizer = '30000000-0000-4000-8000-000000000001';
  const admin = '30000000-0000-4000-8000-000000000002';
  const event = '30000000-0000-4000-8000-000000000003';
  const blockedEvent = '30000000-0000-4000-8000-000000000004';
  let request;
  let lead;

  async function asRole(role, user, operation) {
    assert.ok(['anon', 'authenticated'].includes(role));
    await db.exec(`SET ROLE ${role}`);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user || '']);
    try {
      return await operation();
    } finally {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
    }
  }

  async function rowCounts() {
    const counts = {};
    for (const table of ['users', 'events', 'guests', 'service_requests', 'acquisition_leads', 'request_activities']) {
      counts[table] = (await db.query(`SELECT count(*)::integer AS total FROM public.${table}`)).rows[0].total;
    }
    return counts;
  }

  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    `);
    await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
    // Explicit installed prerequisites; intentionally omit historical reset scripts.
    for (const name of [
      '006_hosted_invitation.sql', '007_hosted_guests.sql', '008_guestbook_and_table.sql',
      '009_checkin_and_rsvp.sql', '010_guest_packs.sql', '011_rsvp_returns_row.sql',
      '012_admin_read.sql', '013_admin_unlock.sql', '015_admin_event_powers.sql',
      '017_guest_drinks.sql', '018_admin_superuser.sql', '019_checkin_event_scope.sql',
      '020_guest_family_side.sql', '021_invitation_view_counts.sql', '022_eventia_acquisition.sql',
      '023_eventia_acquisition_updates.sql', '023_super_admin_event_access.sql',
    ]) await db.exec(readMigration(name));

    await db.query('INSERT INTO auth.users (id, email) VALUES ($1, $2), ($3, $4)', [organizer, 'organizer@example.org', admin, 'admin@example.org']);
    await db.query('INSERT INTO public.users (id, role) VALUES ($1, $2), ($3, $4)', [organizer, 'organizer', admin, 'super_admin']);
    await db.query('INSERT INTO public.events (id, user_id, slug, title, is_published, guest_limit, is_blocked) VALUES ($1, $2, $3, $4, true, 53, false), ($5, $2, $6, $7, true, 53, true)', [event, organizer, 'release-open', 'Open event', blockedEvent, 'release-blocked', 'Blocked event']);
    await db.query('INSERT INTO public.guests (event_id, name, token, adults, children) VALUES ($1, $2, $3, 2, 3), ($4, $5, $6, 2, 1)', [event, 'Family', 'release-family', blockedEvent, 'Blocked', 'release-blocked']);
    const submission = await asRole('anon', null, () => db.query(`
      SELECT * FROM public.submit_acquisition_request(
        '40000000-0000-4000-8000-000000000001', 'Release test', '+243990000003', '+243990000003',
        true, 'quick', '{"quantityMode":"exact","quantity":49}'::jsonb, 49, 49, true, '{}'::jsonb, ''
      )
    `));
    request = submission.rows[0].request_id;
    lead = (await db.query('SELECT lead_id FROM public.service_requests WHERE id = $1', [request])).rows[0].lead_id;
    const before = await rowCounts();
    await db.exec(bundle);

    await t.test('the combined transaction retains all pre-existing application rows', async () => {
      assert.deepEqual(await rowCounts(), before);
    });

    await t.test('the combined guards reject self-promotion and owner limit changes', async () => {
      await asRole('authenticated', organizer, async () => {
        await assert.rejects(db.query("UPDATE public.users SET role = 'super_admin' WHERE id = $1", [organizer]), /ADMIN_ROLE_REQUIRED/);
        await assert.rejects(db.query('UPDATE public.events SET guest_limit = 1000 WHERE id = $1', [event]), /ADMIN_EVENT_FIELDS_REQUIRED/);
        await db.query('UPDATE public.events SET title = $1 WHERE id = $2', ['Owner edit', event]);
      });
      assert.equal((await db.query('SELECT guest_limit FROM public.events WHERE id = $1', [event])).rows[0].guest_limit, 53);
    });

    await t.test('RSVP keeps the invited household and blocks unavailable invitation RPCs', async () => {
      await asRole('anon', null, async () => {
        await db.query("SELECT * FROM public.submit_guest_rsvp('release-family', 'confirmed')");
        assert.equal((await db.query("SELECT * FROM public.lookup_guest_by_token('release-blocked')")).rows.length, 0);
        await assert.rejects(db.query("SELECT * FROM public.submit_guest_rsvp('release-blocked', 'confirmed')"), /EVENT_NOT_PUBLISHED/);
      });
      assert.deepEqual((await db.query("SELECT adults, children FROM public.guests WHERE token = 'release-family'")).rows[0], { adults: 2, children: 3 });
    });

    await t.test('selective admin deletion retains the prospect in the combined schema', async () => {
      await asRole('authenticated', organizer, async () => {
        assert.equal((await db.query('DELETE FROM public.service_requests WHERE id = $1 RETURNING id', [request])).rows.length, 0);
      });
      await asRole('authenticated', admin, async () => {
        assert.deepEqual((await db.query('DELETE FROM public.service_requests WHERE id = $1 RETURNING id', [request])).rows, [{ id: request }]);
      });
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [request])).rows[0].total, 0);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.acquisition_leads WHERE id = $1', [lead])).rows[0].total, 1);
    });

    await t.test('reapplying the production transaction preserves its current data', async () => {
      const current = await rowCounts();
      await db.exec(bundle);
      assert.deepEqual(await rowCounts(), current);
    });
  } finally {
    await db.close();
  }
});
