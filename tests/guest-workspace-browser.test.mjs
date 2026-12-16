import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mobileFixture, event } from './helpers/mobile-fixture.mjs';
const options = { skip: !process.env.ESBUILD_MODULE, timeout: 120000 };
test(
  'guest workspace separates list, table import, sending and secondary tools on mobile',
  options,
  async () => {
    const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 320);
    const { page, click, visible } = f;
    try {
      await page.waitForFunction(() => document.body.innerText.includes('Famille Kabeya'));
      const tabs = await page.$$eval('nav[aria-label="Gestion des invités"] button', (nodes) =>
        nodes.map((n) => n.textContent.trim()),
      );
      assert.deepEqual(tabs, ['Invités', 'Tables', 'Envois', 'Plus']);
      assert.doesNotMatch(
        await visible(),
        /Choisir mon CSV|Message WhatsApp|Envoyer par WhatsApp|Télécharger les PDF|Côté non précisé/,
      );
      assert.match(await visible(), /3 personne\(s\) · Table Parents/);
      assert.equal((await page.$$('input[type=file]')).length, 0);
      await click('Importer des invités');
      await page.waitForSelector('dialog[open]');
      assert.match(await visible(), /Choisir mon CSV d’invités/);
      assert.doesNotMatch(await visible(), /Choisir mon CSV de tables/);
      assert.equal((await page.$$('input[type=file]')).length, 1);
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      await click('Ajouter un invité');
      await page.waitForSelector('dialog[open]');
      assert.equal((await page.$$('input[type=file]')).length, 0);
      await click('Fermer');
      await click('Tables');
      await page.waitForFunction(() => document.body.innerText.includes('Plan de table'));
      await click('Importer les tables (CSV)');
      await page.waitForSelector('dialog[open]');
      assert.match(await visible(), /Choisir mon CSV de tables/);
      assert.doesNotMatch(await visible(), /Choisir mon CSV d’invités/);
      await click('Fermer');
      await click('Envois');
      await page.waitForFunction(() => document.body.innerText.includes('Envoyer par WhatsApp'));
      assert.match(await visible(), /Message WhatsApp/);
      assert.doesNotMatch(await visible(), /Choisir mon CSV/);
      await click('Plus');
      assert.match(await visible(), /Téléchargements et exports/);
      assert.doesNotMatch(await visible(), /Famille Kabeya/);
      await click('Téléchargements et exports →');
      assert.match(await visible(), /Export CSV/);
      assert.equal(await page.evaluate(() => window.writes.length), 0);
    } finally {
      await f.browser.close();
    }
  },
);
test('guest list selection and filters are contextual and survive a change to sending', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390);
  try {
    await f.page.waitForSelector('input[aria-label="Sélectionner Famille Kabeya"]');
    assert.doesNotMatch(await f.visible(), /Actions sur la sélection/);
    await f.page.click('input[aria-label="Sélectionner Famille Kabeya"]');
    assert.match(await f.visible(), /Actions sur la sélection/);
    await f.click('Envois');
    assert.match(await f.visible(), /Envoyer 1 lien/);
    await f.click('Annuler la sélection');
    assert.doesNotMatch(await f.visible(), /Partager des liens à un organisateur/);
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});
test('existing import and RSVP deep links keep their destination', options, async () => {
  for (const [query, expected] of [
    ['?tool=import', 'Choisir mon CSV d’invités'],
    ['?tab=rsvps', 'Confirmations RSVP'],
  ]) {
    const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390, { url: '/component' + query });
    try {
      await f.page.waitForFunction((t) => document.body.innerText.includes(t), {}, expected);
      assert.match(await f.visible(), new RegExp(expected));
      assert.equal(await f.page.evaluate(() => window.writes.length), 0);
    } finally {
      await f.browser.close();
    }
  }
});
test('event switching clears task state and prevents cross-invitation guest display', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390, {
    events: [event, { ...event, id: 'another-event', slug: 'other', title: 'Autre cérémonie' }],
  });
  try {
    await f.page.waitForSelector('input[aria-label="Sélectionner Famille Kabeya"]');
    await f.page.select('select[aria-label="Invitation à gérer"]', 'another-event');
    await f.page.waitForFunction(() => !document.body.innerText.includes('Famille Kabeya'));
    assert.doesNotMatch(await f.visible(), /Famille Kabeya/);
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});

