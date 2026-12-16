import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture } from './helpers/mobile-fixture.mjs';
const options = { skip: !process.env.ESBUILD_MODULE, timeout: 120000 };
for (const [component, expected] of [
  ['comptes', 'Aline exemple'],
  ['evenements', 'Aline et Patrick'],
  ['visites', 'Aline et Patrick'],
])
  test(`admin ${component} uses mobile cards rather than wide tables`, options, async () => {
    const f = await mobileFixture(`./src/app/admin/${component}/page.tsx`, 320);
    try {
      await f.page.waitForSelector('article');
      assert.match(await f.visible(), new RegExp(expected));
      assert.equal(await f.page.$('table'), null);
      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
      assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    } finally {
      await f.browser.close();
    }
  });
test(
  'accounts keep their desktop table and mobile pagination without revealing role edits by default',
  options,
  async () => {
    const f = await mobileFixture('./src/app/admin/comptes/page.tsx', 1280);
    try {
      await f.page.waitForSelector('table');
      assert.match(await f.visible(), /Inscription/);
      assert.equal(await f.page.$('article'), null);
    } finally {
      await f.browser.close();
    }
  },
);

test(
  'admin overview fits a small screen and labels created invitations without claiming delivery',
  options,
  async () => {
    const f = await mobileFixture('./src/app/admin/page.tsx', 320);
    try {
      await f.page.waitForFunction(() => document.body.innerText.includes('Invitations créées'));
      assert.doesNotMatch(await f.visible(), /Invitations envoyées/);
      assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
    } finally {
      await f.browser.close();
    }
  },
);

test('mobile account pagination resets after filtering', options, async () => {
  const accounts = Array.from({ length: 12 }, (_, i) => ({
    id: 'account-' + i,
    full_name: 'Client ' + i,
    email: 'client' + i + '@example.test',
    role: 'organizer',
    created_at: '2026-12-16T12:00:00Z',
  }));
  const f = await mobileFixture('./src/app/admin/comptes/page.tsx', 390, {
    extraMocks: {
      '@/lib/supabase/client': `export const createClient=()=>({from(table){const q={select(){return q},order(){return q},then(resolve){return Promise.resolve({data:table==='users'?${JSON.stringify(accounts)}:[],error:null}).then(resolve)}};return q}});`,
    },
  });
  try {
    await f.page.waitForSelector('article');
    assert.equal((await f.page.$$('article')).length, 10);
    await f.page.click('.ant-pagination-next button');
    assert.equal((await f.page.$$('article')).length, 2);
    await f.page.type('input[placeholder="Nom, e-mail ou téléphone"]', 'Client 0');
    await f.page.waitForFunction(() => document.querySelectorAll('article').length === 1);
    assert.match(await f.visible(), /Client 0/);
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});
