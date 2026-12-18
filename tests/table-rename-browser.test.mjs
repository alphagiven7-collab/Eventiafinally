import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, guest, event } from './helpers/mobile-fixture.mjs';
for (const invalid of [false, true])
  test(
    `table rename CSV confirmation mobile: invalid=${invalid}`,
    { skip: !process.env.ESBUILD_MODULE, timeout: 120000 },
    async () => {
      const f = await mobileFixture('./src/components/admin/TableRenameCsv.tsx', 390, {
        props: { eventId: event.id, tables: event.tables, guests: [guest] },
        extraMocks: {
          '@/lib/guests/store': `export const listAllEventGuests=async()=>({guests:${JSON.stringify([guest])}});`,
          '@/lib/supabase/client': `export const createClient=()=>({from(table){let values,filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},maybeSingle:async()=>({data:{payload:{tables:${JSON.stringify(event.tables)},theme:'keep'},updated_at:'version'},error:null}),update(v){values=v;return q},then(resolve){window.writes.push({table,values,filters});return Promise.resolve({data:[{id:'x'}],error:null}).then(resolve)}};return q}});`,
        },
      });
      try {
        await f.page.click('summary');
        await f.page.$eval(
          'input[type=file]',
          (el, invalid) => {
            const d = new DataTransfer();
            d.items.add(
              new File(
                ['ancien_nom,nouveau_nom\nParents,' + (invalid ? 'Amis\nAmis,Argent' : 'Or')],
                'renommer.csv',
                {
                  type: 'text/csv',
                },
              ),
            );
            el.files = d.files;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          },
          invalid,
        );
        await f.page.waitForSelector('input[type=checkbox]');
        const disabled = () => f.page.$eval('button.bg-violet-600', (b) => b.disabled);
        assert.equal(await disabled(), true);
        assert.equal(await f.page.evaluate(() => window.writes.length), 0);
        await f.page.click('input[type=checkbox]');
        if (invalid) {
          assert.equal(await disabled(), false);
          assert.match(await f.visible(), /déjà utilisé/);
          assert.match(await f.visible(), /Amis → Argent/);
          await f.page.evaluate(() => document.querySelector('button.bg-violet-600').click());
          await f.page.waitForFunction(() => document.body.innerText.includes('1 table(s) renommée(s)'));
          const writes = await f.page.evaluate(() => window.writes);
          assert.equal(writes.length, 1);
          assert.equal(writes[0].values.payload.tables[0].name, 'Parents');
          assert.equal(writes[0].values.payload.tables[1].name, 'Argent');
        } else {
          assert.match(await f.visible(), /Parents → Or/);
          await f.page.evaluate(() => {
            const b = document.querySelector('button.bg-violet-600');
            b.click();
            b.click();
          });
          await f.page.waitForFunction(() => document.body.innerText.includes('1 table(s) renommée(s)'));
          const writes = await f.page.evaluate(() => window.writes);
          assert.equal(writes.length, 2);
          assert.deepEqual(writes[0].values, { table_number: 'Or' });
          assert.equal(writes[1].values.payload.tables[0].seats, 8);
        }
      } finally {
        await f.browser.close();
      }
    },
  );
