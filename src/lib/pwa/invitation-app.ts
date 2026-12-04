import type { Branding } from '@/types';
import { getEventBySlug } from '@/data/events';
import { cssColor } from '@/lib/invitation/appearance';
import { createPublicClient } from '@/lib/supabase/public';
import type { InvitationAppTheme } from './invitation-manifest';

export { invitationManifest } from './invitation-manifest';

type SettingsRow = { branding?: Branding | null } | null;
type InvitationRow = {
  title?: string | null;
  event_settings?: SettingsRow | SettingsRow[] | null;
};

function themeFrom(title: string | undefined, branding?: Branding | null): InvitationAppTheme {
  return {
    title: title?.trim() || 'Invitation Eventia',
    primaryColor: cssColor(branding?.primaryColor, '#5b21b6'),
    backgroundColor: cssColor(branding?.accentColor, '#FDFBF7'),
  };
}

export async function getInvitationAppTheme(slug: string): Promise<InvitationAppTheme> {
  const example = getEventBySlug(slug);
  const fallback = themeFrom(example?.title, example?.branding);
  const supabase = createPublicClient();
  if (!supabase) return fallback;

  const { data, error } = await supabase
    .from('events')
    .select('title, event_settings(branding)')
    .eq('slug', slug)
    .maybeSingle();

  if (error) {
    console.error('Impossible de charger les couleurs de l’invitation pour son application:', error);
    return fallback;
  }

  const row = data as InvitationRow | null;
  if (!row) return fallback;
  const settings = Array.isArray(row.event_settings) ? row.event_settings[0] : row.event_settings;
  return themeFrom(row.title || fallback.title, settings?.branding || example?.branding);
}