test('add and edit dialogs keep the existing guest operations and close cleanly', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390);
  try {
    await f.page.waitForSelector('input[aria-label="Sélectionner Famille Kabeya"]');
    await f.click('Ajouter un invité');
    await f.page.waitForSelector('dialog[open]');
    await f.page.type('input[aria-label="Nom de l\'invité"]', 'Patrick exemple');
    await f.click('Ajouter');
    await f.page.waitForFunction(() => window.writes.some((w) => w[0] === 'addGuest'));
    await f.click('Fermer');
    await f.page.waitForFunction(() => document.body.innerText.includes('Patrick exemple'));
    await f.page.evaluate(() =>
      [...document.querySelectorAll('article')]
        .find((a) => a.textContent.includes('Famille Kabeya'))
        .querySelector('summary')
        .click(),
    );
    await f.page.evaluate(() =>
      [...document.querySelectorAll('article')]
        .find((a) => a.textContent.includes('Famille Kabeya'))
        .querySelector('button[title="Modifier"]')
        .click(),
    );
    await f.page.waitForSelector('dialog[open]');
    await f.click('✓ Enregistrer');
    await f.page.waitForFunction(() => !document.querySelector('dialog[open]'));
    const writes = await f.page.evaluate(() => window.writes);
    assert.equal(writes.filter((w) => w[0] === 'addGuest').length, 1);
    const edited = writes.find((w) => w[0] === 'updateGuest')[1];
    assert.equal(edited.token, 'personal-example');
    assert.equal(edited.event_id, event.id);
  } finally {
    await f.browser.close();
  }
});

test('task dialog remains usable without native modal support', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390, { legacyDialog: true });
  try {
    await f.page.waitForSelector('input[aria-label="Sélectionner Famille Kabeya"]');
    await f.click('Ajouter un invité');
    await f.page.waitForSelector('dialog[open]');
    await f.page.keyboard.press('Escape');
    await f.page.waitForFunction(() => !document.querySelector('dialog[open]'));
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});

test('without-table filter clears previous selection and only selects unseated guests', options, async () => {
  const f = await mobileFixture('./src/app/dashboard/invites/page.tsx', 390, {
    extraMocks: {
      '@/lib/guests/store': `export const listAllEventGuests=async(_,id)=>({guests:[...window.fixtureGuests,{...window.fixtureGuests[0],id:'unseated',name:'Sans placement',table_number:'  '}]});export const guestInvitePath=(slug,g)=>'/e/'+slug+'?guest='+g.token;export const updateGuest=async()=>({});export const addGuest=async()=>({});export const addGuests=async()=>({guests:[]});export const deleteGuest=async()=>({});export const deleteGuests=async()=>({});export const updateGuestsFamilySide=async()=>({guests:[]});export const updateGuestsGroup=async()=>({guests:[]});export const updateGuestsTable=async()=>({guests:[]});`,
    },
  });
  try {
    await f.page.waitForSelector('input[aria-label="Sélectionner Famille Kabeya"]');
    await f.page.click('input[aria-label="Sélectionner Famille Kabeya"]');
    await f.page.evaluate(() =>
      [...document.querySelectorAll('summary')].find((s) => s.textContent.trim() === 'Filtres').click(),
    );
    await f.page.evaluate(() =>
      [...document.querySelectorAll('label')]
        .find((l) => l.textContent.trim() === 'Sans table')
        .querySelector('input')
        .click(),
    );
    await f.page.waitForFunction(() => !document.body.innerText.includes('Famille Kabeya'));
    assert.doesNotMatch(await f.visible(), /Actions sur la sélection/);
    assert.match(await f.visible(), /Sans placement/);
    await f.click('Sélectionner les résultats');
    assert.equal((await f.page.$$('article input[type=checkbox]:checked')).length, 1);
    assert.equal(
      await f.page.$eval('article input[type=checkbox]:checked', (n) => n.getAttribute('aria-label')),
      'Sélectionner Sans placement',
    );
    assert.equal(await f.page.evaluate(() => window.writes.length), 0);
  } finally {
    await f.browser.close();
  }
});
