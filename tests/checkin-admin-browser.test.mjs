import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, event } from './helpers/mobile-fixture.mjs';
test(
  'scanner selects another owner event as super admin without opening camera',
  { skip: !process.env.ESBUILD_MODULE, timeout: 120000 },
  async () => {
    const f = await mobileFixture('./src/app/checkin/page.tsx', 390, {
      extraMocks: {
        '@/lib/guests/checkin-events': `export const listCheckinEvents=async()=>${JSON.stringify([
          { ...event, title: 'Mariage exemple', ownerName: 'Compte Alpha' },
          {
            ...event,
            id: 'other-event',
            user_id: 'other-owner',
            title: 'Mariage exemple',
            slug: 'autre-mariage',
            ownerName: 'Béatrice Exemple',
          },
        ])};`,
        '@/components/checkin/QRScanner': `export default function QR(){return <p>Caméra simulée</p>}`,
        '@/lib/guests/store': `export const listAllEventGuests=async()=>({guests:[]});export const checkInGuest=async()=>{throw Error('no writes')};export const lookupGuestByToken=async()=>null;export const tokenFromInviteLink=v=>v;`,
      },
    });
    try {
      await f.page.waitForSelector('#checkin-event');
      await f.page.type('input[aria-label="Rechercher un compte ou un mariage"]', 'beatrice');
      await f.page.waitForFunction(() => document.body.innerText.includes('1 mariage(s) correspondant(s)'));
      assert.notEqual(await f.page.$eval('#checkin-event', (e) => e.value), 'other-event');
      const options = await f.page.$$eval('#checkin-event option', (opts) => opts.map((o) => o.textContent));
      assert.ok(options.some((o) => o.includes('Béatrice Exemple — Mariage exemple')));
      await f.page.select('#checkin-event', 'other-event');
      assert.equal(await f.page.$eval('#checkin-event', (e) => e.value), 'other-event');
      assert.match(await f.visible(), /Béatrice Exemple/);
      await f.page.type('input[aria-label="Rechercher un compte ou un mariage"]', ' introuvable');
      await f.page.waitForFunction(() => document.body.innerText.includes('0 mariage(s) correspondant(s)'));
      assert.equal(await f.page.$eval('#checkin-event', (e) => e.value), 'other-event');

      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
    } finally {
      await f.browser.close();
    }
  },
);
