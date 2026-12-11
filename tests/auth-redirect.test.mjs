import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNextPath } from '../src/lib/auth/redirect.ts';

test('keeps internal destinations, their query strings and fragments', () => {
  for (const destination of ['/dashboard', '/admin/demandes?status=new#request', '/dashboard?next=https://example.org']) {
    assert.equal(safeNextPath(destination), destination);
  }
});

test('rejects external, relative and protocol-relative destinations', () => {
  for (const destination of ['https://example.org', '//example.org', 'dashboard', 'javascript:alert(1)']) {
    assert.equal(safeNextPath(destination), '/dashboard');
  }
});

test('rejects browser-normalized backslashes and control characters', () => {
  const backslash = String.fromCharCode(92);
  for (const destination of [`/${backslash}example.org`, `/${backslash}/example.org`, '/\t/example.org', '/\n/example.org', '/\r/example.org', '/admin\u0000']) {
    assert.equal(safeNextPath(destination, '/profile'), '/profile');
  }
});

test('every accepted escaped destination stays on the application origin', () => {
  const origin = 'https://eventia.example';
  for (const destination of ['/%2f%2fexample.org', '/%5cexample.org', '/dashboard?redirect=//example.org', '/dashboard#//example.org']) {
    assert.equal(new URL(safeNextPath(destination), origin).origin, origin);
  }
});

test('uses the configured fallback when the destination is missing', () => {
  for (const destination of [undefined, null, '']) {
    assert.equal(safeNextPath(destination, '/profile'), '/profile');
  }
});
