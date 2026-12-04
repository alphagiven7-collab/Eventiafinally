import type { Metadata, Viewport } from 'next';
import { EventWithSettings } from '@/types';
import { fetchInvitationShell } from '@/lib/events/store';
import { createPublicClient } from '@/lib/supabase/public';
import InvitationView from './invitation-view';
import { getInvitationAppTheme } from '@/lib/pwa/invitation-app';

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const theme = await getInvitationAppTheme(slug);
  return {
    manifest: `/e/${encodeURIComponent(slug)}/manifest.webmanifest`,
    appleWebApp: {
      capable: true,
      title: theme.title,
      statusBarStyle: 'default',
    },
  };
}

export async function generateViewport({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Viewport> {
  const { slug } = await params;
  const theme = await getInvitationAppTheme(slug);
  return { themeColor: theme.primaryColor, viewportFit: 'cover' };
}

function paintShell(event: EventWithSettings, slug: string): EventWithSettings {
  const remote = /^https:\/\//i.test(event.cover_image || '') ? event.cover_image || '' : '';
  return {
    ...event,
    heroImage: remote || `/e/${slug}/cover`,
    hero_image: undefined,
    cover_image: remote || undefined,
    adminCode: undefined,
    user_id: undefined,
  };
}

export default async function EventInvitationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let initialEvent: EventWithSettings | null = null;
  const supabase = createPublicClient();
  if (supabase) {
    try {
      const shell = await fetchInvitationShell(supabase, slug);
      if (shell) initialEvent = paintShell(shell, slug);
    } catch {
      initialEvent = null;
    }
  }

  return (
    <InvitationView
      slug={slug}
      initialEvent={initialEvent}
      initialMediaDeferred={Boolean(initialEvent)}
    />
  );
}
