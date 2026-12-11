/** Chemin interne après connexion. Refuse les URLs externes. */
export function safeNextPath(value: string | null | undefined, fallback = '/dashboard'): string {
  if (!value) return fallback;
  const hasUnsafeCharacter = [...value].some((character) => character === '\\' || character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127);
  if (!value.startsWith('/') || value.startsWith('//') || hasUnsafeCharacter) return fallback;
  try {
    const base = new URL('https://eventia.invalid');
    return new URL(value, base).origin === base.origin ? value : fallback;
  } catch {
    return fallback;
  }
}

export function translateAuthError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes('invalid login credentials')) return 'Email ou mot de passe incorrect.';
  if (normalized.includes('email not confirmed')) return 'Confirmez votre email avant de vous connecter.';
  if (normalized.includes('already registered') || normalized.includes('already been registered')) {
    return 'Cet email est déjà utilisé.';
  }
  if (normalized.includes('password')) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (normalized.includes('rate limit')) return 'Trop de tentatives. Réessayez dans quelques minutes.';
  return message;
}
