import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const originalRequire = module.require.bind(module);
  // Next recognizes server-only at build time; this test runner does not use Next.
  module.require = id => id === 'server-only' ? {} : originalRequire(id);
  const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  module._compile(output, filename);
};

const { META_GRAPH_VERSION, normalizeEmailAndHash, normalizePhoneAndHash, sendMetaEvent } = require('../src/lib/meta/capi.ts');
const envNames = ['META_PIXEL_ID', 'META_ACCESS_TOKEN', 'META_TEST_EVENT_CODE'];
const token = 'mock-test-token';
const pixelId = '1234567890123456';
const eventTime = 1_797_065_000;
const hash = text => createHash('sha256').update(text).digest('hex');

function configure(t, env = {}) {
  const original = Object.fromEntries(envNames.map(key => [key, process.env[key]]));
  const apply = values => {
    for (const key of envNames) {
      if (values[key] === undefined) delete process.env[key];
      else process.env[key] = values[key];
    }
  };
  apply({ META_PIXEL_ID: pixelId, META_ACCESS_TOKEN: token, ...env });
  t.after(() => apply(original));
}

function lead(overrides = {}) {
  return {
    eventName: 'Lead',
    eventId: 'lead:example-request',
    eventTime,
    actionSource: 'website',
    sourceUrl: 'https://eventia.example/demande?email=client%40example.test#phone',
    user: { userAgent: 'Browser example', phoneHash: normalizePhoneAndHash('0990000000') },
    ...overrides,
  };
}

const accepted = () => Response.json({ events_received: 1 });

test('normalizes DRC and international phone numbers and lowercase email before SHA-256', () => {
  assert.equal(normalizePhoneAndHash(' 099 000 00 00 '), hash('243990000000'));
  assert.equal(normalizePhoneAndHash('+243 990 000 000'), hash('243990000000'));
  assert.equal(normalizePhoneAndHash('+1 (202) 555-0141'), hash('12025550141'));
  assert.equal(normalizeEmailAndHash(' CLIENT+Pub@Example.Test '), hash('client+pub@example.test'));
  for (const invalid of [undefined, '', '123', 'account 0990000000', '099+0000000']) {
    assert.equal(normalizePhoneAndHash(invalid), undefined);
  }
  for (const invalid of [undefined, 'bad@', 'first last@example.test']) {
    assert.equal(normalizeEmailAndHash(invalid), undefined);
  }
});

test('sends the event as a Graph API POST and keeps the token out of the URL and event data', async t => {
  configure(t, { META_TEST_EVENT_CODE: 'TEST1234' });
  const fbp = 'fb.1.1797065000123.8675309';
  const fbc = 'fb.1.1797065000123.example-Fbclid';
  const event = lead({
    data: { content_name: 'demande_invitation', untrusted: 'client@example.test' },
    user: {
      fbp, fbc, ip: '2001:db8::1', userAgent: 'Browser example',
      phoneHash: normalizePhoneAndHash('0990000000'), emailHash: normalizeEmailAndHash('Client@Example.Test'),
      guestList: ['Unrelated Name'],
    },
  });
  let request;
  const result = await sendMetaEvent(event, { fetch: async (url, init) => {
    request = { url, ...init };
    return accepted();
  } });
  assert.deepEqual(result, { status: 'sent' });
  assert.equal(request.url, `https://graph.facebook.com/${META_GRAPH_VERSION}/${pixelId}/events`);
  assert.equal(request.method, 'POST');
  assert.equal(request.redirect, 'error');
  assert.ok(request.signal instanceof AbortSignal);
  assert.deepEqual([...request.body.keys()], ['access_token', 'data', 'test_event_code']);
  assert.equal(request.body.get('access_token'), token);
  assert.equal(request.body.get('test_event_code'), 'TEST1234');
  assert.doesNotMatch(request.body.get('data'), /mock-test-token|example\.test|0990000000|Unrelated Name|untrusted/);
  assert.deepEqual(JSON.parse(request.body.get('data')), [{
    event_name: 'Lead', event_id: event.eventId, event_time: eventTime,
    action_source: 'website', event_source_url: 'https://eventia.example/demande',
    user_data: {
      fbp, fbc, client_ip_address: '2001:db8::1', client_user_agent: 'Browser example',
      ph: [hash('243990000000')], em: [hash('client@example.test')],
    },
    custom_data: { content_name: 'demande_invitation' },
  }]);
});

