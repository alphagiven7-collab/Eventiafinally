import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
let PGlite;
try {
  ({ PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite'));
} catch (error) {
  if (process.env.PGLITE_MODULE || error.code !== 'MODULE_NOT_FOUND') throw error;
}

const consentId = 'a1000000-0000-4000-8000-000000000001';
const secondConsentId = 'a1000000-0000-4000-8000-000000000002';
const quotaConsentId = 'a1000000-0000-4000-8000-000000000003';
const adminId = 'a2000000-0000-4000-8000-000000000001';
const memberId = 'a2000000-0000-4000-8000-000000000002';
const phoneHash = 'ab'.repeat(32);
const websiteUser = {
  fbp: 'fb.1.1797030000000.123456789',
  fbc: 'fb.1.1797030000000.example-click',
  ip: '192.0.2.3',
  userAgent: 'Eventia synthetic browser',
};
const meta = { sourceUrl: 'https://eventia.example/demande', user: { ...websiteUser, phoneHash } };
const leadInput = (key, phone = '+243990000001') => [key, 'Prospect test', phone, phone, '{}'];

test('Meta migration preserves acquisition writes and isolates conversion data and leases', {
  skip: PGlite ? false : 'Install PGlite locally or set PGLITE_MODULE to run SQL regression checks',
}, async t => {
  const db = new PGlite();
  const query = async (sql, values = []) => (await db.query(sql, values)).rows;
  const onlyRow = async (sql, values) => (await query(sql, values))[0];
  const idKey = n => `a3000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

  async function asRole(role, operation, user = '') {
    assert.ok(['anon', 'authenticated', 'service_role'].includes(role));
    await db.exec(`SET ROLE ${role}`);
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user]);
    try {
      return await operation();
    } finally {
      await db.exec('RESET ROLE');
      await db.query("SELECT set_config('request.jwt.claim.sub', '', false)");
    }
  }

  async function submit(n, consent = consentId, details = meta) {
    return asRole('service_role', () => onlyRow(`
      SELECT * FROM public.submit_acquisition_request_with_meta(
        $1::uuid, $2::text, $3::text, $4::text, true, 'quick', $5::jsonb,
        NULL, NULL, false, '{}'::jsonb, '', $6::uuid, $7::jsonb
      )
    `, [...leadInput(idKey(n)), consent, details]));
  }

  async function enqueue(id, consent = consentId, changes = {}) {
    const payload = {
      eventId: id,
      eventName: 'PageView',
      eventTime: 0,
      actionSource: 'website',
      sourceUrl: 'https://eventia.example/pricing',
      user: websiteUser,
      ...changes,
    };
    const row = await asRole('service_role', () => onlyRow('SELECT public.enqueue_meta_web_event($1::uuid, $2::jsonb) AS recorded', [consent, payload]));
    return row.recorded;
  }

  async function claim(ids) {
    return asRole('service_role', () => query('SELECT * FROM public.claim_meta_events(10, $1::text[])', [ids]));
  }

  async function complete(id, lease, result) {
    return (await asRole('service_role', () => onlyRow('SELECT public.complete_meta_event($1, $2::uuid, $3) AS completed', [id, lease, result]))).completed;
  }

  async function update(request, changes, user = adminId) {
    return asRole('authenticated', async () => {
      const row = await onlyRow('SELECT public.update_acquisition_request($1::uuid, $2::jsonb, NULL) AS updated', [request, changes]);
      return row.updated;
    }, user);
  }

  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE ROLE service_role NOLOGIN BYPASSRLS;
      CREATE SCHEMA auth;
      CREATE TABLE auth.users (id uuid PRIMARY KEY);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      GRANT USAGE ON SCHEMA auth TO anon, authenticated;
      CREATE TABLE public.users (id uuid PRIMARY KEY REFERENCES auth.users(id), role text NOT NULL);
      CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE
        SECURITY DEFINER SET search_path = pg_catalog AS
        $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND role = 'super_admin') $$;
    `);
    await db.query('INSERT INTO auth.users VALUES ($1::uuid), ($2::uuid)', [adminId, memberId]);
    await db.query("INSERT INTO public.users VALUES ($1::uuid, 'super_admin'), ($2::uuid, 'organizer')", [adminId, memberId]);
    for (const path of ['022_eventia_acquisition.sql', '023_eventia_acquisition_updates.sql', '025_request_deletion.sql', '027_meta_conversions.sql']) {
      await db.exec(readFileSync(new URL(`../supabase/migrations/${path}`, import.meta.url), 'utf8'));
    }
    await asRole('service_role', () => db.query('INSERT INTO public.meta_consents (id) VALUES ($1::uuid), ($2::uuid), ($3::uuid)', [consentId, secondConsentId, quotaConsentId]));

    let attributedRequest;

    await t.test('client roles cannot read attribution or enqueue, claim, complete or revoke', async () => {
      for (const role of ['anon', 'authenticated']) {
        await asRole(role, async () => {
          await assert.rejects(query('SELECT * FROM public.meta_request_attribution'), { code: '42501' });
          await assert.rejects(query('SELECT * FROM public.meta_consents'), { code: '42501' });
          await assert.rejects(query('SELECT * FROM public.meta_event_outbox'), { code: '42501' });
          await assert.rejects(query('SELECT public.enqueue_meta_web_event($1::uuid, $2::jsonb)', [consentId, {}]), { code: '42501' });
          await assert.rejects(query('SELECT public.revoke_meta_consent($1::uuid)', [consentId]), { code: '42501' });
          await assert.rejects(query('SELECT * FROM public.claim_meta_events(1)'), { code: '42501' });
          await assert.rejects(query('SELECT public.complete_meta_event($1, $2::uuid, $3)', ['test', consentId, 'sent']), { code: '42501' });
          await assert.rejects(query(`
            SELECT * FROM public.submit_acquisition_request_with_meta(
              $1::uuid, $2::text, $3::text, $4::text, true, 'quick', $5::jsonb,
              NULL, NULL, false, '{}'::jsonb, '', $6::uuid, $7::jsonb
            )
          `, [...leadInput(idKey(99)), consentId, meta]), { code: '42501' });
        }, adminId);
      }
    });

    await t.test('a successful new request binds one Lead to its original consent and strips network data from retained attribution', async () => {
      attributedRequest = await submit(1);
      assert.equal(attributedRequest.meta_event_id, `Lead:${attributedRequest.request_id}`);
      const replay = await submit(1);
      assert.deepEqual(replay, attributedRequest);
      assert.equal((await submit(1, secondConsentId)).meta_event_id, null);
      const row = await onlyRow(`
        SELECT a."match", e.payload, floor(extract(epoch FROM r.submitted_at))::int AS submitted
        FROM public.meta_request_attribution a
        JOIN public.meta_event_outbox e USING (request_id)
        JOIN public.service_requests r ON r.id = a.request_id
      `);
      assert.deepEqual(row.match, { fbp: websiteUser.fbp, fbc: websiteUser.fbc, phoneHash });
      assert.deepEqual(row.payload.user, meta.user);
      assert.equal(row.payload.eventTime, row.submitted);
      assert.equal(row.payload.eventId, attributedRequest.meta_event_id);
      assert.equal(row.payload.eventName, 'Lead');
      assert.equal(row.payload.sourceUrl, meta.sourceUrl);
    });

    await t.test('no consent or an analytics failure leaves the request saved and no Lead outbox entry', async () => {
      const withoutConsent = await submit(2, null);
      assert.ok(withoutConsent.request_id);
      assert.equal(withoutConsent.meta_event_id, null);
      assert.equal((await submit(2)).meta_event_id, null, 'a later opt-in cannot attribute a past request retroactively');

      await db.exec(`
        CREATE FUNCTION public.test_reject_meta_insert() RETURNS trigger LANGUAGE plpgsql AS
          $$ BEGIN RAISE EXCEPTION 'simulated analytics failure'; END; $$;
        CREATE TRIGGER test_reject_meta_insert BEFORE INSERT ON public.meta_event_outbox
          FOR EACH ROW EXECUTE FUNCTION public.test_reject_meta_insert();
      `);
      try {
        const analyticsFailed = await submit(3);
        assert.ok(analyticsFailed.request_id);
        assert.equal(analyticsFailed.meta_event_id, null);
        assert.equal((await query('SELECT id FROM public.service_requests WHERE id = $1::uuid', [analyticsFailed.request_id])).length, 1);
        assert.equal((await query('SELECT request_id FROM public.meta_request_attribution WHERE request_id = $1::uuid', [analyticsFailed.request_id])).length, 0);
      } finally {
        await db.exec('DROP TRIGGER test_reject_meta_insert ON public.meta_event_outbox');
      }
    });

    await t.test('web action validates scope, deduplicates, is leased once, retries with same identity and purges on success', async () => {
      assert.equal(await enqueue('web:forged-purchase', consentId, { eventName: 'Purchase' }), false);
      assert.equal(await enqueue('web:with-query', consentId, { sourceUrl: 'https://eventia.example/pricing?phone=123' }), false);
      assert.equal(await enqueue('web:with-phone', consentId, { user: { ...websiteUser, phoneHash } }), false);
      assert.equal(await enqueue('web:with-invitation', consentId, { sourceUrl: 'https://eventia.example/e/private-guest' }), false);
      assert.equal(await enqueue('web:first'), true);
      assert.equal(await enqueue('web:first'), true);
      assert.equal(await enqueue('web:first', secondConsentId), false);

      const [lease] = await claim(['web:first']);
      assert.equal(lease.event_id, 'web:first');
      assert.equal(lease.attempts, 1);
      assert.ok(lease.payload.eventTime > 0);
      assert.equal((await claim(['web:first'])).length, 0);
      assert.equal(await complete('web:first', consentId, 'sent'), false);
      assert.equal(await complete('web:first', lease.lease_id, 'retry'), true);
      assert.equal((await claim(['web:first'])).length, 0);
      await db.query("UPDATE public.meta_event_outbox SET next_attempt_at = now() WHERE event_id = 'web:first'");
      const [retry] = await claim(['web:first']);
      assert.equal(retry.attempts, 2);
      assert.notEqual(retry.lease_id, lease.lease_id);
      assert.deepEqual(retry.payload, lease.payload);
      assert.equal(await complete('web:first', retry.lease_id, 'sent'), true);
      assert.deepEqual(await onlyRow("SELECT state, payload FROM public.meta_event_outbox WHERE event_id = 'web:first'"), { state: 'sent', payload: null });
      assert.equal((await claim(['web:first'])).length, 0);
    });

    await t.test('web receipt quota limits new actions without blocking idempotent retries', async () => {
      const rows = await asRole('service_role', () => query(`
        SELECT public.enqueue_meta_web_event($1::uuid, jsonb_build_object(
          'eventId', 'web:quota:' || n::text, 'eventName', 'PageView', 'actionSource', 'website',
          'sourceUrl', 'https://eventia.example/pricing', 'user', $2::jsonb
        )) AS accepted
        FROM generate_series(1, 60) AS n
      `, [quotaConsentId, websiteUser]));
      assert.equal(rows.length, 60);
      assert.ok(rows.every(row => row.accepted));
      assert.equal(await enqueue('web:quota:61', quotaConsentId), false);
      assert.equal(await enqueue('web:quota:1', quotaConsentId), true);
    });

    await t.test('settlement is based on admin recorded value, counts once and is separate from the deposit', async () => {
      const request = attributedRequest.request_id;
      const paymentEvents = () => query(`
        SELECT event_name, payload FROM public.meta_event_outbox
        WHERE request_id = $1::uuid AND event_name <> 'Lead' ORDER BY event_name
      `, [request]);

      assert.equal(await update(request, { payment_status: 'paid', payment_received_cents: 1050, payment_currency: 'USD' }, memberId), false);
      assert.deepEqual(await paymentEvents(), []);
      await assert.rejects(update(request, { payment_status: 'deposit_received', payment_received_cents: 1050, payment_currency: 'USD' }), { code: '22023' });
      assert.equal(await update(request, { production_status: 'draft_presented', commercial_status: 'accepted' }), true);
      assert.deepEqual(await paymentEvents(), []);
      assert.equal(await update(request, { payment_status: 'deposit_received' }), true);
      assert.equal(await update(request, { payment_status: 'deposit_received' }), true);
      assert.deepEqual((await paymentEvents()).map(e => e.event_name), ['DepositPaid']);
      assert.equal((await paymentEvents())[0].payload.data, undefined);
      assert.equal(await update(request, { payment_status: 'paid', payment_received_cents: 1050, payment_currency: 'USD' }), true);
      assert.equal(await update(request, { payment_status: 'paid', payment_received_cents: 1050, payment_currency: 'USD' }), true);
      assert.equal(await update(request, { payment_status: 'deposit_received' }), true);
      assert.equal(await update(request, { payment_status: 'paid', payment_received_cents: 1050, payment_currency: 'USD' }), true);

      const events = await paymentEvents();
      assert.deepEqual(events.map(e => e.event_name), ['DepositPaid', 'Purchase']);
      const purchase = events[1].payload;
      assert.equal(purchase.eventId, `Purchase:${request}`);
      assert.deepEqual(purchase.data, { value: 10.5, currency: 'USD' });
      assert.equal(purchase.actionSource, 'other');
      assert.equal(purchase.sourceUrl, undefined);
      assert.deepEqual(purchase.user, { fbp: websiteUser.fbp, fbc: websiteUser.fbc, phoneHash });

      const withoutAmount = await submit(4);
      assert.equal(await update(withoutAmount.request_id, { payment_status: 'paid' }), true);
      assert.equal((await query("SELECT event_id FROM public.meta_event_outbox WHERE request_id = $1::uuid AND event_name = 'Purchase'", [withoutAmount.request_id])).length, 0);
    });

    await t.test('revocation removes attribution and pending or claimed payloads, including later CRM actions', async () => {
      const attributed = await submit(5, secondConsentId);
      assert.ok(attributed.meta_event_id);
      assert.equal(await enqueue('web:revoke', secondConsentId), true);
      const [leased] = await claim(['web:revoke']);
      assert.ok(leased);
      const receipt = await asRole('service_role', () => onlyRow('SELECT public.revoke_meta_consent($1::uuid) AS revoked', [secondConsentId]));
      assert.equal(receipt.revoked, true);
      assert.deepEqual(await onlyRow("SELECT state, payload FROM public.meta_event_outbox WHERE event_id = 'web:revoke'"), { state: 'revoked', payload: null });
      assert.equal(await complete('web:revoke', leased.lease_id, 'sent'), false);
      assert.equal(await enqueue('web:after-revoke', secondConsentId), false);
      assert.equal((await claim([attributed.meta_event_id])).length, 0);
      assert.equal((await query('SELECT * FROM public.meta_request_attribution WHERE request_id = $1::uuid', [attributed.request_id])).length, 0);
      assert.equal(await update(attributed.request_id, { payment_status: 'paid', payment_received_cents: 1050, payment_currency: 'USD' }), true);
      assert.equal((await query("SELECT event_id FROM public.meta_event_outbox WHERE request_id = $1::uuid AND event_name = 'Purchase'", [attributed.request_id])).length, 0);
    });

    await t.test('expiration removes web payloads and consent, while retaining the minimal request deduplication marker', async () => {
      assert.equal(await enqueue('web:ttl'), true);
      await db.query("UPDATE public.meta_consents SET granted_at = now() - interval '3 days', expires_at = now() - interval '2 days' WHERE id = $1::uuid", [consentId]);
      await db.query("UPDATE public.meta_event_outbox SET expires_at = now() - interval '1 second' WHERE event_id = 'web:ttl'");
      assert.equal((await claim([])).length, 0);
      assert.equal((await query("SELECT event_id FROM public.meta_event_outbox WHERE event_id = 'web:ttl'")).length, 0);
      assert.equal((await query('SELECT id FROM public.meta_consents WHERE id = $1::uuid', [consentId])).length, 0);
      assert.deepEqual(await onlyRow("SELECT state, payload, consent_id FROM public.meta_event_outbox WHERE event_id = $1", [attributedRequest.meta_event_id]), { state: 'expired', payload: null, consent_id: null });
    });

    await t.test('deleting a request also removes its attribution and deduplication markers', async () => {
      const request = attributedRequest.request_id;
      await asRole('authenticated', () => db.query('DELETE FROM public.service_requests WHERE id = $1::uuid', [request]), adminId);
      assert.equal((await query('SELECT request_id FROM public.meta_request_attribution WHERE request_id = $1::uuid', [request])).length, 0);
      assert.equal((await query('SELECT event_id FROM public.meta_event_outbox WHERE request_id = $1::uuid', [request])).length, 0);
    });
  } finally {
    await db.close();
  }
});
