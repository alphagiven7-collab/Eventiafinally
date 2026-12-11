import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signUpWithEmail } from '../src/lib/auth/signup.ts';

const credentials = {
  email: 'invite@example.org',
  password: 'test-password',
  options: { data: { full_name: 'Invité' }, emailRedirectTo: 'https://eventia.example/auth/callback?redirect=%2Fprofile' },
};

test('a signup awaiting email confirmation succeeds without attempting a login', async () => {
  let calls = 0;
  const auth = {
    signUp: async (input) => {
      calls += 1;
      assert.deepEqual(input, credentials);
      return { data: { user: { id: 'new-user' }, session: null }, error: null };
    },
    signInWithPassword: () => assert.fail('Email confirmation must complete before login'),
  };
  assert.deepEqual(await signUpWithEmail(auth, credentials), { error: null, needsConfirmation: true });
  assert.equal(calls, 1);
});

test('a signup with an active session can continue immediately', async () => {
  const auth = { signUp: async () => ({ data: { session: { user: { id: 'new-user' } } }, error: null }) };
  assert.deepEqual(await signUpWithEmail(auth, credentials), { error: null, needsConfirmation: false });
});

test('a failed signup is not shown as an email confirmation success', async () => {
  const auth = { signUp: async () => ({ data: { session: null }, error: { message: 'Signup failed' } }) };
  assert.deepEqual(await signUpWithEmail(auth, credentials), { error: 'Signup failed', needsConfirmation: false });
});
