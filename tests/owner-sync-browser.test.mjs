import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, event } from './helpers/mobile-fixture.mjs';
const options = { skip: !process.env.ESBUILD_MODULE, timeout: 120000 };
for (const mode of ['free', 'blocked', 'paid'])
  test(`account navigation keeps free list and hides sending for ${mode} accounts`, options, async () => {
    const raw = { ...event, guest_limit: mode === 'free' ? 3 : 50, is_blocked: mode === 'blocked' };
    const mock = `export const createClient=()=>({from(table){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:{role:'organizer'},error:null}),then(resolve){return Promise.resolve({data:[${JSON.stringify(raw)}],error:null}).then(resolve)}};return q}});`;
    const f = await mobileFixture('./src/components/account/OrganizerNavigation.tsx', 390, {
      extraMocks: { '@/lib/supabase/client': mock },
    });
    try {
      await f.page.waitForSelector('nav[aria-label="Navigation du compte"]');
      await new Promise((r) => setTimeout(r, 150));
      const links = await f.page.$$eval('nav a', (els) => els.map((a) => a.getAttribute('href')));
      assert.ok(links.includes('/ma-liste'));
      assert.ok(links.includes('/profile'));
      assert.equal(links.includes('/dashboard/invites'), mode === 'paid');
    } finally {
      await f.browser.close();
    }
  });
test('owner sync requires preview then explicit confirmation and shows completion', options, async () => {
  const calls = [];
  const props = {
    userId: 'owner-example',
    version: 1,
    dirty: false,
    schedule: [{ ceremony: 'civil', date: '2027-05-10' }],
  };
  const f = await mobileFixture('./src/components/guest-planning/SyncGuestPlan.tsx', 390, {
    props,
    apiHandler: (r) => {
      if (r.method() === 'GET')
        return r.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ events: [{ ...event, guest_limit: 50 }] }),
        });
      const body = JSON.parse(r.postData());
      calls.push(body);
      return r.respond({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          result: {
            confirmed: body.confirmed,
            signature: 'a'.repeat(32),
            added: 1,
            matched: 0,
            matchedGuests: [],
            skipped: 0,
            existing: 0,
            limit: 50,
            eventId: event.id,
            title: event.title,
            ceremony: 'civil',
            version: 1,
            guests: [{ name: 'Aline', people: 1, table: null }],
            newTables: [],
          },
        }),
      });
    },
  });
  try {
    await f.click('Synchroniser mes invités');
    await f.page.waitForSelector('dialog[open]');
    await f.page.select('select[aria-label="Cérémonie à synchroniser"]', 'civil');
    await f.page.select('select[aria-label="Invitation de destination"]', event.id);
    await f.click('Vérifier avant synchronisation');
    await f.page.waitForFunction(() => document.body.innerText.includes('1 à ajouter'));
    assert.deepEqual(
      calls.map((c) => c.confirmed),
      [false],
    );
    await f.click('Confirmer la synchronisation');
    await f.page.waitForFunction(() => document.body.innerText.includes('Synchronisation terminée.'));
    assert.deepEqual(
      calls.map((c) => c.confirmed),
      [false, true],
    );
    assert.equal(calls[0].eventId, event.id);
    assert.equal(calls[0].owner, undefined);
  } finally {
    await f.browser.close();
  }
});
test('unsaved plan cannot be synchronized and free owner has no sync control', options, async () => {
  const f = await mobileFixture('./src/components/guest-planning/SyncGuestPlan.tsx', 390, {
    props: { userId: 'owner-example', version: 1, dirty: true, schedule: [] },
    apiHandler: (r) =>
      r.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ events: [event] }) }),
  });
  try {
    await f.click('Synchroniser mes invités');
    await f.page.waitForSelector('dialog[open]');
    assert.match(await f.visible(), /Enregistrez d’abord/);
    const disabled = await f.page.$$eval(
      'button',
      (bs) => bs.find((b) => b.textContent === 'Vérifier avant synchronisation').disabled,
    );
    assert.equal(disabled, true);
  } finally {
    await f.browser.close();
  }
  const empty = await mobileFixture('./src/components/guest-planning/SyncGuestPlan.tsx', 390, {
    props: { userId: 'owner-example', version: 1, dirty: false, schedule: [] },
    apiHandler: (r) => r.respond({ status: 200, contentType: 'application/json', body: '{"events":[]}' }),
  });
  try {
    assert.doesNotMatch(await empty.visible(), /Synchroniser mes invités/);
  } finally {
    await empty.browser.close();
  }
});

test('free-list page itself retains the account bottom navigation', options, async () => {
  const f = await mobileFixture('./src/app/ma-liste/page.tsx', 390, {
    url: '/ma-liste',
    apiHandler: (r) =>
      r.respond({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          new URL(r.url()).pathname.endsWith('/sync')
            ? { events: [] }
            : { plan: { document: { schedule: [], guests: [] }, version: 1, request_id: null } },
        ),
      }),
  });
  try {
    await f.page.waitForSelector('nav[aria-label="Navigation du compte"]');
    await f.page.waitForFunction(() => document.body.innerText.includes('Ajoutez vos premiers invités'));
    const current = await f.page.$eval('nav[aria-label="Navigation du compte"] a[aria-current=page]', (a) =>
      a.getAttribute('href'),
    );
    assert.equal(current, '/ma-liste');
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
    await f.page.screenshot({ path: '/tmp/eventia-free-list-navigation.png' });
  } finally {
    await f.browser.close();
  }
});
