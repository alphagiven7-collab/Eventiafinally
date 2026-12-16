import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
for (const [accept, fail] of [
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])
  test(
    `consent choice closes floating banner (${accept ? 'accept' : 'refuse'}, ${fail ? 'network failure' : 'saved'})`,
    { skip: !process.env.ESBUILD_MODULE, timeout: 90000 },
    async () => {
      const { build } = require(process.env.ESBUILD_MODULE),
        root = resolve(import.meta.dirname, '..');
      const bundle = await build({
        absWorkingDir: root,
        stdin: {
          contents: `import React from'react';import{createRoot}from'react-dom/client';import Consent from'./src/components/analytics/MetaPixel';createRoot(document.getElementById('root')).render(<Consent pixelId="1471853887824356"/>);`,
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
              b.onResolve({ filter: /^(next\/navigation|@\/lib\/analytics\/pixel)$/ }, (a) => ({
                path: a.path,
                namespace: 'mock',
              }));
              b.onLoad({ filter: /.*/, namespace: 'mock' }, (a) => ({
                contents:
                  a.path === 'next/navigation'
                    ? `export const usePathname=()=>'/demande';`
                    : `let denied=false;export const hasLocalMetaOptOut=()=>denied;export const writeMetaOptOut=v=>{denied=v};export const hasGlobalPrivacyControl=()=>false;export const hasPendingMetaRevocation=()=>false;export const isMetaConsentStorageEvent=()=>false;export const setMetaConsent=v=>{window.tracking=!!v};export const clearMetaCookies=()=>{};export const configureMetaPixel=()=>{};export const notifyMetaConsentChanged=()=>{};export const setMetaRevocationPending=()=>{};export const trackMetaContact=()=>{};export const trackMetaNavigation=()=>{};`,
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
        await page.setRequestInterception(true);
        page.on('request', (r) => {
          const url = new URL(r.url());
          if (url.origin !== 'http://127.0.0.1') return r.abort();
          if (url.pathname === '/api/meta/consent')
            return r.respond({
              status: r.method() === 'POST' && fail ? 503 : 200,
              contentType: 'application/json',
              body: JSON.stringify({
                status: r.method() === 'POST' ? (accept ? 'granted' : 'denied') : 'unknown',
                enabled: true,
              }),
            });
          return r.respond({
            status: 200,
            contentType: 'text/html',
            body: `<div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`,
          });
        });
        await page.goto('http://127.0.0.1/demande', { waitUntil: 'networkidle0' });
        await page.waitForSelector('aside[aria-label="Choix de mesure publicitaire"]');
        await page.evaluate(
          (accept) =>
            [...document.querySelectorAll('button')]
              .find((b) => b.textContent === (accept ? 'Accepter la mesure' : 'Continuer sans accepter'))
              .click(),
          accept,
        );
        await page.waitForFunction(
          () => !document.querySelector('aside[aria-label="Choix de mesure publicitaire"]'),
        );
        await new Promise((r) => setTimeout(r, 150));
        assert.equal(await page.evaluate(() => window.tracking), accept && !fail);
        const position = await page.$eval('details', (e) => e.className);
        assert.equal(position.includes('fixed'), false);
      } finally {
        await browser.close();
      }
    },
  );
