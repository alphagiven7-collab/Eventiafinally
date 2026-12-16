import { test } from 'node:test';
import assert from 'node:assert/strict';

// Optional local-only integration test: all acquisition writes are intercepted,
// no account, hosted database, external contact or production endpoint is used.
test(
  'local evaluation leads to a free multi-ceremony list without any invitation sending',
  {
    skip: process.env.GUEST_PLANNING_BASE_URL
      ? false
      : 'Set GUEST_PLANNING_BASE_URL to a local Next.js server',
    timeout: 120000,
  },
  async () => {
    const base = new URL(process.env.GUEST_PLANNING_BASE_URL);
    assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Browser regression tests are local-only');
    const { default: puppeteer } = await import('puppeteer-core');
    const { default: chromium } = await import('@sparticuz/chromium');
    const browser = await puppeteer.launch({
      executablePath: await chromium.executablePath(),
      args: chromium.args,
      headless: true,
    });
    const page = await browser.newPage();
    const submissions = [];
    await page.setViewport({ width: 390, height: 844 });
    await page.setRequestInterception(true);
    page.on('request', async (request) => {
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
        throw new Error('Signed-out guest planning must not write to an API');
      return request.continue();
    });
    const text = () => page.evaluate(() => document.body?.innerText);
    const waitText = (value) => page.waitForFunction((v) => document.body?.innerText.includes(v), {}, value);
    const clickText = async (value) => {
      await waitText(value);
      await page.evaluate((v) => {
        const element = [...document.querySelectorAll('button,a')].find(
          (item) => item.textContent.trim() === v,
        );
        if (!element) throw Error('Missing control: ' + v);
        element.click();
      }, value);
    };
    const checkLabel = async (label, root = 'body') =>
      page.evaluate(
        (label, root) => {
          const item = [...document.querySelector(root).querySelectorAll('label')].find(
            (item) => item.textContent.trim() === label,
          );
          if (!item) throw Error('Missing label: ' + label);
          item.querySelector('input').click();
        },
        label,
        root,
      );
    try {
      await page.goto(`${base.origin}/demande`, { waitUntil: 'networkidle0' });
      await page.type('input[autocomplete=name]', 'Prospect exemple');
      await page.type('input[type=tel]', '0845370370');
      await clickText('Envoyer ma demande');
      await clickText('Plus tard');
      await clickText('50 à 100');
      await clickText('Je l’ai commencée');
      await waitText('Votre estimation');
      assert.equal(await page.$('input[type=date]'), null);
      assert.equal((await text()).includes('Choisir un modèle'), false);
      await clickText('Préciser mes cérémonies');
      await checkLabel('Mariage civil');
      await checkLabel('Mariage religieux');
      await page.waitForSelector('input[type=date]');
      await page.evaluate(() => {
        const input = document.querySelector('input[type=date]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '2027-04-12');
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await clickText('Voir ma prochaine étape');
      await waitText('Continuez à organiser vos invités');
      assert.equal(submissions.at(-1).answers.weddingSchedule.length, 2);
      assert.equal(
        submissions.at(-1).answers.weddingSchedule.find((s) => s.ceremony === 'civil').date,
        '2027-04-12',
      );
      assert.equal(
        submissions.at(-1).answers.weddingSchedule.find((s) => s.ceremony === 'religious').date,
        null,
      );
      await clickText('Organiser ma liste gratuitement');
      await page.waitForFunction(() => location.pathname === '/ma-liste');
      await waitText('Ajouter un invité / foyer');
      await clickText('Ajouter un invité / foyer');
      await page.type('form[aria-label="Fiche invité"] input:not([type])', 'Famille exemple');
      const number = await page.$('input[type=number]');
      await number.click({ clickCount: 3 });
      await number.type('4');
      await checkLabel('Mariage civil', 'form');
      await checkLabel('Mariage religieux', 'form');
      await clickText('Valider la fiche');
      await clickText('Ajouter un invité / foyer');
      await page.type('form[aria-label="Fiche invité"] input:not([type])', 'Couple exemple');
      const next = await page.$('input[type=number]');
      await next.click({ clickCount: 3 });
      await next.type('2');
      await checkLabel('Mariage religieux', 'form');
      await clickText('Valider la fiche');
      const summary = await page.$eval('section[aria-label="Résumé de ma liste"]', (node) => node.innerText);
      assert.match(summary, /6\s+personnes uniques/);
      assert.match(summary, /2\s+invitations prévues/);
      assert.match(summary, /4 personnes · 1 invitations prévues/);
      assert.match(summary, /6 personnes · 2 invitations prévues/);
      await page.click('article input[type=checkbox]');
      await clickText('Appliquer aux fiches sélectionnées');
      await page.select('select', 'unassigned');
      assert.equal((await page.$$('article')).length, 1);
      assert.match(await text(), /Famille exemple/);
      const pageBounds = await page.$eval('main', (main) => ({
        height: main.parentElement.clientHeight,
        scrollHeight: main.parentElement.scrollHeight,
      }));
      assert.ok(
        pageBounds.height >= pageBounds.scrollHeight - 1,
        'The dark page background must contain the full scrolling planner, not only the first viewport',
      );
      await clickText('Enregistrer ma liste');
      await waitText('Conservez votre liste dans votre compte gratuit');
      assert.match(await text(), /Aucun envoi ni lien d’invitation/);
      assert.equal(
        await page.evaluate(() => sessionStorage.getItem('eventia-guest-plan-auth-draft-v1')),
        null,
        'No personal guest draft is stored without the explicit login action',
      );
      assert.ok(submissions.every((submission) => !('model' in submission.answers)));
      assert.equal(submissions.at(-1).answers.planningGoal, 'organize');
    } finally {
      await browser.close();
    }
  },
);

test(
  'local post-estimate creation collects per-ceremony details without choosing a model',
  {
    skip: process.env.GUEST_PLANNING_BASE_URL
      ? false
      : 'Set GUEST_PLANNING_BASE_URL to a local Next.js server',
    timeout: 120000,
  },
  async () => {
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
    await page.setViewport({ width: 320, height: 568 });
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
      return request.continue();
    });
    const click = async (label) => {
      await page.waitForFunction(
        (v) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === v),
        {},
        label,
      );
      await page.evaluate(
        (v) => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === v).click(),
        label,
      );
    };
    const fillLabel = async (label, value) => {
      await page.waitForFunction(
        (label) =>
          [...document.querySelectorAll('label')].some((e) => e.childNodes[0].textContent.trim() === label),
        {},
        label,
      );
      const selector = await page.evaluate((label) => {
        const node = [...document.querySelectorAll('label')]
          .find((e) => e.childNodes[0].textContent.trim() === label)
          ?.querySelector('input');
        if (!node) throw Error('Missing ' + label);
        node.id = 'test-field';
        return '#test-field';
      }, label);
      await page.type(selector, value);
      await page.$eval(selector, (e) => e.removeAttribute('id'));
    };
    try {
      await page.goto(`${base.origin}/demande`, { waitUntil: 'networkidle0' });
      await page.type('input[autocomplete=name]', 'Prospect exemple');
      await page.type('input[type=tel]', '0845370370');
      await click('Envoyer ma demande');
      await click('Dans la semaine');
      await click('50 à 100');
      await click('Elle est prête avec les numéros de téléphone');
      await click('Préciser mes cérémonies');
      await page.evaluate(() =>
        [...document.querySelectorAll('label')]
          .find((e) => e.textContent.trim() === 'Mariage civil')
          .querySelector('input')
          .click(),
      );
      await click('Voir ma prochaine étape');
      await click('Je préfère préparer mes invitations');
      await fillLabel('Noms à afficher sur l’invitation', 'Exemple et Exemple');
      await fillLabel('Nom du lieu (facultatif)', 'Salle exemple');
      await fillLabel('Adresse (facultatif)', 'Adresse exemple');
      await click('Transmettre à l’équipe');
      await page.waitForFunction(() =>
        document.body?.innerText.includes('Merci, votre demande est enregistrée.'),
      );
      const last = submissions.at(-1);
      assert.equal(last.mode, 'full');
      assert.equal(last.answers.planningGoal, 'create');
      assert.equal(last.answers.displayNames, 'Exemple et Exemple');
      assert.equal(last.answers.venues[0].ceremony, 'civil');
      assert.equal(last.answers.venues[0].address, 'Adresse exemple');
      assert.equal(last.answers.model, undefined);
      assert.ok(submissions.slice(0, 4).every((s) => s.answers.weddingSchedule === undefined));
    } finally {
      await browser.close();
    }
  },
);
