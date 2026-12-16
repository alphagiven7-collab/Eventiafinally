import { test } from 'node:test';
import assert from 'node:assert/strict';

// Local-only: no real account, remote request, payment or production endpoint.
const options = {
  skip: !process.env.GUEST_PLANNING_BASE_URL && 'Set GUEST_PLANNING_BASE_URL to a local Next.js server',
  timeout: 120000,
};
async function fixture(width = 390) {
  const base = new URL(process.env.GUEST_PLANNING_BASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const { default: puppeteer } = await import('puppeteer-core');
  const { default: chromium } = await import('@sparticuz/chromium');
  const browser = await puppeteer.launch({
    executablePath: await chromium.executablePath(),
    args: chromium.args,
    headless: true,
  });
  const page = await browser.newPage();
  const submissions = [];
  await page.setViewport({ width, height: width === 320 ? 568 : 844 });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== base.origin) return request.abort();
    if (url.pathname === '/api/acquisition/requests' && request.method() === 'POST') {
      submissions.push(JSON.parse(request.postData()));
      return request.respond({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          reference: 'EVT-1234ABCD',
          requestId: '10000000-0000-4000-8000-000000000099',
        }),
      });
    }
    if (url.pathname.startsWith('/api/guest-planning'))
      throw Error('Signed-out planning must not write to API');
    return request.continue();
  });
  const wait = (value) => page.waitForFunction((v) => document.body?.textContent.includes(v), {}, value);
  const click = async (value) => {
    await page.waitForFunction(
      (v) =>
        [...document.querySelectorAll('button,a,summary')].some(
          (e) => e.textContent.trim() === v && e.getClientRects().length,
        ),
      {},
      value,
    );
    await page.evaluate(
      (v) =>
        [...document.querySelectorAll('button,a,summary')]
          .find((e) => e.textContent.trim() === v && e.getClientRects().length)
          .click(),
      value,
    );
  };
  const label = async (text, value, root = 'body') => {
    await page.waitForFunction(
      (text, root) =>
        [...document.querySelector(root).querySelectorAll('label')].some(
          (e) => e.childNodes[0]?.textContent.trim() === text || e.textContent.trim() === text,
        ),
      {},
      text,
      root,
    );
    const handle = await page.evaluateHandle(
      (text, root) =>
        [...document.querySelector(root).querySelectorAll('label')]
          .find((e) => e.childNodes[0]?.textContent.trim() === text || e.textContent.trim() === text)
          .querySelector('input'),
      text,
      root,
    );
    if (value === true) await handle.click();
    else {
      await handle.click({ clickCount: 3 });
      await handle.type(value);
    }
  };
  const setDate = (value) =>
    page.evaluate((value) => {
      const input = document.querySelector('input[type=date]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
  const text = () => page.evaluate(() => document.body.innerText);
  const estimate = async (timing = 'Plus tard') => {
    await page.goto(`${base.origin}/demande`, { waitUntil: 'networkidle0' });
    await page.type('input[autocomplete=name]', 'Prospect exemple');
    await page.type('input[type=tel]', '0845370370');
    await click('Envoyer ma demande');
    await click(timing);
    await click('50 à 100');
    await click('Je l’ai commencée');
    await wait('Votre estimation');
    assert.equal(await page.$('input[type=date]'), null);
    await click('Préciser mes cérémonies');
    await label('Mariage civil', true);
    await label('Mariage religieux', true);
    assert.equal(await page.$('input[type=date]'), null, 'dates appear only after the choice');
    await click('Continuer vers les dates');
    await setDate('2027-04-12');
    await click('Continuer');
    assert.equal((await page.$$('input[type=date]')).length, 1, 'one date at a time');
    await click('Date pas encore fixée');
    await wait('Votre prochaine étape');
  };
  return { page, browser, submissions, base, wait, click, label, setDate, text, estimate };
}

test(
  'local guided evaluation and lightweight list support people, couples, families and independent filters',
  options,
  async () => {
    const f = await fixture();
    const { page, click, label, wait } = f;
    try {
      await f.estimate();
      assert.equal(
        f.submissions.at(-1).answers.weddingSchedule.find((x) => x.ceremony === 'civil').date,
        '2027-04-12',
      );
      assert.equal(
        f.submissions.at(-1).answers.weddingSchedule.find((x) => x.ceremony === 'religious').date,
        null,
      );
      await click('Organiser ma liste gratuitement');
      await wait('Ajouter des invités');
      assert.equal(
        await page.$('input[type=date]'),
        null,
        'ceremony settings are not expanded on the dashboard',
      );
      assert.equal(await page.evaluate(() => document.body.innerText.includes('foyer')), false);
      await click('Ajouter des invités');
      await label('Une famille', true, 'form');
      await label('Nom de la famille', 'Famille exemple', 'form');
      await label('Nombre de personnes', '4', 'form');
      await label('Famille ou groupe (facultatif)', 'Famille de la mariée', 'form');
      await label('Mariage civil', true, 'form');
      await label('Mariage religieux', true, 'form');
      await click('Valider la fiche');
      await click('Ajouter des invités');
      await label('Un couple', true, 'form');
      assert.equal(await page.$('form input[type=number]'), null);
      await label('Prénoms du couple', 'Aline et Patrick', 'form');
      await label('Famille ou groupe (facultatif)', 'Famille du marié', 'form');
      await label('Mariage religieux', true, 'form');
      await click('Valider la fiche');
      await wait('6 personnes');
      await click('Résumé et export');
      const summary = await page.$eval('section[aria-label="Résumé de ma liste"]', (e) => e.innerText);
      assert.match(summary, /4 personnes · 1 invitation prévue/);
      assert.match(summary, /6 personnes · 2 invitations prévues/);
      await click('Filtrer par cérémonie ou famille');
      await page.select('select:nth-of-type(1)', 'all');
      const selects = await page.$$('select');
      await selects[1].select('Famille du marié');
      assert.equal((await page.$$('article')).length, 1);
      assert.match(await f.text(), /Aline et Patrick/);
      await selects[1].select('');
      await page.type('input[type=search]', 'Famille exemple');
      assert.equal((await page.$$('article')).length, 1);
      await page.$eval('input[type=search]', (e) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '');
        e.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await click('Organiser plusieurs invités');
      await label('Sélectionner les invités affichés', true);
      await click('Appliquer aux invités sélectionnés');
      await page.select('select', 'unassigned');
      assert.equal((await page.$$('article')).length, 2);
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem('eventia-guest-plan-auth-draft-v1')),
        null,
      );
      await click('Créer mon espace gratuit');
      await wait('Créer mon compte gratuit');
      await click('Me connecter');
      await page.waitForFunction(() => location.pathname === '/auth/login');
      assert.equal(new URL(page.url()).searchParams.get('redirect'), '/ma-liste');
      const draft = await page.evaluate(() =>
        JSON.parse(sessionStorage.getItem('eventia-guest-plan-auth-draft-v1')),
      );
      assert.equal(draft.document.guests.length, 2);
      assert.equal(draft.document.guests[0].kind, 'family');
      assert.equal(draft.document.guests[1].people, 2);
    } finally {
      await f.browser.close();
    }
  },
);

