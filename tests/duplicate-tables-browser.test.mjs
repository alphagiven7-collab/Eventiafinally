import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, event, guest } from './helpers/mobile-fixture.mjs';
const options = { skip: !process.env.ESBUILD_MODULE, timeout: 120000 };
for (const scenario of ['success', 'stale', 'conflict', 'denied', 'network']) {
  test(`duplicate table confirmation preserves placements: ${scenario}`, options, async () => {
    const tables = [
      { name: 'Parents', seats: 8 },
      { name: 'PARENTS', seats: 12 },
    ];
    const payload = { tables, theme: 'keep' };
    const client = `export const createClient=()=>({from(table){let values,filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},update(v){values=v;return q},maybeSingle:async()=>({data:{payload:${JSON.stringify(scenario === 'stale' ? { tables: [] } : payload)},updated_at:'2026-12-18T15:00:00Z'},error:null}),then(resolve){window.writes.push({table,values,filters});return new Promise(r=>setTimeout(()=>r({data:${scenario === 'conflict' ? '[]' : "[{event_id:'" + event.id + "'}]"},error:${scenario === 'denied' ? "{message:'Accès refusé'}" : scenario === 'network' ? "{message:'TypeError: Failed to fetch'}" : 'null'}}),30)).then(resolve)}};return q}});`;
    const f = await mobileFixture(
      './src/app/dashboard/invites/page.tsx',
      scenario === 'success' ? 320 : 390,
      {
        events: [{ ...event, tables }],
        extraMocks: {
          '@/lib/supabase/client': client,
          '@/lib/guests/store': `export const listAllEventGuests=async()=>({guests:${JSON.stringify([guest, { ...guest, id: 'other', name: 'Autre invité', table_number: 'PARENTS' }])}});export const guestInvitePath=()=>'/example';export const updateGuest=async()=>{throw Error('must not write guests')};export const addGuest=async()=>({});export const addGuests=async()=>({});export const deleteGuest=async()=>({});export const deleteGuests=async()=>({});export const updateGuestsFamilySide=async()=>({});export const updateGuestsGroup=async()=>({});export const updateGuestsTable=async()=>({});`,
        },
      },
    );
    try {
      await f.page.waitForSelector('article');
      await f.click('Tables');
      await f.page.evaluate(() =>
        [...document.querySelectorAll('summary')]
          .find((e) => e.textContent.includes('Regrouper les tables'))
          .click(),
      );
      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
      assert.equal(await f.page.$eval('details button', (b) => b.disabled), true);
      assert.match(await f.visible(), /12 places/);
      await f.page.click('details input[type=checkbox]');
      await f.page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((b) =>
          b.textContent.includes('Confirmer le regroupement'),
        );
        b.click();
        b.click();
      });
      await f.page.waitForFunction(
        () =>
          document.body.innerText.includes('Tables regroupées') ||
          document.body.innerText.includes('réglages ont changé') ||
          document.body.innerText.includes('Accès refusé') ||
          document.body.innerText.includes('Connexion interrompue'),
      );
      const writes = await f.page.evaluate(() => window.writes);
      assert.equal(writes.length, scenario === 'stale' ? 0 : 1);
      if (writes.length) {
        assert.equal(writes[0].table, 'event_settings');
        assert.deepEqual(writes[0].values, {
          payload: { ...payload, tables: [tables[1]] },
        });
        assert.deepEqual(writes[0].filters, [
          ['event_id', event.id],
          ['updated_at', '2026-12-18T15:00:00Z'],
        ]);
      }
      if (scenario === 'success') {
        assert.equal(await f.page.$$eval('article', (e) => e.length), 1);
        assert.match(await f.visible(), /Famille Kabeya/);
        assert.match(await f.visible(), /Autre invité/);
        assert.match(await f.visible(), /4 \/ 12 places occupées/);
        assert.doesNotMatch(await f.visible(), /table à configurer/);
        const choices = await f.page.$$eval('select[aria-label^="Changer la table"]', (selects) =>
          selects.map((select) => ({
            value: select.value,
            options: [...select.options].map((o) => o.value),
          })),
        );
        assert.deepEqual(choices, [
          { value: 'PARENTS', options: ['', 'PARENTS'] },
          { value: 'PARENTS', options: ['', 'PARENTS'] },
        ]);
      } else {
        assert.equal(await f.page.$$eval('article', (e) => e.length), 2);
      }
    } finally {
      await f.browser.close();
    }
  });
}
