import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
for (const scenario of ['existing', 'partial', 'create', 'capacity'])
  test(
    `table CSV preview and scoped writes: ${scenario}`,
    { skip: !process.env.ESBUILD_MODULE, timeout: 90000 },
    async () => {
      const { build } = require(process.env.ESBUILD_MODULE),
        root = resolve(import.meta.dirname, '..');
      const guest = {
        id: '10000000-0000-4000-8000-000000000001',
        event_id: 'event-example',
        name: 'Aline',
        adults: scenario === 'capacity' ? 6 : 1,
        table_number: 'Parents',
      };
      const bundle = await build({
        absWorkingDir: root,
        stdin: {
          contents: `import React from'react';import{createRoot}from'react-dom/client';import Tool from'./src/components/admin/TableCsvUpdater';window.updates=[];window.guest=${JSON.stringify(guest)};createRoot(document.getElementById('root')).render(<Tool eventId="event-example" guests={[window.guest]} tables={[{name:'Parents',seats:4},{name:'Amis',seats:4}]} onCreateTables={async tables=>{window.created=tables;return true}} onUpdated={async()=>{window.refreshed=true}}/>);`,
          resolveDir: root,
          loader: 'tsx',
        },
        bundle: true,
        write: false,
        format: 'iife',
        platform: 'browser',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        plugins: [
          {
            name: 'mocks',
            setup(b) {
              b.onResolve({ filter: /^@\/lib\/(supabase\/client|guests\/store)$/ }, (a) => ({
                path: a.path,
                namespace: 'mock',
              }));
              b.onLoad({ filter: /.*/, namespace: 'mock' }, (a) => ({
                contents: a.path.includes('guests/store')
                  ? `export const listAllEventGuests=async()=>({guests:[window.guest]});`
                  : `export const createClient=()=>({from(table){let change,filters=[];const q={update(v){change=v;return q},eq(k,v){filters.push([k,v]);return q},or(v){filters.push(['or',v]);return q},select(){if(table==='event_settings')return q;window.updates.push({table,change,filters});return Promise.resolve({data:[{id:window.guest.id}],error:null})},maybeSingle(){return Promise.resolve({data:{payload:{tables:[{name:'Parents',seats:4},{name:'Amis',seats:4}]}},error:null})}};return q}});`,
                loader: 'js',
              }));
            },
          },
        ],
      });
      const { default: puppeteer } = await import('puppeteer-core'),
        { default: chromium } = await import('@sparticuz/chromium');
      const browser = await puppeteer.launch({
        executablePath: await chromium.executablePath(),
        args: chromium.args,
        headless: true,
      });
      try {
        const page = await browser.newPage();
        await page.setViewport({ width: 320, height: 700 });
        await page.setContent(
          `<div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`,
        );
        await page.click('summary');
        const csv =
          scenario === 'create'
            ? 'nom,table\nAline,Nouvelle'
            : scenario === 'partial'
              ? 'nom,table\nAline,Amis\nInconnu,Amis'
              : 'nom,table\nAline,Amis';
        await page.$eval(
          'input[type=file]',
          (el, csv) => {
            const dt = new DataTransfer();
            dt.items.add(new File([csv], 'tables.csv', { type: 'text/csv' }));
            el.files = dt.files;
            el.dispatchEvent(new Event('change', { bubbles: true }));
          },
          csv,
        );
        await page.waitForFunction(
          (t) => document.body.textContent.includes(t),
          {},
          scenario === 'create' ? 'Parents → Nouvelle' : 'Parents → Amis',
        );
        if (scenario === 'create') {
          assert.equal(
            await page.evaluate(
              () =>
                [...document.querySelectorAll('button')].find(
                  (b) => b.textContent === 'Appliquer les 1 placement(s)',
                ).disabled,
            ),
            true,
          );
          await page.click('input[type=checkbox]');
        }
        if (scenario === 'partial')
          assert.match(await page.$eval('body', (e) => e.textContent), /Ces lignes seront ignorées/);
        if (scenario === 'capacity')
          assert.match(await page.$eval('body', (e) => e.textContent), /Capacité à vérifier/);
        assert.equal(await page.evaluate(() => window.updates.length), 0);
        await page.evaluate(() =>
          [...document.querySelectorAll('button')]
            .find((b) => b.textContent === 'Appliquer les 1 placement(s)')
            .click(),
        );
        await page.waitForFunction(() => window.refreshed === true);
        const updates = await page.evaluate(() => window.updates);
        assert.equal(updates.length, 1);
        if (scenario === 'create')
          assert.deepEqual((await page.evaluate(() => window.created)).at(-1), {
            name: 'Nouvelle',
            seats: 1,
          });
        assert.deepEqual(updates[0], {
          table: 'guests',
          change: { table_number: scenario === 'create' ? 'Nouvelle' : 'Amis' },
          filters: [
            ['event_id', 'event-example'],
            ['id', guest.id],
            ['table_number', 'Parents'],
          ],
        });
      } finally {
        await browser.close();
      }
    },
  );
