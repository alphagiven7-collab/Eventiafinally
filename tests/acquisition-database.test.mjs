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

// Runs exclusively against ephemeral PostgreSQL WASM, never a hosted database.
test('acquisition submission and selective admin deletion enforce the actual SQL policies', {
  skip: PGlite ? false : 'Install PGlite locally or set PGLITE_MODULE to run SQL regression checks',
}, async (t) => {
  const db = new PGlite();
  const organizer = '10000000-0000-4000-8000-000000000001';
  const admin = '10000000-0000-4000-8000-000000000002';
  const staff = '10000000-0000-4000-8000-000000000003';
  const firstKey = '20000000-0000-4000-8000-000000000001';
  const secondKey = '20000000-0000-4000-8000-000000000002';
  const thirdKey = '20000000-0000-4000-8000-000000000003';
  const fourthKey = '20000000-0000-4000-8000-000000000004';
  const fifthKey = '20000000-0000-4000-8000-000000000005';
  const historicalKey = '20000000-0000-4000-8000-000000000006';
  let firstRequest;
  let secondRequest;
  let firstLead;
  let historicalRequest;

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

  async function submit(key, phone, answers = {}, quantity = 49) {
    const { rows } = await db.query(`
      SELECT * FROM public.submit_acquisition_request(
        $1::uuid, $2::text, $3::text, $4::text, true, 'quick',
        $5::jsonb, $6::integer, $6::integer, true, '{}'::jsonb, ''
      )
    `, [key, 'Prospect test', phone, phone, JSON.stringify({ quantityMode: 'exact', quantity, quantityBand: 'under_50', ...answers }), quantity]);
    return rows[0];
  }

  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      CREATE TABLE public.users (id uuid PRIMARY KEY REFERENCES auth.users(id), role text NOT NULL);
      CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE
        SECURITY DEFINER SET search_path = public SET row_security = off AS
        $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'super_admin') $$;
      REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated;
    `);
    await db.query('INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)', [organizer, admin, staff]);
    await db.query('INSERT INTO public.users (id, role) VALUES ($1, $2), ($3, $4), ($5, $6)', [organizer, 'organizer', admin, 'super_admin', staff, 'staff']);
    for (const filename of ['022_eventia_acquisition.sql', '023_eventia_acquisition_updates.sql']) {
      await db.exec(readFileSync(new URL(`../supabase/migrations/${filename}`, import.meta.url), 'utf8'));
    }
    const historical = await asRole('anon', null, () => submit(historicalKey, '+243990000006'));
    historicalRequest = historical.request_id;
    await db.exec(readFileSync(new URL('../supabase/migrations/028_tiered_invitation_pricing.sql', import.meta.url), 'utf8'));
    for (const filename of ['025_request_deletion.sql', '025_request_deletion.sql']) {
      await db.exec(readFileSync(new URL(`../supabase/migrations/${filename}`, import.meta.url), 'utf8'));
    }

    await t.test('an anonymous visitor submits one idempotent request at the new 40-cent base rate', async () => {
      const first = await asRole('anon', null, () => submit(firstKey, '+243990000001'));
      const repeated = await asRole('anon', null, () => submit(firstKey, '+243990000001'));
      assert.deepEqual(repeated, first);
      firstRequest = first.request_id;
      assert.match(first.request_reference, /^EVT-[A-F0-9]{8}$/);
      const { rows } = await db.query('SELECT lead_id, price_version, unit_price_cents, quantity_min, quantity_max, estimate_min_cents, estimate_max_cents, provisional FROM public.service_requests WHERE id = $1', [firstRequest]);
      firstLead = rows[0].lead_id;
      assert.deepEqual(rows[0], {
        lead_id: firstLead, price_version: 'design-usd-0.40-tier-150-v1', unit_price_cents: 40,
        quantity_min: 49, quantity_max: 49, estimate_min_cents: 1960, estimate_max_cents: 1960, provisional: true,
      });
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.service_requests')).rows[0].total, 2);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.acquisition_leads')).rows[0].total, 2);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities')).rows[0].total, 2);
      const other = await asRole('anon', null, () => submit(secondKey, '+243990000002'));
      secondRequest = other.request_id;
      assert.notEqual(secondRequest, firstRequest);
    });

    await t.test('anonymous updates preserve the new tiered estimate and the same request', async () => {
      const otherAnswers = { organizer: 'family', eventTiming: 'one_to_three_months', biggestConcern: 'budget' };
      for (const planningInterest of [true, false]) {
        const result = await asRole('anon', null, () => submit(firstKey, '+243990000001', { ...otherAnswers, planningInterest }));
        assert.equal(result.request_id, firstRequest);
        const { rows } = await db.query('SELECT lead_id, brief, price_version, unit_price_cents, quantity_min, quantity_max, estimate_min_cents, estimate_max_cents, provisional FROM public.service_requests WHERE idempotency_key = $1', [firstKey]);
        assert.equal(rows.length, 1);
        const { lead_id, brief, ...estimate } = rows[0];
        assert.equal(lead_id, firstLead);
        assert.equal(brief.planningInterest, planningInterest);
        assert.equal(typeof brief.planningInterest, 'boolean');
        assert.deepEqual(brief, { quantityMode: 'exact', quantity: 49, quantityBand: 'under_50', ...otherAnswers, planningInterest });
        assert.deepEqual(estimate, {
          price_version: 'design-usd-0.40-tier-150-v1', unit_price_cents: 40,
          quantity_min: 49, quantity_max: 49, estimate_min_cents: 1960, estimate_max_cents: 1960,
          provisional: true,
        });
        assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.service_requests WHERE lead_id = $1', [firstLead])).rows[0].total, 1);
        assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.acquisition_leads WHERE phone_e164 = $1', ['+243990000001'])).rows[0].total, 1);
        assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [firstRequest])).rows[0].total, 1);
      }
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.service_requests')).rows[0].total, 3);
    });

    await t.test('discounts only invitations above 150 and preserves prices on older requests', async () => {
      for (const [key, phone, quantity, expected] of [
        [thirdKey, '+243990000003', 150, 6000],
        [fourthKey, '+243990000004', 151, 6030],
        [fifthKey, '+243990000005', 200, 7500],
      ]) {
        const result = await asRole('anon', null, () => submit(key, phone, { quantityBand: '150_200' }, quantity));
        const { rows } = await db.query('SELECT price_version, unit_price_cents, estimate_min_cents FROM public.service_requests WHERE id = $1', [result.request_id]);
        assert.deepEqual(rows[0], {
          price_version: 'design-usd-0.40-tier-150-v1',
          unit_price_cents: 40,
          estimate_min_cents: expected,
        });
      }

      await asRole('anon', null, () => submit(historicalKey, '+243990000006', { organizer: 'family' }, 200));
      const { rows } = await db.query('SELECT price_version, unit_price_cents, estimate_min_cents, estimate_max_cents FROM public.service_requests WHERE id = $1', [historicalRequest]);
      assert.deepEqual(rows[0], {
        price_version: 'design-usd-0.30-v1',
        unit_price_cents: 30,
        estimate_min_cents: 6000,
        estimate_max_cents: 6000,
      });
    });

    await t.test('anonymous callers cannot read prospects, requests or history, or delete requests', async () => {
      await asRole('anon', null, async () => {
        for (const table of ['acquisition_leads', 'service_requests', 'request_activities']) {
          await assert.rejects(db.query(`SELECT * FROM public.${table}`), (error) => error.code === '42501');
        }
        await assert.rejects(db.query('DELETE FROM public.service_requests WHERE id = $1', [firstRequest]), (error) => error.code === '42501');
      });
    });

    await t.test('organizer and staff sessions cannot delete or modify another request through RLS', async () => {
      for (const user of [organizer, staff]) {
        await asRole('authenticated', user, async () => {
          assert.deepEqual((await db.query('DELETE FROM public.service_requests WHERE id = $1 RETURNING id', [firstRequest])).rows, []);
          const { rows } = await db.query("SELECT public.update_acquisition_request($1, '{\"commercial_status\":\"contacted\"}'::jsonb, 'Unauthorized note') AS updated", [firstRequest]);
          assert.equal(rows[0].updated, false);
        });
      }
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.service_requests')).rows[0].total, 6);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [firstRequest])).rows[0].total, 1);
    });

    await t.test('a super admin writes status and note history atomically', async () => {
      await asRole('authenticated', admin, async () => {
        const { rows } = await db.query("SELECT public.update_acquisition_request($1, '{\"commercial_status\":\"contacted\"}'::jsonb, 'Admin note') AS updated", [firstRequest]);
        assert.equal(rows[0].updated, true);
      });
      assert.equal((await db.query('SELECT commercial_status FROM public.service_requests WHERE id = $1', [firstRequest])).rows[0].commercial_status, 'contacted');
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [firstRequest])).rows[0].total, 3);
    });

    await t.test('a super admin deletes only the chosen request and history, retaining the prospect and other requests', async () => {
      const { rows } = await asRole('authenticated', admin, () => db.query('DELETE FROM public.service_requests WHERE id = $1 RETURNING id', [firstRequest]));
      assert.deepEqual(rows, [{ id: firstRequest }]);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [firstRequest])).rows[0].total, 0);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.acquisition_leads WHERE id = $1', [firstLead])).rows[0].total, 1);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.service_requests WHERE id = $1', [secondRequest])).rows[0].total, 1);
      assert.equal((await db.query('SELECT count(*)::integer AS total FROM public.request_activities WHERE request_id = $1', [secondRequest])).rows[0].total, 1);
    });
  } finally {
    await db.close();
  }
});