test(
  'local creation separates two first names and presents only one selected ceremony at a time',
  options,
  async () => {
    const f = await fixture(320);
    try {
      await f.estimate('Dans la semaine');
      await f.click('Je préfère préparer mes invitations');
      await f.label('Prénom de la mariée', 'Aline');
      await f.label('Prénom du marié', 'Patrick');
      await f.wait('Aline & Patrick');
      assert.equal(await f.page.$('input[type=time]'), null);
      await f.click('Inverser l’ordre');
      await f.wait('Patrick & Aline');
      await f.click('Continuer');
      await f.label('Nom du lieu (facultatif)', 'Mairie exemple');
      await f.label('Adresse (facultatif)', 'Adresse civile');
      assert.equal((await f.page.$$('input[type=time]')).length, 1);
      await f.click('Continuer');
      await f.label('Nom du lieu (facultatif)', 'Église exemple');
      await f.click('Retour');
      assert.equal(await f.page.$eval('input[maxlength="120"]', (e) => e.value), 'Mairie exemple');
      await f.click('Continuer');
      await f.click('Continuer');
      await f.click('Transmettre à l’équipe');
      await f.wait('Merci, votre demande est enregistrée.');
      const last = f.submissions.at(-1);
      assert.equal(last.mode, 'full');
      assert.equal(last.answers.brideFirstName, 'Aline');
      assert.equal(last.answers.groomFirstName, 'Patrick');
      assert.equal(last.answers.displayNames, 'Patrick & Aline');
      assert.equal(last.answers.venues.length, 2);
      assert.equal(last.answers.model, undefined);
    } finally {
      await f.browser.close();
    }
  },
);
