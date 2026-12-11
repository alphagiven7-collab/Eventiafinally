const localOrigin = 'https://eventia.invalid';

export function invitationEntrySlug(path: string): string {
  if (!path.startsWith('/e/')) return '';
  try {
    const url = new URL(path, localOrigin);
    const match = /^\/e\/([^/]+)\/?$/.exec(url.pathname);
    return url.origin === localOrigin && match ? decodeURIComponent(match[1]) : '';
  } catch {
    return '';
  }
}

/** Only a generic app launch may restore a personal link for this invitation. */
export function invitationEntryToRestore(currentPath: string, savedPath: string): string | null {
  const slug = invitationEntrySlug(currentPath);
  if (!slug || invitationEntrySlug(savedPath) !== slug) return null;
  const current = new URL(currentPath, localOrigin);
  const saved = new URL(savedPath, localOrigin);
  if (current.searchParams.get('source') !== 'pwa' || current.searchParams.has('token')) return null;
  if (!saved.searchParams.get('token')) return null;
  return saved.pathname + saved.search;
}
