import type { SupabaseClient } from '@supabase/supabase-js';

type SignupAuth = Pick<SupabaseClient['auth'], 'signUp'>;
type SignupCredentials = Parameters<SignupAuth['signUp']>[0];

/** A successful signup without a session waits for email confirmation. */
export async function signUpWithEmail(auth: SignupAuth, credentials: SignupCredentials) {
  const { data, error } = await auth.signUp(credentials);
  if (error) return { error: error.message, needsConfirmation: false };
  return { error: null, needsConfirmation: !data.session };
}
