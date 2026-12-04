import type { MetadataRoute } from 'next';

export interface InvitationAppTheme {
  title: string;
  primaryColor: string;
  backgroundColor: string;
}

export function invitationManifest(slug: string, theme: InvitationAppTheme): MetadataRoute.Manifest {
  const invitationPath = `/e/${encodeURIComponent(slug)}`;

  return {
    id: invitationPath,
    name: theme.title,
    short_name: Array.from(theme.title).slice(0, 12).join('') || 'Eventia',
    description: `Invitation Eventia · ${theme.title}`,
    start_url: `${invitationPath}?source=pwa`,
    scope: invitationPath,
    display: 'standalone',
    background_color: theme.backgroundColor,
    theme_color: theme.primaryColor,
    orientation: 'portrait',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
