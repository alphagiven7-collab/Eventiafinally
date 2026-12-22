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
  const wait = (value) =>
    page.waitForFunction(
      (v) =>
        document.body?.textContent.includes(v) ||
        [...document.querySelectorAll('[aria-label]')].some((e) => e.getAttribute('aria-label') === v),
      {},
      value,
    );
  const click = async (value) => {
    await page.waitForFunction(
      (v) =>
        [...document.querySelectorAll('button,a,summary')].some(
          (e) =>
            (e.textContent.trim() === v || e.getAttribute('aria-label') === v) && e.getClientRects().length,
        ),
      {},
      value,
    );
    await page.evaluate(
      (v) =>
        [...document.querySelectorAll('button,a,summary')]
          .find(
            (e) =>
              (e.textContent.trim() === v || e.getAttribute('aria-label') === v) && e.getClientRects().length,
          )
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
    if (typeof value === 'boolean') {
      await handle.evaluate((e, expected) => {
        if (e.checked !== expected) e.click();
      }, value);
    } else {
      await handle.evaluate((e, value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
    }
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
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
    await wait('Quelles cérémonies préparez-vous ?');
    assert.equal((await text()).includes('Estimation indicative'), false);
    assert.equal(await page.$('input[type=date]'), null);
    await label('Mariage civil', true);
    await label('Mariage religieux', true);
    assert.equal(await page.$('input[type=date]'), null, 'dates appear only after the choice');
    await click('Continuer vers les dates');
    await setDate('2027-04-12');
    await click('Continuer');
    assert.equal((await page.$$('input[type=date]')).length, 1, 'one date at a time');
    await click('Je n’ai pas encore fixé la date');
    await wait('Voir mon estimation et commander');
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
      await click('Compléter ma liste d’invités');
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
      await click('Plus d’options');
      await label('Mariage civil', true, 'form');
      await label('Mariage religieux', true, 'form');
      await click('Valider la fiche');
      await click('Ajouter des invités');
      await label('Un couple', true, 'form');
      assert.equal(await page.$('form input[type=number]'), null);
      await label('Prénoms du couple', 'Aline et Patrick', 'form');
      await label('Famille ou groupe (facultatif)', 'Famille du marié', 'form');
      await click('Plus d’options');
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
      await click('Sauvegarder');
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

test('price appears only after explicit WhatsApp choice; no competing creation button', options, async () => {
  const f = await fixture(320);
  try {
    await f.estimate('Dans la semaine');
    const before = await f.text();
    assert.equal(before.includes('Estimation indicative'), false);
    assert.equal(before.includes('Je préfère préparer mes invitations'), false);
    assert.equal(before.includes('Votre liste d’abord'), false);
    assert.match(before, /liste actuelle/);
    await f.click('Voir mon estimation et commander');
    await f.wait('Votre estimation pour les invitations');
    assert.equal(f.submissions.at(-1).answers.planningGoal, 'help');
    const link = await f.page.$eval('a[target="_blank"]', (a) => a.href);
    assert.match(decodeURIComponent(link), /Estimation indicative/);
    assert.match(await f.text(), /Jusqu’à/);
    await f.click('Retour');
    await f.wait('Voir mon estimation et commander');
    assert.equal((await f.text()).includes('Estimation indicative'), false);
    await f.click('Compléter ma liste d’invités');
    await f.wait('Ajouter des invités');
    assert.equal(f.submissions.at(-1).answers.planningGoal, 'organize');
  } finally {
    await f.browser.close();
  }
});

test(
  'local tables are optional per ceremony, retain disabled seating and move guests without deletion',
  options,
  async () => {
    const f = await fixture(320);
    const { page, click, label, wait } = f;
    page.on('dialog', (dialog) => dialog.accept());
    try {
      await page.goto(`${f.base.origin}/ma-liste`, { waitUntil: 'networkidle0' });
      assert.equal(
        await page.evaluate(() => document.body.textContent.includes('Avançons à votre rythme')),
        false,
      );
      await click('Ajouter des invités');
      await label('Une famille', true, 'form');
      await label('Nom de la famille', 'Parents', 'form');
      await label('Nombre de personnes', '4', 'form');
      await click('Plus d’options');
      await label('Mariage civil', true, 'form');
      await label('Mariage religieux', true, 'form');
      await click('Valider la fiche');
      await click('Tables');
      assert.equal(await page.$('form'), null);
      await click('Placement par cérémonie (facultatif)');
      await page.select('select[aria-label="Placement à organiser"]', 'civil');
      await click('Créer une table');
      await label('Nom de la table', 'Parents');
      await label('Nombre de places (facultatif)', '6');
      await click('Enregistrer la table');
      const tableId = await page.$eval('select[aria-label="Table de Parents"]', (s) => s.options[1].value);
      await click('Tous (1)');
      await page.select('select[aria-label="Table de Parents"]', tableId);
      await wait('4 / 6 places');
      await click('Options du placement');
      await click('Désactiver le placement');
      assert.equal(await page.$('select[aria-label="Table de Parents"]'), null);
      await click('Réactiver le placement');
      await wait('4 / 6 places');
      await page.select('select[aria-label="Placement à organiser"]', 'religious');
      assert.equal(
        await page.$('select[aria-label="Table de Parents"]'),
        null,
        'religious ceremony does not inherit enabled seating',
      );
      await click('Créer une table');
      await label('Nom de la table', 'Amis');
      await click('Enregistrer la table');
      const secondId = await page.$eval('select[aria-label="Table de Parents"]', (s) => s.options[1].value);
      await page.select('select[aria-label="Table de Parents"]', secondId);
      await wait('4 places');
      await page.click('input[aria-label="Sélectionner Parents"]');
      await page.select('select[aria-label="Table pour la sélection"]', '');
      await click('Appliquer le placement');
      assert.equal(await page.$eval('select[aria-label="Table de Parents"]', (s) => s.value), '');
      await page.select('select[aria-label="Table de Parents"]', secondId);

      await click('Voir et modifier');
      await click('Supprimer la table');
      await wait('Créez une table pour commencer le placement.');
      assert.equal(await page.$('select[aria-label="Table de Parents"]'), null);
      await click('Invités');
      await wait('Parents');
      assert.equal((await page.$$('article')).length, 1);
    } finally {
      await f.browser.close();
    }
  },
);

test('skipping the questionnaire does not expose an automatic price', options, async () => {
  const f = await fixture();
  try {
    await f.page.goto(`${f.base.origin}/demande`, { waitUntil: 'networkidle0' });
    await f.page.type('input[autocomplete=name]', 'Test');
    await f.page.type('input[type=tel]', '0845370370');
    await f.click('Envoyer ma demande');
    await f.click('Passer le reste');
    await f.wait('Quelles cérémonies préparez-vous ?');
    assert.equal((await f.text()).includes('Estimation indicative'), false);
    await f.click('Je préciserai mes cérémonies plus tard');
    await f.wait('Voir mon estimation et commander');
    await f.click('Voir mon estimation et commander');
    await f.wait('Votre estimation pour les invitations');
    assert.match(await f.text(), /À préciser ensemble/);
  } finally {
    await f.browser.close();
  }
});

test(
  'sales conclusions reflect ready and unstarted lists and never force organization',
  options,
  async () => {
    for (const [answer, expected] of [
      ['Pas encore', 'même sans liste complète'],
      ['Elle est prête avec les numéros de téléphone', 'Votre liste est prête'],
    ]) {
      const f = await fixture();
      try {
        await f.page.goto(`${f.base.origin}/demande`, { waitUntil: 'networkidle0' });
        await f.page.type('input[autocomplete=name]', 'Exemple');
        await f.page.type('input[type=tel]', '0845370370');
        await f.click('Envoyer ma demande');
        await f.click('Plus tard');
        await f.click('50 à 100');
        await f.click(answer);
        await f.wait('Quelles cérémonies préparez-vous ?');
        await f.click('Je préciserai mes cérémonies plus tard');
        await f.wait(expected);
        assert.equal((await f.text()).includes('Estimation indicative'), false);
        await f.click('Voir mon estimation et commander');
        await f.wait('Votre estimation pour les invitations');
        const href = await f.page.$eval('a[target="_blank"]', (a) => a.href);
        assert.match(decodeURIComponent(href), /commencer ma commande/);
      } finally {
        await f.browser.close();
      }
    }
  },
);

test(
  'ordering from an unsaved list asks permission and preserves the draft without uploading guest names',
  options,
  async () => {
    const f = await fixture();
    try {
      f.page.on('dialog', (d) => d.accept());
      await f.page.goto(`${f.base.origin}/ma-liste`, { waitUntil: 'networkidle0' });
      await f.click('Ajouter des invités');
      await f.label('Prénom et nom', 'Invité à conserver', 'form');
      await f.click('Valider la fiche');
      await f.click('Commander mes invitations');
      await f.page.waitForFunction(() => location.pathname === '/demande');
      const draft = await f.page.evaluate(() =>
        JSON.parse(sessionStorage.getItem('eventia-guest-plan-auth-draft-v1')),
      );
      assert.equal(draft.document.guests[0].name, 'Invité à conserver');
      assert.equal(f.submissions.length, 0, 'navigation toward an order must not submit guest personal data');
    } finally {
      await f.browser.close();
    }
  },
);

for (const width of [320, 390, 1280]) {
  test(`quick general seating without ceremonies, direct guest action and bulk placement at ${width}px`, options, async () => {
    const f = await fixture(width);
    const { page, click, label, wait } = f;
    page.on('dialog', (dialog) => dialog.accept());
    try {
      await page.goto(`${f.base.origin}/ma-liste`, { waitUntil: 'networkidle0' });
      await click('Ajouter des invités');
      await label('Une famille', true, 'form');
      await label('Nom de la famille', 'Famille Kabeya', 'form');
      await label('Nombre de personnes', '4', 'form');
      await click('Valider la fiche');
      await click('Ajouter des invités');
      await label('Prénom et nom', 'Aline', 'form');
      await click('Valider la fiche');
      assert.equal(await page.$('input[type=date]'), null);
      await click('Créer une table pour placer mes invités');
      await wait('Une place pour chacun');
      await click('Créer une table');
      await label('Nom de la table', 'Amis');
      await label('Nombre de places (facultatif)', '3');
      await click('Enregistrer la table');
      await click('Créer une table');
      await label('Nom de la table', 'Parents');
      await label('Nombre de places (facultatif)', '8');
      await click('Enregistrer la table');
      await click('Invités');
      const select = 'select[aria-label="Table de Famille Kabeya"]';
      const ids = await page.$eval(select, (el) => [...el.options].slice(1).map((o) => o.value));
      await page.select(select, ids[0]);
      await wait('Capacité dépassée');
      await page.select(select, ids[1]);
      assert.equal((await page.$eval(select, (el) => el.value)), ids[1]);
      await click('Tables');
      await wait('À placer (1)');
      await click('Tous (2)');
      await page.click('input[aria-label="Sélectionner Famille Kabeya"]');
      await wait('1 fiche(s) sélectionnée(s) · 4 personne(s)');
      await page.click('input[aria-label="Sélectionner Aline"]');
      await wait('2 fiche(s) sélectionnée(s) · 5 personne(s)');
      await page.select('select[aria-label="Table pour la sélection"]', ids[1]);
      await click('Appliquer le placement');
      await wait('5 / 8 places');
      await click('Invités');
      assert.equal(await page.$eval('select[aria-label="Table de Aline"]', (el) => el.value), ids[1]);
      await page.select('select[aria-label="Table de Aline"]', '');
      await click('Tables');
      await wait('À placer (1)');
      assert.equal(await page.$('select[aria-label="Placement à organiser"]'), null, 'no ceremony prerequisite');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'no horizontal overflow');
      await page.screenshot({ path: `/tmp/eventia-quick-seating-${width}.png`, fullPage: true });
    } finally { await f.browser.close(); }
  });
}
