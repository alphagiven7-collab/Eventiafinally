import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);

// Component browser test with a mocked authenticated account and API. No hosted auth or data.
test(
  'authenticated load failure offers explicit temporary mode with no server writes',
  {
    skip: !process.env.ESBUILD_MODULE && 'Set ESBUILD_MODULE to run the isolated component browser test',
    timeout: 120000,
  },
  async () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const { build } = require(process.env.ESBUILD_MODULE);
    const result = await build({
      absWorkingDir: root,
      stdin: {
        contents:
          "import React from 'react'; import {createRoot} from 'react-dom/client'; import GuestPlanner from './src/components/guest-planning/GuestPlanner'; createRoot(document.getElementById('root')).render(<GuestPlanner />);",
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
          name: 'test-auth',
          setup(build) {
            build.onResolve({ filter: /^@\/providers\/auth-provider$/ }, () => ({
              path: 'auth',
              namespace: 'mock',
            }));
            build.onResolve({ filter: /^next\/link$/ }, () => ({ path: 'link', namespace: 'mock' }));
            build.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({
              contents:
                args.path === 'auth'
                  ? "export const useAuth=()=>({user:{id:'10000000-0000-4000-8000-000000000001'},loading:false});"
                  : "import React from 'react'; export default function Link({href,children,...props}) {return <a href={href} {...props}>{children}</a>;}",
              loader: 'tsx',
              resolveDir: root,
            }));
          },
        },
      ],
    });
    const { default: puppeteer } = await import('puppeteer-core');
    const { default: chromium } = await import('@sparticuz/chromium');
    const browser = await puppeteer.launch({
      executablePath: await chromium.executablePath(),
      args: chromium.args,
      headless: true,
    });
    try {
      for (const failure of [
        { code: 'planning_setup_required', error: 'La sauvegarde n’est pas activée.' },
        { code: 'planning_load_failed', error: 'Réseau indisponible.' },
      ]) {
        const page = await browser.newPage();
        let writes = 0;
        await page.setRequestInterception(true);
        page.on('request', (r) => {
          const url = new URL(r.url());
          if (url.origin !== 'http://127.0.0.1') return r.abort();
          if (url.pathname === '/api/guest-planning') {
            if (r.method() !== 'GET') writes++;
            return r.respond({ status: 503, contentType: 'application/json', body: JSON.stringify(failure) });
          }
          return r.respond({
            status: 200,
            contentType: 'text/html',
            body: `<div id="root"></div><script>${result.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`,
          });
        });
        await page.goto('http://127.0.0.1/component-test', { waitUntil: 'networkidle0' });
        const click = async (text) => {
          await page.waitForFunction(
            (v) => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === v),
            {},
            text,
          );
          await page.evaluate(
            (v) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === v).click(),
            text,
          );
        };
        await page.waitForFunction(() => document.querySelector('[role="alert"]'));
        assert.equal(
          await page.$('input[type=search]'),
          null,
          'failed load is not treated as a loaded empty plan',
        );
        await click('Créer une liste temporaire sans sauvegarde');
        await page.waitForFunction(() =>
          document.body.textContent.includes('Liste temporaire : sauvegarde en ligne désactivée'),
        );
        assert.equal(
          await page.$eval('button[disabled]', (b) => b.textContent.trim()),
          'Sauvegarde indisponible',
        );
        await click('+ Ajouter');
        await page.waitForSelector('form');
        await page.type('form input[maxlength="100"]', 'Invité temporaire');
        await click('Valider la fiche');
        await page.waitForFunction(() => document.body.textContent.includes('Invité temporaire'));
        assert.equal(writes, 0);
        assert.ok(
          await page.evaluate(() =>
            [...document.querySelectorAll('button')].some(
              (b) => b.textContent.trim() === 'Exporter la liste temporaire',
            ),
          ),
        );
        assert.equal(
          await page.evaluate(() => sessionStorage.getItem('eventia-guest-plan-auth-draft-v1')),
          null,
        );
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);
