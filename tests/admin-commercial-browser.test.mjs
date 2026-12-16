import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const enabled = Boolean(process.env.ESBUILD_MODULE);
const options = {
  skip: !enabled && 'Set ESBUILD_MODULE to run the isolated admin browser test',
  timeout: 120000,
};
const request = {
  id: '10000000-0000-4000-8000-000000000001',
  lead: { full_name: 'Aline exemple', phone: '+243990000001', phone_e164: '+243990000001' },
  mode: 'quick',
  brief: {
    quantityBand: '200_250',
    guestListPreparation: 'few_names',
    invitationSendTiming: 'two_to_four_weeks',
    weddingSchedule: [{ ceremony: 'civil', date: '2027-05-10' }],
  },
  price_version: 'design-usd-0.40-tier-150-v1',
  unit_price_cents: 40,
  quantity_min: 250,
  quantity_max: 250,
  estimate_min_cents: 9000,
  estimate_max_cents: 9000,
  provisional: true,
  commercial_status: 'new',
  production_status: 'not_started',
  payment_status: 'not_received',
  payment_received_cents: null,
  payment_currency: null,
  assigned_to: null,
  follow_up_at: null,
  submitted_at: '2026-12-16T12:00:00Z',
  list_invitations: null,
};
async function fixture(component, width = 1280) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
    { build } = require(process.env.ESBUILD_MODULE);
  const result = await build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import{App}from'antd';import Component from '${component}';createRoot(document.getElementById('root')).render(<App><Component/></App>);`,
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
        name: 'test-router',
        setup(build) {
          build.onResolve({ filter: /^next\/(link|navigation)$/ }, (args) => ({
            path: args.path,
            namespace: 'mock',
          }));
          build.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
            contents:
              args.path === 'next/link'
                ? "import React from 'react';export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}"
                : `export const useParams=()=>({id:'${request.id}',owner:'${request.id}'});export const useRouter=()=>({replace:()=>{}});`,
            loader: 'tsx',
            resolveDir: root,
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
  const page = await browser.newPage();
  let writes = 0;
  await page.setViewport({ width, height: 800 });
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== 'http://127.0.0.1') return r.abort();
    if (u.pathname.startsWith('/api/')) {
      if (r.method() !== 'GET') writes++;
      return r.respond({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          u.pathname.startsWith('/api/admin/preparations/')
            ? {
                plan: {
                  owner_id: request.id,
                  document: { schedule: request.brief.weddingSchedule, guests: [] },
                  version: 1,
                  request_id: request.id,
                  updated_at: request.submitted_at,
                },
                profile: { full_name: 'Aline exemple', email: 'example@example.test' },
                followup: null,
                order: request,
                team: [],
                events: [],
                imports: [],
                activities: [],
              }
            : u.searchParams.has('assignees')
              ? { assignees: [] }
              : u.pathname.endsWith(request.id)
                ? { request, activities: [] }
                : { requests: [request], total: 1 },
        ),
      });
    }
    return r.respond({
      status: 200,
      contentType: 'text/html',
      body: `<div id="root"></div><script>${result.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`,
    });
  });
  await page.goto('http://127.0.0.1/component', { waitUntil: 'networkidle0' });
  const click = async (text) => {
    await page.waitForFunction(
      (v) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === v),
      {},
      text,
    );
    await page.evaluate(
      (v) => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === v).click(),
      text,
    );
  };
  return { page, browser, click, writes: () => writes };
}
test(
  'admin detail prioritizes estimate/contact, editable follow-up never asserts unsent proposal or auto-sends',
  options,
  async () => {
    const f = await fixture('./src/app/admin/demandes/show/[id]/page.tsx', 390);
    const { page, click } = f;
    try {
      await page.waitForFunction(() => document.body.textContent.includes('90 $'));
      assert.equal((await page.$$('details[open]')).length, 0);
      await click('Préparer le message WhatsApp');
      await page.waitForSelector('textarea[aria-label="Message à vérifier et modifier"]');
      const text = () => page.$eval('textarea[aria-label="Message à vérifier et modifier"]', (e) => e.value);
      assert.match(await text(), /90 \$/);
      assert.match(await text(), /250 invitations/);
      assert.match(await text(), /2027-05-10/);
      await page.evaluate(() =>
        [...document.querySelectorAll('.ant-segmented-item')]
          .find((e) => e.textContent === 'Relance')
          .click(),
      );
      assert.doesNotMatch(await text(), /proposition que nous vous avons envoyée/);
      await page.click('input[type=checkbox]');
      assert.match(await text(), /proposition que nous vous avons envoyée/);
      await page.$eval('textarea[aria-label="Message à vérifier et modifier"]', (e) => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(
          e,
          'Message personnel vérifié',
        );
        e.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const href = await page.$eval('a[href^="https://wa.me"]', (a) => a.href);
      assert.match(decodeURIComponent(href), /Message personnel vérifié/);
      await click('Fermer le message');
      await page.evaluate(() =>
        [...document.querySelectorAll('[role=tab]')].find((e) => e.textContent === 'Suivi').click(),
      );
      await page.waitForFunction(() => document.body.textContent.includes('Enregistrer le suivi'));
      assert.equal(f.writes(), 0);
    } finally {
      await f.browser.close();
    }
  },
);
test('admin collection exposes concise operational columns, no long advice per row', options, async () => {
  const f = await fixture('./src/app/admin/demandes/page.tsx');
  try {
    await f.page.waitForFunction(() => document.body.textContent.includes('Aline exemple'));
    const headings = await f.page.$$eval('thead th', (nodes) => nodes.map((n) => n.textContent));
    assert.ok(headings.includes('Quantité'));
    assert.ok(headings.includes('Prochaine action'));
    assert.ok(headings.includes('Envoi souhaité'));
    assert.equal(headings.includes('Liste enregistrée'), false);
    assert.equal(f.writes(), 0);
    assert.equal(await f.page.$eval('details', (d) => d.open), false);
  } finally {
    await f.browser.close();
  }
});

test(
  'preparation detail has three clear sections and recorded-price messaging without showing import by default',
  options,
  async () => {
    const f = await fixture('./src/app/admin/preparations/[owner]/page.tsx', 390);
    try {
      await f.page.waitForFunction(() => document.body.textContent.includes('90 $'));
      assert.deepEqual(await f.page.$$eval('[role=tab]', (nodes) => nodes.map((n) => n.textContent)), [
        'Projet',
        'Invités et tables',
        'Suivi',
      ]);
      await f.click('Préparer le message WhatsApp');
      await f.page.waitForSelector('textarea[aria-label="Message à vérifier et modifier"]');
      assert.match(
        await f.page.$eval('textarea[aria-label="Message à vérifier et modifier"]', (e) => e.value),
        /90 \$/,
      );
      assert.equal(f.writes(), 0);
    } finally {
      await f.browser.close();
    }
  },
);

test('mobile requests use selectable cards and require a checked deletion preview', options, async () => {
  const f = await fixture('./src/app/admin/demandes/page.tsx', 320);
  try {
    await f.page.waitForSelector('article');
    assert.equal(await f.page.$('table'), null);
    await f.page.click('article input[type=checkbox]');
    await f.page.waitForFunction(
      () =>
        [...document.querySelectorAll('button')].filter((b) => b.textContent.includes('Supprimer')).length >=
        2,
    );
    await f.click('Annuler la sélection');
    assert.equal(await f.page.$eval('article input[type=checkbox]', (e) => e.checked), false);
    assert.equal(f.writes(), 0);
  } finally {
    await f.browser.close();
  }
});
