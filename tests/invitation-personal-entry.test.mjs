import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { invitationEntrySlug, invitationEntryToRestore } from '../src/lib/pwa/guest-entry.ts';

test('a PWA relaunch restores only the saved personal link for its invitation', () => {
  assert.equal(
    invitationEntryToRestore('/e/ana?source=pwa', '/e/ana?token=personal&guest=Ana'),
    '/e/ana?token=personal&guest=Ana',
  );
  for (const [current, saved] of [
    ['/e/ana', '/e/ana?token=personal'],
    ['/e/ana?source=pwa&token=other', '/e/ana?token=personal'],
    ['/e/ana?source=pwa', '/e/marc?token=personal'],
    ['/e/ana?source=pwa', 'https://other.test/e/ana?token=personal'],
    ['/e/ana?source=pwa', '/e/ana'],
  ]) assert.equal(invitationEntryToRestore(current, saved), null);
  assert.equal(invitationEntrySlug('/e/mariage%20f%C3%AAte?token=one'), 'mariage fête');
});

test('the offline reader restores a PWA personal entry before looking up the saved copy', () => {
  const html = readFileSync(new URL('../public/invitation-offline.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const redirected = [];
  runInNewContext(script, {
    URL, URLSearchParams,
    document: { getElementById: () => ({ addEventListener() {} }) },
    location: {
      pathname: '/e/ana', search: '?source=pwa', origin: 'https://eventia.test',
      replace: (path) => redirected.push(path),
    },
    localStorage: {
      getItem: (key) => key === 'eventia-guest-entry:ana' ? '/e/ana?token=personal' : '',
    },
    indexedDB: { open: () => assert.fail('The generic copy must not be requested before restoring the token') },
  });
  assert.deepEqual(redirected, ['/e/ana?token=personal']);
});

test('an explicit guest link never opens another guest saved for the same invitation offline', () => {
  const html = readFileSync(new URL('../public/invitation-offline.html', import.meta.url), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const requestedKeys = [];
  runInNewContext(script, {
    URL, URLSearchParams,
    document: { getElementById: () => ({ addEventListener() {} }) },
    location: {
      pathname: '/e/ana', search: '?source=pwa&token=guest-b', origin: 'https://eventia.test',
      replace: () => assert.fail('The explicit token must take precedence over the remembered guest'),
    },
    localStorage: { getItem: () => '/e/ana?token=guest-a' },
    indexedDB: {
      open: () => {
        const request = { result: {
          objectStoreNames: { contains: () => true },
          transaction: () => ({ objectStore: () => ({
            get: (key) => { requestedKeys.push(key); return {}; },
          }) }),
        } };
        Object.defineProperty(request, 'onsuccess', { set: (callback) => callback() });
        return request;
      },
    },
  });
  assert.deepEqual(requestedKeys, ['ana::guest-b']);
});

test('the service worker preserves the personal token when starting its invitation app offline', async () => {
  const listeners = {};
  const worker = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
  runInNewContext(worker, {
    URL, Response, Headers,
    self: {
      location: { origin: 'https://eventia.test' }, navigator: { onLine: false },
      addEventListener: (type, callback) => { listeners[type] = callback; },
    },
    caches: { open: async () => ({
      match: async (path) => path === '/eventia-guest-entry/ana'
        ? new Response('/e/ana?token=personal') : undefined,
    }) },
    fetch: () => assert.fail('An offline personal launch must not fetch the generic invitation'),
  });
  let result;
  listeners.fetch({
    request: { method: 'GET', mode: 'navigate', url: 'https://eventia.test/e/ana?source=pwa' },
    respondWith: (response) => { result = response; },
  });
  const response = await result;
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), 'https://eventia.test/e/ana?token=personal');
});
