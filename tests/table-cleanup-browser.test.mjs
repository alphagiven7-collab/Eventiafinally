import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, event, guest } from './helpers/mobile-fixture.mjs';
const options = { skip: !process.env.ESBUILD_MODULE, timeout: 120000 };
test(
  'cleanup preview requires complete-side acknowledgement and only clears scoped table_number',
  options,
  async () => {
    const guests = [
      { ...guest, name: 'Present', family_side: 'groom' },
      { ...guest, id: 'missing', name: 'Missing', family_side: 'groom' },
      { ...guest, id: 'bride', name: 'Bride', family_side: 'bride' },
    ];
    const client = `export const createClient=()=>({from(table){let filters=[],values;const q={update(v){values=v;return q},eq(k,v){filters.push([k,v]);return q},select(){window.writes.push({table,values,filters});return Promise.resolve({data:[{id:'missing'}],error:null})}};return q}});`;
    const f = await mobileFixture('./src/components/admin/TableCsvCleanup.tsx', 390, {
      props: { eventId: event.id, guests },
      extraMocks: {
        '@/lib/guests/store': `export const listAllEventGuests=async()=>({guests:${JSON.stringify(guests)}});`,
        '@/lib/supabase/client': client,
      },
    });
    try {
      await f.page.select('select[aria-label="Côté familial à nettoyer"]', 'groom');
      await f.page.$eval('input[type=file]', (e) => {
        const d = new DataTransfer();
        d.items.add(new File(['nom\nPresent'], 'reference.csv', { type: 'text/csv' }));
        e.files = d.files;
        e.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await f.page.waitForFunction(() => document.body.innerText.includes('Missing'));
      assert.doesNotMatch(await f.visible(), /Bride/);
      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
      assert.equal(await f.page.$eval('button.bg-rose-700', (b) => b.disabled), true);
      await f.page.click('input[type=checkbox]');
      await f.page.type('input[aria-label="Confirmation du retrait des tables"]', 'RETIRER');
      await f.page.evaluate(() => document.querySelector('button.bg-rose-700').click());
      await f.page.waitForFunction(() => window.refreshed === true);
      assert.match(await f.visible(), /Toutes les fiches/);
      const writes = await f.page.evaluate(() => window.writes);
      assert.deepEqual(writes, [
        {
          table: 'guests',
          values: { table_number: null },
          filters: [
            ['event_id', event.id],
            ['family_side', 'groom'],
            ['id', 'missing'],
            ['name', 'Missing'],
            ['table_number', 'Parents'],
          ],
        },
      ]);
    } finally {
      await f.browser.close();
    }
  },
);
test('table search filters tables and guest search also matches assigned table', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390);
  try {
    await f.page.waitForSelector('article');
    await f.click('Tables');
    await f.page.type('input[aria-label="Rechercher une table"]', 'Amis');
    assert.match(await f.visible(), /Amis/);
    assert.doesNotMatch(await f.visible(), /Famille Kabeya/);
    await f.page.type('input[aria-label="Rechercher une table"]', ' introuvable');
    await f.page.waitForFunction(() => document.body.innerText.includes('Aucune table trouvée'));
    await f.click('Invités');
    await f.page.type('input[placeholder="Rechercher un invité"]', 'Parents');
    await f.page.waitForSelector('article');
    assert.match(await f.visible(), /Famille Kabeya/);
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});