test('uses the real action source and amount for a Purchase outside the website', async t => {
  configure(t);
  const purchase = lead({
    eventName: 'Purchase', eventId: 'purchase:example-request', actionSource: 'chat',
    data: { value: 30.5, currency: 'USD' },
    user: { phoneHash: normalizePhoneAndHash('0990000000'), ip: 'admin@example.test', emailHash: 'not-hashed@example.test' },
  });
  let wire;
  assert.equal((await sendMetaEvent(purchase, { fetch: async (_url, init) => {
    assert.equal(init.body.get('test_event_code'), null);
    wire = JSON.parse(init.body.get('data'));
    return accepted();
  } })).status, 'sent');
  assert.deepEqual(wire, [{
    event_name: 'Purchase', event_id: purchase.eventId, event_time: eventTime,
    action_source: 'chat', custom_data: { value: 30.5, currency: 'USD' },
    user_data: { ph: [hash('243990000000')] },
  }]);
});

test('checks configuration, website context and Purchase data before any request', async t => {
  configure(t, { META_ACCESS_TOKEN: undefined });
  let calls = 0;
  const fetch = async () => { calls++; return accepted(); };
  assert.deepEqual(await sendMetaEvent(lead(), { fetch }), { status: 'disabled', reason: 'configuration' });
  process.env.META_ACCESS_TOKEN = token;
  assert.deepEqual(await sendMetaEvent(lead({ sourceUrl: 'mailto:client@example.test' }), { fetch }),
    { status: 'rejected', reason: 'missing_web_context' });
  assert.deepEqual(await sendMetaEvent(lead({ user: { phoneHash: hash('243990000000') } }), { fetch }),
    { status: 'rejected', reason: 'missing_web_context' });
  assert.deepEqual(await sendMetaEvent(lead({ eventName: 'Purchase', data: { value: 30, currency: 'usd' } }), { fetch }),
    { status: 'rejected', reason: 'invalid_purchase' });
  assert.equal(calls, 0);
});

test('lets the caller retry transient Meta or network failures while preserving the original identity', async t => {
  configure(t);
  const bodies = [];
  const fetch = async (_url, init) => {
    bodies.push(JSON.parse(init.body.get('data')));
    if (bodies.length === 1) return Response.json({ error: { message: 'sensitive details' } }, { status: 429 });
    if (bodies.length === 2) return Response.json({ error: { code: 2, is_transient: true } }, { status: 400 });
    if (bodies.length === 3) throw new Error('sensitive details');
    return accepted();
  };
  const event = lead();
  assert.deepEqual(await sendMetaEvent(event, { fetch }), { status: 'retry', reason: 'meta_unavailable' });
  assert.deepEqual(await sendMetaEvent(event, { fetch }), { status: 'retry', reason: 'meta_unavailable' });
  assert.deepEqual(await sendMetaEvent(event, { fetch }), { status: 'retry', reason: 'network' });
  assert.deepEqual(await sendMetaEvent(event, { fetch }), { status: 'sent' });
  assert.ok(bodies.every(body => body[0].event_id === event.eventId && body[0].event_time === eventTime));
});

test('distinguishes a timeout, malformed success and an unrecoverable Graph error without leaking its body', async t => {
  configure(t);
  const timeout = await sendMetaEvent(lead(), { timeoutMs: 5, fetch: async (_url, { signal }) => {
    await wait(1_000, undefined, { signal });
    return accepted();
  } });
  assert.deepEqual(timeout, { status: 'retry', reason: 'timeout' });
  assert.deepEqual(await sendMetaEvent(lead(), { fetch: async () => new Response('<html>Unusable</html>') }),
    { status: 'retry', reason: 'invalid_response' });
  assert.deepEqual(await sendMetaEvent(lead(), {
    fetch: async () => Response.json({ error: { code: 190, message: 'token or identity from Meta' } }, { status: 400 }),
  }), { status: 'rejected', reason: 'meta_rejected' });
});
