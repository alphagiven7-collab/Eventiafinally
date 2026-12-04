import assert from 'node:assert/strict';
import test from 'node:test';
import { invitationManifest } from '../src/lib/pwa/invitation-manifest.ts';

test('each invitation manifest uses its own title and defers the system theme to the platform', () => {
  const manifest = invitationManifest('mariage-ana', {
    title: 'Ana & Marc',
    primaryColor: '#742C3B',
    backgroundColor: '#F1DDE0',
  });

  assert.equal(manifest.id, '/e/mariage-ana');
  assert.equal(manifest.start_url, '/e/mariage-ana?source=pwa');
  assert.equal(manifest.scope, '/e/mariage-ana');
  assert.equal(manifest.name, 'Ana & Marc');
  assert.equal(manifest.theme_color, undefined);
  assert.equal(manifest.background_color, '#F1DDE0');
});

test('manifest paths encode slugs and names receive a short app label', () => {
  const manifest = invitationManifest('mariage fête', {
    title: 'Une invitation de mariage très longue',
    primaryColor: '#5b21b6',
    backgroundColor: '#FDFBF7',
  });

  assert.equal(manifest.id, '/e/mariage%20f%C3%AAte');
  assert.equal(manifest.start_url, '/e/mariage%20f%C3%AAte?source=pwa');
  assert.equal(manifest.short_name, 'Une invitati');
});
